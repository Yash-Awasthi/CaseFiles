import { and, eq } from 'drizzle-orm';
import type { DB } from '../db/client';
import { adminActions, events } from '../db/schema';
import type { EventRow } from '../auth/types';
import { logError, logEvent } from '../observability/log';
import {
	ACTOR_ADMIN,
	ACTOR_SYSTEM,
	EVENT_ACTIONS,
	EVENT_TRANSITIONS,
	MAX_EVENT_DURATION_SECONDS,
	type EventState,
} from './constants';
import { getEventTiming } from './timer';
import type { EventTiming } from './types';

// ── internals ───────────────────────────────────────────────────────────────

async function loadEvent(db: DB, eventId: number): Promise<EventRow> {
	const row = await db.select().from(events).where(eq(events.id, eventId)).get();
	if (!row) throw new Error('event_not_found');
	return row;
}

/**
 * Write the audit row AND the structured log line for one event transition.
 *
 * Two records for one fact, on purpose: `admin_actions` is the durable history an
 * operator reads after the event, and the log line is what an alert fires on
 * during it. Keeping both in one function means a new transition cannot be
 * audited without also becoming observable.
 */
async function audit(
	db: DB,
	args: {
		eventId: number;
		slug: string;
		actionType: string;
		actor: string;
		metadata?: Record<string, unknown>;
	},
): Promise<void> {
	try {
		await db.insert(adminActions).values({
			eventId: args.eventId,
			actionType: args.actionType,
			actor: args.actor,
			payload: args.metadata ? JSON.stringify(args.metadata) : null,
		});
		logEvent({
			event_slug: args.slug,
			actor: args.actor === ACTOR_SYSTEM ? 'system' : 'admin',
			action: `event.${args.actionType}`,
			result: 'ok',
			detail: args.metadata as Record<string, string | number | boolean> | undefined,
		});
	} catch (error) {
		logError({ event_slug: args.slug, actor: 'system', action: `event.${args.actionType}` }, error);
		throw error;
	}
}

/**
 * Forward-only transition via a CONDITIONAL update (`WHERE state = <from>`), so
 * only one caller wins under concurrency. Rejects skips/backward/self/from-ARCHIVED.
 */
async function advance(
	db: DB,
	eventId: number,
	to: EventState,
	actionType: string,
	actor: string,
	extraMeta?: Record<string, unknown>,
): Promise<EventRow> {
	const event = await loadEvent(db, eventId);
	if (EVENT_TRANSITIONS[event.state] !== to) {
		throw new Error(`invalid_transition:${event.state}->${to}`);
	}
	const updated = await db
		.update(events)
		// `ended_at` is stamped the first time the event leaves LIVE: retention is
		// measured from when the event finished, not from when it was created.
		.set(to === 'FROZEN' ? { state: to, endedAt: new Date() } : { state: to })
		.where(and(eq(events.id, eventId), eq(events.state, event.state)))
		.returning();
	if (updated.length === 0) throw new Error('transition_conflict');

	await audit(db, {
		eventId,
		slug: event.slug,
		actionType,
		actor,
		metadata: { oldState: event.state, newState: to, ...extraMeta },
	});
	return loadEvent(db, eventId);
}

// ── lifecycle operations ────────────────────────────────────────────────────

export function markEventReady(db: DB, eventId: number, actor = ACTOR_ADMIN) {
	return advance(db, eventId, 'READY', EVENT_ACTIONS.markedReady, actor);
}

/** READY → LIVE, atomically stamping the authoritative server start time. */
export async function startEvent(
	db: DB,
	eventId: number,
	actor = ACTOR_ADMIN,
	now: Date = new Date(),
): Promise<EventTiming> {
	const event = await loadEvent(db, eventId);
	if (event.state !== 'READY') {
		throw new Error(`invalid_transition:${event.state}->LIVE`);
	}
	const updated = await db
		.update(events)
		.set({ state: 'LIVE', startedAt: now })
		.where(and(eq(events.id, eventId), eq(events.state, 'READY')))
		.returning();
	if (updated.length === 0) throw new Error('transition_conflict');

	await audit(db, {
		eventId,
		slug: event.slug,
		actionType: EVENT_ACTIONS.started,
		actor,
		metadata: {
			oldState: 'READY',
			newState: 'LIVE',
			startedAt: Math.floor(now.getTime() / 1000),
			durationSeconds: event.durationSeconds,
		},
	});
	return getEventTiming(await loadEvent(db, eventId), now);
}

/** Manual LIVE → FROZEN before natural expiry. */
export function freezeEvent(db: DB, eventId: number, actor = ACTOR_ADMIN) {
	return advance(db, eventId, 'FROZEN', EVENT_ACTIONS.manualFreeze, actor);
}

export function beginEventReview(db: DB, eventId: number, actor = ACTOR_ADMIN) {
	return advance(db, eventId, 'REVIEW', EVENT_ACTIONS.reviewStarted, actor);
}

export function publishEventResults(db: DB, eventId: number, actor = ACTOR_ADMIN) {
	return advance(db, eventId, 'RESULTS_PUBLISHED', EVENT_ACTIONS.resultsPublished, actor);
}

export function archiveEvent(db: DB, eventId: number, actor = ACTOR_ADMIN) {
	return advance(db, eventId, 'ARCHIVED', EVENT_ACTIONS.archived, actor);
}

/**
 * Configure duration pre-start (DRAFT/READY only). After LIVE, duration changes
 * only via extendEvent(). secret_version is never touched here.
 */
export async function setEventDuration(
	db: DB,
	eventId: number,
	durationSeconds: number,
	actor = ACTOR_ADMIN,
): Promise<EventRow> {
	const event = await loadEvent(db, eventId);
	if (event.state !== 'DRAFT' && event.state !== 'READY') {
		throw new Error('duration_locked_after_live');
	}
	if (
		!Number.isInteger(durationSeconds) ||
		durationSeconds <= 0 ||
		durationSeconds > MAX_EVENT_DURATION_SECONDS
	) {
		throw new Error('invalid_duration');
	}
	await db
		.update(events)
		.set({ durationSeconds })
		.where(eq(events.id, eventId));
	await audit(db, {
		eventId,
		slug: event.slug,
		actionType: EVENT_ACTIONS.durationChanged,
		actor,
		metadata: {
			oldDurationSeconds: event.durationSeconds,
			newDurationSeconds: durationSeconds,
		},
	});
	return loadEvent(db, eventId);
}

/**
 * Extend a LIVE event by adding seconds to the canonical duration_seconds,
 * capped at the 6-hour TOTAL maximum. Rejects non-LIVE / non-positive / over-cap.
 */
export async function extendEvent(
	db: DB,
	eventId: number,
	additionalSeconds: number,
	actor = ACTOR_ADMIN,
	now: Date = new Date(),
): Promise<EventTiming> {
	// Refresh first so an already-expired LIVE event is FROZEN → extension rejected.
	const event = await ensureCurrentEventState(db, await loadEvent(db, eventId), now);
	if (event.state !== 'LIVE') throw new Error('not_live');
	if (!Number.isInteger(additionalSeconds) || additionalSeconds <= 0) {
		throw new Error('invalid_extension');
	}
	const newDuration = event.durationSeconds + additionalSeconds;
	if (newDuration > MAX_EVENT_DURATION_SECONDS) {
		throw new Error('exceeds_max_duration');
	}
	await db
		.update(events)
		.set({ durationSeconds: newDuration })
		.where(and(eq(events.id, eventId), eq(events.state, 'LIVE')));
	await audit(db, {
		eventId,
		slug: event.slug,
		actionType: EVENT_ACTIONS.extended,
		actor,
		metadata: {
			oldDurationSeconds: event.durationSeconds,
			newDurationSeconds: newDuration,
			extensionSeconds: additionalSeconds,
		},
	});
	return getEventTiming(await loadEvent(db, eventId), now);
}

/**
 * Lazy authoritative expiry: if a LIVE event's end time has passed, atomically
 * transition it to FROZEN (conditional update → exactly one winner audits the
 * automatic_expiry). Idempotent; safe under concurrent calls. Any operation that
 * depends on event state should route through this first.
 */
export async function ensureCurrentEventState(
	db: DB,
	event: EventRow,
	now: Date = new Date(),
): Promise<EventRow> {
	if (event.state !== 'LIVE' || !event.startedAt) return event;

	const endsAt = Math.floor(event.startedAt.getTime() / 1000) + event.durationSeconds;
	if (Math.floor(now.getTime() / 1000) < endsAt) return event;

	const frozen = await db
		.update(events)
		.set({ state: 'FROZEN' })
		.where(and(eq(events.id, event.id), eq(events.state, 'LIVE')))
		.returning();
	if (frozen.length > 0) {
		await audit(db, {
			eventId: event.id,
			slug: event.slug,
			actionType: EVENT_ACTIONS.autoFreeze,
			actor: ACTOR_SYSTEM,
			metadata: { oldState: 'LIVE', newState: 'FROZEN', endsAt },
		});
	}
	return loadEvent(db, event.id);
}

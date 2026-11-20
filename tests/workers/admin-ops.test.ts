/**
 * Operator surface (m4.3): live per-slot stats, pre-flight, the post-event report
 * and the announcement undo window.
 *
 * These are read-only helpers on the admin path, so the risk is not a player-facing
 * break — it is an operator trusting a wrong number during an event. Each test is
 * built from a database state that would make a wrong number visible.
 */
import { eq } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import {
	announcements,
	antiCheatEvents,
	challenges,
	events,
	hintUsage,
	participants,
	solves,
	submissions,
} from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import { liveSlotStats, median } from '../../src/lib/admin/live-stats';
import { preflight } from '../../src/lib/admin/preflight';
import { eventReport, reportCsv } from '../../src/lib/admin/report';
import { ANNOUNCEMENT_UNDO_SECONDS, createAnnouncement, deleteAnnouncement } from '../../src/lib/admin';
import { adminActions } from '../../src/lib/db/schema';
import type { EventRow } from '../../src/lib/auth/types';

const STARTED = new Date('2026-07-08T10:00:00Z');

function slotId(slotToId: Map<number, number>, slot: number): number {
	const id = slotToId.get(slot);
	if (id === undefined) throw new Error(`no challenge row for slot ${slot}`);
	return id;
}

async function setup(rollEnd = 25_115_003) {
	const db = await freshDb();
	const res = await seedEvent(db, { ...DEV_EVENT, rollEnd });
	await syncChallengeRows(db, res.eventId);
	const seeded = await db.select().from(events).where(eq(events.id, res.eventId)).get();
	const event = { ...(seeded as EventRow), state: 'READY' as const, startedAt: STARTED };
	const players = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, res.eventId))
		.orderBy(participants.rollNumber);
	const slots = await db
		.select({ id: challenges.id, slot: challenges.slot })
		.from(challenges)
		.where(eq(challenges.eventId, res.eventId));
	return { db, event, players, slotToId: new Map(slots.map((c) => [c.slot, c.id])) };
}

describe('median', () => {
	it('is the middle value, and the mean of the two middles for an even count', () => {
		expect(median([])).toBeNull();
		expect(median([5])).toBe(5);
		expect(median([3, 1, 2])).toBe(2);
		expect(median([1, 2, 3, 4])).toBe(3); // round(2.5)
	});
});

describe('live per-slot stats', () => {
	it('counts solves, medians the time, and finds who is stuck', async () => {
		const { db, event, players, slotToId } = await setup(25_115_003);
		const [a, b, c] = players;
		await db.update(participants).set({ status: 'active', currentChallenge: 1 }).where(eq(participants.eventId, event.id));

		// A solves slot 1 after 60 s and slot 2 after 120 s; B solves slot 1 after 600 s.
		await db.insert(solves).values([
			{ eventId: event.id, participantId: a.id, challengeId: slotId(slotToId, 1), solvedAt: new Date(STARTED.getTime() + 60_000), timeFactor: 900, hintFactor: 1000, finalScore: 90_000 },
			{ eventId: event.id, participantId: a.id, challengeId: slotId(slotToId, 2), solvedAt: new Date(STARTED.getTime() + 120_000), timeFactor: 900, hintFactor: 1000, finalScore: 90_000 },
			{ eventId: event.id, participantId: b.id, challengeId: slotId(slotToId, 1), solvedAt: new Date(STARTED.getTime() + 600_000), timeFactor: 900, hintFactor: 1000, finalScore: 90_000 },
		]);
		await db.update(participants).set({ currentChallenge: 2 }).where(eq(participants.id, a.id));

		// C is on slot 1 and just got it wrong — stuck.
		await db.update(participants).set({ currentChallenge: 1 }).where(eq(participants.id, c.id));
		await db.insert(submissions).values({
			eventId: event.id,
			participantId: c.id,
			challengeId: slotId(slotToId, 1),
			submittedAnswer: 'wrong',
			isCorrect: false,
			createdAt: new Date(STARTED.getTime() + 700_000),
		});

		const now = new Date(STARTED.getTime() + 720_000);
		const stats = await liveSlotStats(db, event.id, STARTED, { now, stuckMinutes: 10 });
		const q1 = stats.find((s) => s.slot === 1);
		if (!q1) throw new Error('no stats for slot 1');
		expect(q1.solved).toBe(2);
		expect(q1.medianSeconds).toBe(330);
		expect(q1.onSlot).toBe(3); // the other three are still on slot 1
		expect(q1.stuck).toBe(1);
		const q2 = stats.find((s) => s.slot === 2);
		if (!q2) throw new Error('no stats for slot 2');
		expect(q2.solved).toBe(1);
		expect(q2.medianSeconds).toBe(120);
		// An old wrong attempt is not "stuck now".
		const later = await liveSlotStats(db, event.id, STARTED, { now: new Date(STARTED.getTime() + 2 * 3_600_000), stuckMinutes: 10 });
		expect(later.find((s) => s.slot === 1)?.stuck).toBe(0);
	});
});

describe('pre-flight', () => {
	it('passes a READY event that is actually startable', async () => {
		const { db, event } = await setup();
		const report = await preflight(db, env, event);
		expect(report.ready).toBe(true);
		const byId = new Map(report.checks.map((c) => [c.id, c]));
		expect(byId.get('migrations:latest')?.level).toBe('ok');
		expect(byId.get('event:state')?.level).toBe('ok');
		expect(byId.get('challenges:rows')?.level).toBe('ok');
		expect(byId.get('attribution:coverage')?.level).toBe('ok');
		expect(byId.get('artefacts:build')?.level).toBe('ok');
		// Never a secret value, only the fact that it is set.
		expect(JSON.stringify(report)).not.toContain(env.EVENT_SECRET);
	}, 120_000);

	it('fails an event with no participants', async () => {
		const db = await freshDb();
		const [ev] = await db
			.insert(events)
			.values({ name: 'Empty', slug: 'empty', state: 'READY', durationSeconds: 3600 })
			.returning();
		const report = await preflight(db, env, ev as EventRow);
		expect(report.ready).toBe(false);
		expect(report.checks.find((c) => c.id === 'participants:count')?.level).toBe('fail');
		expect(report.checks.find((c) => c.id === 'challenges:rows')?.level).toBe('fail');
	});
});

describe('post-event report', () => {
	it('names the hardest slot, the most-used hint, and the disqualified', async () => {
		const { db, event, players, slotToId } = await setup();
		const [a, b] = players;

		for (const p of [a, b]) {
			await db.insert(solves).values({
				eventId: event.id,
				participantId: p.id,
				challengeId: slotId(slotToId, 1),
				solvedAt: new Date(STARTED.getTime() + 60_000),
				timeFactor: 900,
				hintFactor: 1000,
				finalScore: 90_000,
			});
			await db.update(participants).set({ score: 90_000 }).where(eq(participants.id, p.id));
		}
		// Slot 2: only A solves it → lowest rate.
		await db.insert(solves).values({
			eventId: event.id,
			participantId: a.id,
			challengeId: slotId(slotToId, 2),
			solvedAt: new Date(STARTED.getTime() + 120_000),
			timeFactor: 900,
			hintFactor: 500,
			finalScore: 45_000,
		});
		// Hints: two on slot 3, one on slot 2 → slot 3 is most used.
		await db.insert(hintUsage).values([
			{ eventId: event.id, participantId: a.id, challengeId: slotId(slotToId, 3), hintNumber: 1 },
			{ eventId: event.id, participantId: b.id, challengeId: slotId(slotToId, 3), hintNumber: 1 },
			{ eventId: event.id, participantId: a.id, challengeId: slotId(slotToId, 2), hintNumber: 1 },
		]);
		// B is disqualified with two strikes.
		await db.update(participants).set({ status: 'disqualified' }).where(eq(participants.id, b.id));
		await db.insert(antiCheatEvents).values([
			{ eventId: event.id, submitterParticipantId: b.id, challengeId: slotId(slotToId, 15), matchedParticipantId: a.id, submittedAnswer: 'foreign-1' },
			{ eventId: event.id, submitterParticipantId: b.id, challengeId: slotId(slotToId, 16), matchedParticipantId: a.id, submittedAnswer: 'foreign-2' },
		]);

		const report = await eventReport(db, event);
		expect(report.participants).toBe(4);
		expect(report.hardest?.slot).toBe(2);
		expect(report.mostUsedHint).toEqual({ slot: 3, hints: 2 });
		expect(report.disqualified).toEqual([{ rollNumber: b.rollNumber, strikes: 2 }]);
		expect(report.standings[0].rollNumber).toBe(a.rollNumber);
		expect(report.standings.map((s) => s.rank)).toEqual([1, 2, 3, 4]);

		const csv = reportCsv(report);
		expect(csv).toContain('slot,title,solved,median_seconds,on_slot,stuck,hints,strikes');
		expect(csv).toContain('roll_number,strikes');
		expect(csv).toContain(`${b.rollNumber},2`);
		expect(csv).toContain('rank,roll_number,score_milli,solves,status');
	}, 120_000);
});

describe('announcement undo', () => {
	it('withdraws inside the window and refuses after it', async () => {
		const { db, event } = await setup();
		const now = new Date();

		const { id } = await createAnnouncement(db, { eventId: event.id, message: 'Ten minutes left.' });
		expect(await deleteAnnouncement(db, { eventId: event.id, id, now: new Date(now.getTime() + 10_000) })).toEqual({ result: 'deleted' });
		expect(await db.select().from(announcements).where(eq(announcements.eventId, event.id))).toHaveLength(0);

		const second = await createAnnouncement(db, { eventId: event.id, message: 'Typo.' });
		const late = await deleteAnnouncement(db, {
			eventId: event.id,
			id: second.id,
			now: new Date(now.getTime() + (ANNOUNCEMENT_UNDO_SECONDS + 1) * 1000),
		});
		expect(late).toEqual({ result: 'expired' });
		expect(await db.select().from(announcements).where(eq(announcements.eventId, event.id))).toHaveLength(1);

		// Both the send and the withdrawal are in the audit trail.
		const auditTypes = (await db.select().from(adminActions)).map((a) => a.actionType);
		expect(auditTypes).toContain('admin_announcement');
		expect(auditTypes).toContain('admin_announcement_undone');

		// Another event's id cannot be withdrawn through this event's id.
		const other = await createAnnouncement(db, { eventId: event.id, message: 'Other.' });
		expect(await deleteAnnouncement(db, { eventId: event.id + 1, id: other.id, now })).toEqual({ result: 'not_found' });
	});
});

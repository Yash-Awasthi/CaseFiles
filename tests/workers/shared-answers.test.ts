/**
 * m1.3.3 — shared-answer detection on the fixed-answer slots.
 *
 * Ten slots have one answer for everyone, so an answer copied between players
 * leaves no other trace. The admin overview groups normalized submissions per
 * fixed slot and reports any text two or more players sent. It never punishes
 * anyone: a shared fixed answer is evidence for a human, not a verdict.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb, type Db } from './db';
import { challenges, events, participants } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import { getAdminOverview } from '../../src/lib/admin';
import { processSubmission } from '../../src/lib/submission';
import type { EventRow, ParticipantRow } from '../../src/lib/auth/types';

const ENV = { EVENT_SECRET: 'phase5-test-secret-DO-NOT-USE-00000000' };
const STARTED = new Date('2026-07-08T10:00:00Z');

/** Slot 2 is a fixed-answer slot; slot 8 is attribution-enabled. */
const FIXED_SLOT = 2;
const ATTRIBUTION_SLOT = 8;

const ROLL_A = 25_115_000;
const ROLL_B = 25_115_001;

let db: Db;
let event: EventRow;

beforeEach(async () => {
	db = await freshDb();
	const res = await seedEvent(db, DEV_EVENT);
	await syncChallengeRows(db, res.eventId);
	const seeded = await db.select().from(events).where(eq(events.id, res.eventId)).get();
	event = { ...(seeded as EventRow), startedAt: STARTED };
});

async function participantByRoll(roll: number): Promise<ParticipantRow> {
	const row = await db
		.select()
		.from(participants)
		.where(and(eq(participants.eventId, event.id), eq(participants.rollNumber, roll)))
		.get();
	return row as ParticipantRow;
}

/** Move a participant to `slot` so the submission is accepted for that slot. */
async function setCurrent(roll: number, slot: number): Promise<void> {
	await db
		.update(participants)
		.set({ currentChallenge: slot })
		.where(and(eq(participants.eventId, event.id), eq(participants.rollNumber, roll)));
}

function submit(roll: number, slot: number, answer: string) {
	return participantByRoll(roll).then((p) =>
		processSubmission(db, { env: ENV, event, participant: p, slot, rawAnswer: answer, now: STARTED }),
	);
}

async function sharedAnswers() {
	const overview = await getAdminOverview(db, event, STARTED);
	return overview.sharedAnswers;
}

describe('shared answers on fixed-answer slots', () => {
	it('reports the same answer from two players, with both rolls', async () => {
		await setCurrent(ROLL_A, FIXED_SLOT);
		await setCurrent(ROLL_B, FIXED_SLOT);
		// Case and surrounding whitespace differ; normalization (trim + lowercase,
		// src/lib/validation/answer.ts) makes them one answer. Internal spacing is
		// NOT normalized, by design.
		await submit(ROLL_A, FIXED_SLOT, 'josiah marrow');
		await submit(ROLL_B, FIXED_SLOT, '  JOSIAH MARROW ');

		const shared = await sharedAnswers();
		expect(shared).toHaveLength(1);
		expect(shared[0].slot).toBe(FIXED_SLOT);
		expect(shared[0].players).toBe(2);
		expect(shared[0].rolls).toEqual([ROLL_A, ROLL_B]);
	});

	it('reports nothing when only one player submitted that answer', async () => {
		await setCurrent(ROLL_A, FIXED_SLOT);
		await setCurrent(ROLL_B, FIXED_SLOT);
		await submit(ROLL_A, FIXED_SLOT, 'only-once');
		await submit(ROLL_B, FIXED_SLOT, 'something-else');

		expect(await sharedAnswers()).toEqual([]);
	});

	it('never reports attribution slots — those go through the ownership map', async () => {
		await setCurrent(ROLL_A, ATTRIBUTION_SLOT);
		await setCurrent(ROLL_B, ATTRIBUTION_SLOT);
		await submit(ROLL_A, ATTRIBUTION_SLOT, 'identical-text');
		await submit(ROLL_B, ATTRIBUTION_SLOT, 'identical-text');

		expect(await sharedAnswers()).toEqual([]);
	});

	it('counts the same player twice as one player, not a collision', async () => {
		await setCurrent(ROLL_A, FIXED_SLOT);
		await submit(ROLL_A, FIXED_SLOT, 'same-player-typo');
		await submit(ROLL_A, FIXED_SLOT, 'same-player-typo');

		expect(await sharedAnswers()).toEqual([]);
	});

	it('leaves the challenge rows and strikes untouched (no automatic punishment)', async () => {
		await setCurrent(ROLL_A, FIXED_SLOT);
		await setCurrent(ROLL_B, FIXED_SLOT);
		await submit(ROLL_A, FIXED_SLOT, 'shared-wrong');
		await submit(ROLL_B, FIXED_SLOT, 'shared-wrong');

		const overview = await getAdminOverview(db, event, STARTED);
		expect(overview.sharedAnswers).toHaveLength(1);
		expect(overview.antiCheatEvents).toEqual([]);
		const both = await db.select().from(participants).where(eq(participants.eventId, event.id));
		const a = both.find((p) => p.rollNumber === ROLL_A)!;
		const b = both.find((p) => p.rollNumber === ROLL_B)!;
		expect(a.status).toBe('registered');
		expect(b.status).toBe('registered');
	});

	it('the fixed slot really is a fixed-answer slot in the registry', async () => {
		const row = await db
			.select({ attributionEnabled: challenges.attributionEnabled })
			.from(challenges)
			.where(and(eq(challenges.eventId, event.id), eq(challenges.slot, FIXED_SLOT)))
			.get();
		expect(row?.attributionEnabled).toBe(false);
	});
});

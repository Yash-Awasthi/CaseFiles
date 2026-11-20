/**
 * Ending state (m5.4): a participant who has solved all 30 slots.
 *
 * The claim is narrow and testable: after slot 30 the player is finished — the
 * frontier saturates at 30 (no slot 31), every slot reads `solved` so no slot
 * offers an answer form again, and a re-submit cannot add a second solve or a
 * second score. The "no lead card on home" half is a rendering rule and is
 * asserted from the same data the page derives it from.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { challenges, events, participants, solves } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import { getChallengeAccessStatus, getChallengeAccessStatusFor } from '../../src/lib/challenges/access';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getEventRoster } from '../../src/lib/challenges/roster';
import { processSubmission } from '../../src/lib/submission/submit';
import { TOTAL_SLOTS } from '../../src/lib/challenges/registry';
import type { EventRow } from '../../src/lib/auth/types';

const ENV = { EVENT_SECRET: 'ending-test-secret-DO-NOT-USE-000000' };

async function scenario() {
	const db = await freshDb();
	const { eventId } = await seedEvent(db, DEV_EVENT);
	await syncChallengeRows(db, eventId);
	await db
		.update(events)
		.set({ state: 'LIVE', startedAt: new Date(Date.now() - 600_000) })
		.where(eq(events.id, eventId));

	const event = await db.select().from(events).where(eq(events.id, eventId)).get();
	const participant = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, eventId))
		.orderBy(participants.rollNumber)
		.get();
	if (!event || !participant) throw new Error('seed row missing');

	const rows = await db
		.select({ id: challenges.id, slot: challenges.slot })
		.from(challenges)
		.where(eq(challenges.eventId, eventId));
	const bySlot = new Map(rows.map((r) => [r.slot, r.id]));

	// Solve slots 1..29, and stand the player on slot 30 with a real score.
	for (let slot = 1; slot < TOTAL_SLOTS; slot++) {
		const id = bySlot.get(slot);
		if (!id) throw new Error(`no challenge row for slot ${slot}`);
		await db.insert(solves).values({
			eventId,
			participantId: participant.id,
			challengeId: id,
			solvedAt: new Date(Date.now() - (60 - slot) * 60_000),
			timeFactor: 900,
			hintFactor: 1000,
			finalScore: 90_000,
		});
	}
	await db
		.update(participants)
		.set({ currentChallenge: TOTAL_SLOTS, score: 29 * 90_000 })
		.where(eq(participants.id, participant.id));

	const refreshed = await db.select().from(participants).where(eq(participants.id, participant.id)).get();
	if (!refreshed) throw new Error('participant vanished');

	const roster = await getEventRoster(db, eventId);
	const q30 = await generateChallengeForParticipant(
		{ env: ENV, event, rollNumber: refreshed.rollNumber, roster },
		TOTAL_SLOTS,
	);

	return {
		db,
		event: event as EventRow,
		participant: refreshed,
		eventId,
		challengeId: bySlot.get(TOTAL_SLOTS) as number,
		answer: (q30.instance.privateData as { answer: string }).answer,
	};
}

describe('ending state', () => {
	it('the frontier saturates: 30 solved means no slot is current and none is 31', async () => {
		const { db, event, participant, eventId, challengeId, answer } = await scenario();
		const solved = await processSubmission(db, {
			env: ENV,
			event,
			participant,
			slot: TOTAL_SLOTS,
			rawAnswer: answer,
			now: new Date(),
		});

		expect(solved.outcome).toBe('correct');
		if (solved.outcome !== 'correct') throw new Error('unreachable');
		expect(solved.completed).toBe(true);
		// Slot 30 saturates at 30 — the next unlocked slot does not become 31.
		expect(solved.currentChallenge).toBe(TOTAL_SLOTS);

		const after = await db.select().from(participants).where(eq(participants.id, participant.id)).get();
		if (!after) throw new Error('participant vanished');
		expect(after.currentChallenge).toBe(TOTAL_SLOTS);

		// The page derives "completed" from the solve rows; every slot must read solved
		// so no challenge page renders an answer form for a finished player.
		const totalSolves = await db
			.select({ challengeId: solves.challengeId })
			.from(solves)
			.where(and(eq(solves.eventId, eventId), eq(solves.participantId, after.id)));
		expect(totalSolves).toHaveLength(TOTAL_SLOTS);
		expect(totalSolves.filter((r) => r.challengeId === challengeId)).toHaveLength(1);

		const slotRows = await db
			.select({ id: challenges.id, slot: challenges.slot })
			.from(challenges)
			.where(eq(challenges.eventId, eventId));
		const slotById = new Map(slotRows.map((r) => [r.id, r.slot]));
		const solvedSlots = new Set(totalSolves.map((r) => slotById.get(r.challengeId) as number));
		expect(solvedSlots.size).toBe(TOTAL_SLOTS);
		for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
			expect(getChallengeAccessStatusFor(after, slot, solvedSlots), `slot ${slot}`).toBe('solved');
			// Without the solve rows the raw counter still says 30 is the frontier.
			expect(getChallengeAccessStatus(after, slot), `raw slot ${slot}`).toBe(
				slot === TOTAL_SLOTS ? 'current' : 'solved',
			);
		}
	});

	it('a finished player cannot add a second solve or change their score', async () => {
		const { db, event, participant, eventId, answer } = await scenario();
		const first = await processSubmission(db, {
			env: ENV,
			event,
			participant,
			slot: TOTAL_SLOTS,
			rawAnswer: answer,
			now: new Date(),
		});
		expect(first.outcome).toBe('correct');

		const scored = await db.select().from(participants).where(eq(participants.id, participant.id)).get();
		if (!scored) throw new Error('participant vanished');
		const scoreAfterFirst = scored.score;

		// Same answer again, then a wrong one: both are refused by progression, not
		// re-scored, and neither writes a second solve row.
		const again = await processSubmission(db, {
			env: ENV,
			event,
			participant: scored,
			slot: TOTAL_SLOTS,
			rawAnswer: answer,
			now: new Date(),
		});
		expect(again.outcome).toBe('already_solved');

		const wrong = await processSubmission(db, {
			env: ENV,
			event,
			participant: scored,
			slot: TOTAL_SLOTS,
			rawAnswer: 'not the answer',
			now: new Date(),
		});
		expect(wrong.outcome).toBe('already_solved');

		const finalRow = await db.select().from(participants).where(eq(participants.id, participant.id)).get();
		expect(finalRow?.score).toBe(scoreAfterFirst);

		const rows = await db
			.select({ id: solves.id })
			.from(solves)
			.where(and(eq(solves.eventId, eventId), eq(solves.participantId, participant.id)));
		expect(rows).toHaveLength(TOTAL_SLOTS);
	});
});

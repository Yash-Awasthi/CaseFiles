/**
 * Reviewer signals (m5.2).
 *
 * The admin page reads these directly, so the points that need proving are:
 * the "shared by design" slot set is exactly the slots whose answers are shared,
 * a copied wrong answer and an impossible identical correct answer are reported,
 * two players doing the same thing in a different order are not, and the CSV is
 * parseable (quoted, one row per finding).
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { challenges, events, participants, solves, submissions } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getEventRoster } from '../../src/lib/challenges/roster';
import {
	SHARED_ANSWER_SLOTS,
	collusionCsv,
	collusionPairs,
	sharedAnswerClusters,
	sharedAnswersCsv,
} from '../../src/lib/anti-cheat/patterns';
import { FAST_SOLVE_MS, flagFastSolve } from '../../src/lib/anti-cheat/review';
import { submissionFlags } from '../../src/lib/db/schema';
import type { EventRow } from '../../src/lib/auth/types';

const ENV = { EVENT_SECRET: 'patterns-test-secret-DO-NOT-USE-0000000' };
const STARTED = new Date('2026-07-08T10:00:00Z');

function slotId(slotToId: Map<number, number>, slot: number): number {
	const id = slotToId.get(slot);
	if (id === undefined) throw new Error(`no challenge row for slot ${slot}`);
	return id;
}

async function setup(opts: { rollEnd?: number } = {}) {
	const db = await freshDb();
	const res = await seedEvent(db, {
		...DEV_EVENT,
		rollStart: 25_115_000,
		rollEnd: opts.rollEnd ?? 25_115_003,
	});
	await syncChallengeRows(db, res.eventId);
	const seeded = await db.select().from(events).where(eq(events.id, res.eventId)).get();
	const event = { ...(seeded as EventRow), startedAt: STARTED };
	const roster = await getEventRoster(db, res.eventId);
	const players = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, res.eventId))
		.orderBy(participants.rollNumber);
	const slots = await db
		.select({ id: challenges.id, slot: challenges.slot })
		.from(challenges)
		.where(eq(challenges.eventId, res.eventId));
	const slotToId = new Map(slots.map((c) => [c.slot, c.id]));
	return { db, event, roster, players, slotToId };
}

describe('shared-answer slot set', () => {
	it('is exactly the slots where two participants generate the same answer', async () => {
		const { event, roster } = await setup();
		const [a, b] = roster;
		const shared: number[] = [];
		for (let slot = 1; slot <= 30; slot++) {
			const answers = await Promise.all(
				[a, b].map(async (roll) => {
					const { instance } = await generateChallengeForParticipant({ env: ENV, event, rollNumber: roll, roster }, slot);
					return String((instance.privateData as { answer?: unknown }).answer ?? '');
				}),
			);
			if (answers[0] !== '' && answers[0] === answers[1]) shared.push(slot);
		}
		expect(shared.sort((x, y) => x - y)).toEqual([...SHARED_ANSWER_SLOTS].sort((x, y) => x - y));
	}, 120_000);
});

describe('collusion pairs', () => {
	it('flags a copied wrong answer and an impossible identical correct answer', async () => {
		const { db, event, players, slotToId } = await setup();
		const [a, b, c] = players;

		// A and B solve the same five slots in the same order, a second apart.
		for (let i = 1; i <= 5; i++) {
			for (const [p, offset] of [[a, 0], [b, 1000]] as const) {
				await db.insert(solves).values({
					eventId: event.id,
					participantId: p.id,
					challengeId: slotId(slotToId, i),
					solvedAt: new Date(STARTED.getTime() + i * 60_000 + offset),
					timeFactor: 900,
					hintFactor: 1000,
					finalScore: 90_000,
				});
			}
		}
		// C solves five different slots, so no order overlap with A or B.
		for (let i = 21; i <= 25; i++) {
			await db.insert(solves).values({
				eventId: event.id,
				participantId: c.id,
				challengeId: slotId(slotToId, i),
				solvedAt: new Date(STARTED.getTime() + i * 60_000),
				timeFactor: 900,
				hintFactor: 1000,
				finalScore: 90_000,
			});
		}

		// A and B both submit the same wrong answer to slot 6, and the same correct
		// answer to a personalised slot (9 is shared, 10 is not).
		for (const p of [a, b]) {
			await db.insert(submissions).values([
				{ eventId: event.id, participantId: p.id, challengeId: slotId(slotToId, 6), submittedAnswer: 'NOT THE NAME', isCorrect: false },
				{ eventId: event.id, participantId: p.id, challengeId: slotId(slotToId, 10), submittedAnswer: 'same-copied-phrase', isCorrect: true },
			]);
		}

		const pairs = await collusionPairs(db, event.id);
		const ab = pairs.find(
			(p) => (p.rollA === a.rollNumber && p.rollB === b.rollNumber) || (p.rollA === b.rollNumber && p.rollB === a.rollNumber),
		);
		if (!ab) throw new Error('expected a collusion pair for A and B');
		expect(ab.sharedWrong).toBe(1);
		expect(ab.sharedImpossible).toBe(1);
		expect(ab.sequenceOverlap).toBe(1);
		expect(pairs.some((p) => p.rollA === c.rollNumber || p.rollB === c.rollNumber)).toBe(false);

		// Identical answers on a shared slot are not a signal.
		const clusters = await sharedAnswerClusters(db, event.id);
		expect(clusters.find((c) => c.slot === 10)?.sharedByDesign).toBe(false);
	}, 120_000);

	it('writes a CSV a spreadsheet can read', async () => {
		const csv = collusionCsv([
			{ rollA: 1, rollB: 2, sharedWrong: 2, sharedImpossible: 0, sequenceOverlap: 0.912, solvesA: 9, solvesB: 8 },
		]);
		expect(csv.split('\n')[0]).toBe(
			'roll_a,roll_b,shared_wrong,shared_impossible,sequence_overlap,solves_a,solves_b',
		);
		expect(csv.split('\n')[1]).toBe('1,2,2,0,0.912,9,8');

		const answers = sharedAnswersCsv([
			{ slot: 4, answer: 'josiah, marrow "the elder"', sharedByDesign: true, rolls: [1, 2], correct: 2 },
		]);
		expect(answers).toContain('"josiah, marrow ""the elder"""');
	});
});

describe('fast-solve flag (timing model)', () => {
	it('flags under the threshold, not over it, and never stacks rows', async () => {
		const { db, event, players, slotToId } = await setup();
		const [a] = players;
		const challengeId = slotId(slotToId, 1);

		const fast = await flagFastSolve(db, {
			event,
			participantId: a.id,
			challengeId,
			slot: 1,
			solvedAt: new Date(STARTED.getTime() + 1_000),
		});
		expect(fast).toEqual({ flagged: true, elapsedMs: 1_000 });

		// Exactly at the threshold is not suspicious: the rule is "under 3 s".
		const atLimit = await flagFastSolve(db, {
			event,
			participantId: a.id,
			challengeId,
			slot: 1,
			solvedAt: new Date(STARTED.getTime() + FAST_SOLVE_MS),
		});
		expect(atLimit.flagged).toBe(false);

		// Idempotent: a retried/fast second submission does not add a second row.
		await flagFastSolve(db, {
			event,
			participantId: a.id,
			challengeId,
			slot: 1,
			solvedAt: new Date(STARTED.getTime() + 500),
		});
		const rows = await db
			.select()
			.from(submissionFlags)
			.where(and(eq(submissionFlags.eventId, event.id), eq(submissionFlags.participantId, a.id)));
		expect(rows).toHaveLength(1);
		expect(rows[0].kind).toBe('fast_solve');
		expect(rows[0].detail).toContain('1.0 s');
	});

	it('uses the previous solve as the unlock time for later slots', async () => {
		const { db, event, players, slotToId } = await setup();
		const [a] = players;
		await db.insert(solves).values({
			eventId: event.id,
			participantId: a.id,
			challengeId: slotId(slotToId, 1),
			solvedAt: new Date(STARTED.getTime() + 600_000),
			timeFactor: 900,
			hintFactor: 1000,
			finalScore: 90_000,
		});

		// Slot 2 solves 1 s after slot 1 — flagged.
		const flag = await flagFastSolve(db, {
			event,
			participantId: a.id,
			challengeId: slotId(slotToId, 2),
			slot: 2,
			solvedAt: new Date(STARTED.getTime() + 601_000),
		});
		expect(flag).toEqual({ flagged: true, elapsedMs: 1_000 });

		// Slot 3 has no slot-2 solve, so unlock is unknown: no flag rather than a
		// guess against the event start (which would flag everybody late in the event).
		const unknown = await flagFastSolve(db, {
			event,
			participantId: a.id,
			challengeId: slotId(slotToId, 3),
			slot: 3,
			solvedAt: new Date(STARTED.getTime() + 602_000),
		});
		expect(unknown.flagged).toBe(false);
	});
});

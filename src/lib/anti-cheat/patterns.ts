/**
 * Collusion and plagiarism signals (m5.2).
 *
 * Three independent facts, deliberately not merged into a "cheat score":
 *
 * 1. **Shared wrong answers.** Two players typing the same wrong text is copying;
 *    ten players typing the same right text on a fixed slot is the design.
 * 2. **Impossible shared correct answers.** Ten slots answer identically for the
 *    whole roster (docs/ANSWER-MODEL.md); every other slot's answer is derived per
 *    player, so an identical *correct* answer outside that set cannot happen
 *    honestly and is a much stronger signal than a shared wrong one.
 * 3. **Solve-order overlap.** Players solving the same 30 slots in the same order
 *    within seconds of each other. A high overlap is a hint, never proof: the case
 *    is linear, so honest players overlap heavily on the first slots. The threshold
 *    is therefore high and the result is a review list.
 *
 * Nothing here changes a score, a status or a strike. The anti-cheat strike path is
 * `service.ts` and stays the only thing that can disqualify.
 */
import { eq, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import { challenges, participants, solves, submissions } from '../db/schema';

/**
 * Slots whose answer is the same for every player (docs/ANSWER-MODEL.md). Kept as
 * a constant because the answer text is not stored with "shared" metadata;
 * `tests/workers/patterns.test.ts` asserts the set is exactly the slots where two
 * participants' generated answers are equal, so it cannot drift.
 */
export const SHARED_ANSWER_SLOTS: ReadonlySet<number> = new Set([2, 4, 5, 6, 7, 9, 13, 19, 20, 21]);

export interface CollusionPair {
	rollA: number;
	rollB: number;
	/** Distinct (slot, answer) pairs both submitted and both got wrong. */
	sharedWrong: number;
	/** Identical *correct* answers on a slot that is personalised — impossible honestly. */
	sharedImpossible: number;
	/** 2·LCS(solve orders)/(nA+nB), 0..1. */
	sequenceOverlap: number;
	solvesA: number;
	solvesB: number;
}

export interface CollusionOptions {
	/** Both players need at least this many solves for the order signal to mean anything. */
	minSolves?: number;
	/** Overlap at or above this is reported. 0.9 = same order almost exactly. */
	minOverlap?: number;
	/** Shared wrong answers at or above this are reported regardless of order. */
	minSharedWrong?: number;
}

export interface SharedAnswerCluster {
	slot: number;
	answer: string;
	/** True when this slot answers identically by design. */
	sharedByDesign: boolean;
	rolls: number[];
	/** How many of the submissions in the cluster were correct. */
	correct: number;
}

function lcs(a: number[], b: number[]): number {
	const previous = new Array<number>(b.length + 1).fill(0);
	const current = new Array<number>(b.length + 1).fill(0);
	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			current[j] = a[i - 1] === b[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1]);
		}
		for (let j = 0; j <= b.length; j++) previous[j] = current[j];
	}
	return previous[b.length];
}

/** Every pair of players worth a reviewer's attention, worst first. */
export async function collusionPairs(
	db: DB,
	eventId: number,
	opts: CollusionOptions = {},
): Promise<CollusionPair[]> {
	const minSolves = opts.minSolves ?? 5;
	const minOverlap = opts.minOverlap ?? 0.9;
	const minSharedWrong = opts.minSharedWrong ?? 2;

	const solveRows = await db
		.select({
			participantId: solves.participantId,
			rollNumber: participants.rollNumber,
			slot: challenges.slot,
			solvedAt: solves.solvedAt,
		})
		.from(solves)
		.innerJoin(challenges, eq(solves.challengeId, challenges.id))
		.innerJoin(participants, eq(solves.participantId, participants.id))
		.where(eq(solves.eventId, eventId))
		.orderBy(solves.participantId, solves.solvedAt);

	const rolls = new Map<number, number>();
	const orders = new Map<number, number[]>();
	for (const row of solveRows) {
		rolls.set(row.participantId, row.rollNumber);
		const order = orders.get(row.participantId) ?? [];
		order.push(row.slot);
		orders.set(row.participantId, order);
	}

	// Identical answers, per slot, per player. `lower(trim(...))` is the same
	// normalization as the validator boundary (src/lib/validation/answer.ts).
	const normalized = sql<string>`lower(trim(${submissions.submittedAnswer}))`;
	const answerRows = await db
		.select({
			participantId: submissions.participantId,
			rollNumber: participants.rollNumber,
			slot: challenges.slot,
			answer: normalized,
			isCorrect: submissions.isCorrect,
		})
		.from(submissions)
		.innerJoin(challenges, eq(submissions.challengeId, challenges.id))
		.innerJoin(participants, eq(submissions.participantId, participants.id))
		.where(eq(submissions.eventId, eventId));

	type AnswerKey = string;
	const owners = new Map<AnswerKey, { slot: number; isCorrect: boolean; players: Map<number, number> }>();
	for (const row of answerRows) {
		const key = `${row.slot}\u0000${row.answer}\u0000${row.isCorrect ? 1 : 0}`;
		const entry = owners.get(key) ?? { slot: row.slot, isCorrect: row.isCorrect, players: new Map() };
		entry.players.set(row.participantId, row.rollNumber);
		owners.set(key, entry);
	}

	const sharedWrong = new Map<string, number>();
	const sharedImpossible = new Map<string, number>();
	const pairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
	const bump = (map: Map<string, number>, a: number, b: number) => {
		const key = pairKey(a, b);
		map.set(key, (map.get(key) ?? 0) + 1);
	};

	for (const entry of owners.values()) {
		if (entry.players.size < 2) continue;
		const ids = [...entry.players.keys()].sort((x, y) => x - y);
		const impossible = entry.isCorrect && !SHARED_ANSWER_SLOTS.has(entry.slot);
		for (let i = 0; i < ids.length; i++) {
			for (let j = i + 1; j < ids.length; j++) {
				if (impossible) bump(sharedImpossible, ids[i], ids[j]);
				else if (!entry.isCorrect) bump(sharedWrong, ids[i], ids[j]);
			}
		}
	}

	const pairs: CollusionPair[] = [];
	const ids = [...orders.keys()];
	for (let i = 0; i < ids.length; i++) {
		for (let j = i + 1; j < ids.length; j++) {
			const a = ids[i];
			const b = ids[j];
			const orderA = orders.get(a) ?? [];
			const orderB = orders.get(b) ?? [];
			if (orderA.length < minSolves || orderB.length < minSolves) continue;

			const overlap = (2 * lcs(orderA, orderB)) / (orderA.length + orderB.length);
			const key = pairKey(a, b);
			const wrong = sharedWrong.get(key) ?? 0;
			const impossible = sharedImpossible.get(key) ?? 0;
			if (overlap < minOverlap && wrong < minSharedWrong && impossible === 0) continue;

			pairs.push({
				rollA: rolls.get(a) ?? a,
				rollB: rolls.get(b) ?? b,
				sharedWrong: wrong,
				sharedImpossible: impossible,
				sequenceOverlap: Math.round(overlap * 1000) / 1000,
				solvesA: orderA.length,
				solvesB: orderB.length,
			});
		}
	}

	// Worst first: impossible-but-identical beats a shared wrong answer, which beats
	// order overlap alone.
	pairs.sort(
		(x, y) =>
			y.sharedImpossible - x.sharedImpossible ||
			y.sharedWrong - x.sharedWrong ||
			y.sequenceOverlap - x.sequenceOverlap ||
			x.rollA - y.rollA ||
			x.rollB - y.rollB,
	);
	return pairs;
}

/**
 * Identical answers, clustered, for the post-event report. Unlike
 * `collusionPairs`, this keeps the clusters that are expected by design and marks
 * them, because "12 players gave the same answer to Q4" is only meaningful next to
 * "and Q4 is a fixed slot".
 */
export async function sharedAnswerClusters(db: DB, eventId: number): Promise<SharedAnswerCluster[]> {
	const normalized = sql<string>`lower(trim(${submissions.submittedAnswer}))`;
	const rows = await db
		.select({
			slot: challenges.slot,
			answer: normalized,
			rollNumber: participants.rollNumber,
			isCorrect: submissions.isCorrect,
		})
		.from(submissions)
		.innerJoin(challenges, eq(submissions.challengeId, challenges.id))
		.innerJoin(participants, eq(submissions.participantId, participants.id))
		.where(eq(submissions.eventId, eventId));

	const grouped = new Map<string, { slot: number; answer: string; rolls: Set<number>; correct: number }>();
	for (const row of rows) {
		const key = `${row.slot}\u0000${row.answer}`;
		const entry = grouped.get(key) ?? { slot: row.slot, answer: row.answer, rolls: new Set<number>(), correct: 0 };
		entry.rolls.add(row.rollNumber);
		if (row.isCorrect) entry.correct += 1;
		grouped.set(key, entry);
	}

	return [...grouped.values()]
		.filter((entry) => entry.rolls.size > 1)
		.map((entry) => ({
			slot: entry.slot,
			answer: entry.answer,
			sharedByDesign: SHARED_ANSWER_SLOTS.has(entry.slot),
			rolls: [...entry.rolls].sort((a, b) => a - b),
			correct: entry.correct,
		}))
		.sort((a, b) => a.slot - b.slot || b.rolls.length - a.rolls.length);
}

/** Quote a CSV field; answers can contain commas and quotes. */
function csvField(value: string | number | boolean): string {
	const text = String(value);
	return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function collusionCsv(pairs: CollusionPair[]): string {
	const header = 'roll_a,roll_b,shared_wrong,shared_impossible,sequence_overlap,solves_a,solves_b';
	const lines = pairs.map((p) =>
		[p.rollA, p.rollB, p.sharedWrong, p.sharedImpossible, p.sequenceOverlap, p.solvesA, p.solvesB]
			.map(csvField)
			.join(','),
	);
	return `${[header, ...lines].join('\n')}\n`;
}

export function sharedAnswersCsv(clusters: SharedAnswerCluster[]): string {
	const header = 'slot,answer,shared_by_design,rolls,correct_submissions';
	const lines = clusters.map((c) =>
		[c.slot, c.answer, c.sharedByDesign, c.rolls.join(' '), c.correct].map(csvField).join(','),
	);
	return `${[header, ...lines].join('\n')}\n`;
}

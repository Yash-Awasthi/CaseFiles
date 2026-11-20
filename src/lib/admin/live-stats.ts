/**
 * Live per-slot view for the operator (m4.3).
 *
 * The admin page already shows totals. What an operator needs during the three
 * hours is per-slot shape: how many solved it, how long it took (median, not mean —
 * one player who walked away skews a mean), who is stuck on it right now, how many
 * hints it is costing, and where the strikes are. All from one grouped query per
 * table; this runs on an admin page load, not on the player path.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import { antiCheatEvents, challenges, hintUsage, participants, solves, submissions } from '../db/schema';
import { getChallengeBySlot } from '../challenges/registry';

export interface SlotLiveStats {
	slot: number;
	title: string;
	solved: number;
	/** Median seconds from the authoritative start to the solve, null before any solve. */
	medianSeconds: number | null;
	/** Players currently on this slot (progression pointer). */
	onSlot: number;
	/** Of those, the ones with a wrong attempt in the last `stuckMinutes`. */
	stuck: number;
	/** Hint reveals on this challenge. */
	hints: number;
	/** Anti-cheat strikes recorded on this challenge. */
	strikes: number;
}

export interface LiveStatsOptions {
	/** A player on the slot with no correct answer and a recent wrong attempt. */
	stuckMinutes?: number;
	now?: Date;
}

/** Median of a list of numbers, integer seconds, null when empty. */
export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export async function liveSlotStats(
	db: DB,
	eventId: number,
	startedAt: Date,
	opts: LiveStatsOptions = {},
): Promise<SlotLiveStats[]> {
	const stuckMinutes = opts.stuckMinutes ?? 10;
	const now = opts.now ?? new Date();
	const since = new Date(now.getTime() - stuckMinutes * 60_000);

	const slots = await db
		.select({ id: challenges.id, slot: challenges.slot })
		.from(challenges)
		.where(eq(challenges.eventId, eventId))
		.orderBy(challenges.slot);

	// Solve time per slot, as integers: (solved_at - event start).
	const solveRows = await db
		.select({
			slot: challenges.slot,
			elapsed: sql<number>`${solves.solvedAt} - ${Math.floor(startedAt.getTime() / 1000)}`,
		})
		.from(solves)
		.innerJoin(challenges, eq(solves.challengeId, challenges.id))
		.where(eq(solves.eventId, eventId));

	const hintRows = await db
		.select({ slot: challenges.slot, count: sql<number>`COUNT(*)` })
		.from(hintUsage)
		.innerJoin(challenges, eq(hintUsage.challengeId, challenges.id))
		.where(eq(hintUsage.eventId, eventId))
		.groupBy(challenges.slot);

	const strikeRows = await db
		.select({ slot: challenges.slot, count: sql<number>`COUNT(*)` })
		.from(antiCheatEvents)
		.innerJoin(challenges, eq(antiCheatEvents.challengeId, challenges.id))
		.where(eq(antiCheatEvents.eventId, eventId))
		.groupBy(challenges.slot);

	const onSlotRows = await db
		.select({ slot: participants.currentChallenge, count: sql<number>`COUNT(*)` })
		.from(participants)
		.where(and(eq(participants.eventId, eventId), eq(participants.status, 'active')))
		.groupBy(participants.currentChallenge);

	const stuckRows = await db
		.select({ slot: challenges.slot, count: sql<number>`COUNT(DISTINCT ${submissions.participantId})` })
		.from(submissions)
		.innerJoin(challenges, eq(submissions.challengeId, challenges.id))
		.innerJoin(participants, eq(submissions.participantId, participants.id))
		.where(
			and(
				eq(submissions.eventId, eventId),
				eq(submissions.isCorrect, false),
				eq(participants.currentChallenge, challenges.slot),
				gte(submissions.createdAt, since),
			),
		)
		.groupBy(challenges.slot);

	const bySlot = <T extends { slot: number }>(rows: T[], pick: (row: T) => number) =>
		new Map(rows.map((row) => [row.slot, pick(row)]));

	const hints = bySlot(hintRows, (r) => Number(r.count));
	const strikes = bySlot(strikeRows, (r) => Number(r.count));
	const onSlot = bySlot(onSlotRows, (r) => Number(r.count));
	const stuck = bySlot(stuckRows, (r) => Number(r.count));

	const elapsedBySlot = new Map<number, number[]>();
	for (const row of solveRows) {
		const list = elapsedBySlot.get(row.slot) ?? [];
		list.push(Math.max(0, Number(row.elapsed)));
		elapsedBySlot.set(row.slot, list);
	}

	return slots.map((slot) => {
		const times = elapsedBySlot.get(slot.slot) ?? [];
		return {
			slot: slot.slot,
			title: getChallengeBySlot(slot.slot)?.metadata.title ?? `Q${slot.slot}`,
			solved: times.length,
			medianSeconds: median(times),
			onSlot: onSlot.get(slot.slot) ?? 0,
			stuck: stuck.get(slot.slot) ?? 0,
			hints: hints.get(slot.slot) ?? 0,
			strikes: strikes.get(slot.slot) ?? 0,
		};
	});
}

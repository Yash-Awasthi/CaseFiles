/**
 * Timing model (m5.2): a correct solve that arrives less than three seconds after
 * the slot unlocked is flagged for a human to read.
 *
 * "Unlocked" is derived from server state only, never from the client: slot 1
 * unlocks at the authoritative event start, and slot n > 1 unlocks when slot n-1
 * was solved (the solve row's own `solved_at`). The window is a floor for
 * plausibility, not a judgement — a fast player on a trivial slot can be honest,
 * and a bot that waits four seconds clear of the threshold is not caught by this.
 * That is why it writes a reviewer flag and never a strike.
 */
import { and, eq } from 'drizzle-orm';
import type { EventRow } from '../auth/types';
import type { DB } from '../db/client';
import { challenges, solves, submissionFlags } from '../db/schema';

/** Below this, a solve is worth a look. Chosen at 3 s: a human cannot read a prompt and type an answer faster. */
export const FAST_SOLVE_MS = 3000;

/**
 * When the slot became available to this participant, or null when that cannot be
 * established (slot 1 with no authoritative start, or a gap in the solve chain).
 */
export async function unlockedAt(
	db: DB,
	event: EventRow,
	participantId: number,
	slot: number,
	startedAt: Date | null,
): Promise<Date | null> {
	if (slot <= 1) return startedAt;
	const previous = await db
		.select({ solvedAt: solves.solvedAt })
		.from(solves)
		.innerJoin(challenges, eq(solves.challengeId, challenges.id))
		.where(
			and(
				eq(solves.eventId, event.id),
				eq(solves.participantId, participantId),
				eq(challenges.slot, slot - 1),
			),
		)
		.get();
	return previous?.solvedAt ?? null;
}

export interface FastSolveCheck {
	flagged: boolean;
	/** Milliseconds between unlock and the solve, when both are known. */
	elapsedMs?: number;
}

/**
 * Record a `fast_solve` flag if the solve is suspiciously fast. Idempotent per
 * (event, participant, challenge): a retried submission cannot stack rows.
 */
export async function flagFastSolve(
	db: DB,
	input: {
		event: EventRow;
		participantId: number;
		challengeId: number;
		slot: number;
		solvedAt: Date;
	},
): Promise<FastSolveCheck> {
	const unlock = await unlockedAt(db, input.event, input.participantId, input.slot, input.event.startedAt ?? null);
	if (!unlock) return { flagged: false };
	const elapsedMs = input.solvedAt.getTime() - unlock.getTime();
	if (elapsedMs >= FAST_SOLVE_MS || elapsedMs < 0) return { flagged: false, elapsedMs };

	await db
		.insert(submissionFlags)
		.values({
			eventId: input.event.id,
			participantId: input.participantId,
			challengeId: input.challengeId,
			kind: 'fast_solve',
			detail: `solved ${(elapsedMs / 1000).toFixed(1)} s after unlock`,
		})
		.onConflictDoNothing({
			target: [
				submissionFlags.eventId,
				submissionFlags.participantId,
				submissionFlags.challengeId,
				submissionFlags.kind,
			],
		});
	return { flagged: true, elapsedMs };
}

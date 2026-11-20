/**
 * Retention and erasure (m6.3).
 *
 * Roll numbers, access-code hashes, IP hashes, submissions and timings are
 * personal data. The policy is: keep them for 90 days after the event ends so a
 * dispute can be resolved, delete them after that, and delete them sooner on
 * request. Both paths are code, not a note in a document — `pnpm privacy:purge`
 * runs the sweep, and the erasure request has the same shape as the export.
 *
 * What is NOT deleted: the event row, the challenge rows, the audit log and the
 * static replay export. Those contain no participant identifiers; the public
 * standings are already public by design.
 */
import { and, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import {
	antiCheatEvents,
	events,
	hintUsage,
	participants,
	sessions,
	solves,
	submissionFlags,
	submissions,
} from '../db/schema';

/** Days after the event ends that participant data is kept. */
export const RETENTION_DAYS = 90;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface RetentionCandidate {
	id: number;
	slug: string;
	endedAt: Date;
	keepData: boolean;
	purgedAt: Date | null;
}

/** Which events the sweep would purge. Read-only, so `--dry-run` shows the list. */
export async function retentionCandidates(db: DB, now: Date = new Date()): Promise<RetentionCandidate[]> {
	const cutoff = new Date(now.getTime() - RETENTION_MS);
	const rows = await db
		.select({
			id: events.id,
			slug: events.slug,
			endedAt: events.endedAt,
			keepData: events.keepData,
			purgedAt: events.purgedAt,
		})
		.from(events)
		.where(and(isNotNull(events.endedAt), isNull(events.purgedAt), lte(events.endedAt, cutoff)));
	return rows
		.filter((row): row is RetentionCandidate => row.endedAt !== null && !row.keepData)
		.sort((a, b) => a.endedAt.getTime() - b.endedAt.getTime());
}

export interface PurgeResult {
	slug: string;
	participants: number;
	submissions: number;
	solves: number;
}

/**
 * Delete one event's participant data. Cascades remove sessions, submissions,
 * solves, hints, flags and anti-cheat events (the schema declares `onDelete:
 * cascade` on every participant reference). The event row survives, stamped with
 * `purged_at`, so the sweep is idempotent and the deletion is itself a fact.
 */
export async function purgeEventParticipants(db: DB, eventId: number): Promise<PurgeResult> {
	const counted = await db
		.select({
			participants: sql<number>`(SELECT COUNT(*) FROM participants WHERE event_id = ${eventId})`,
			submissions: sql<number>`(SELECT COUNT(*) FROM submissions WHERE event_id = ${eventId})`,
			solves: sql<number>`(SELECT COUNT(*) FROM solves WHERE event_id = ${eventId})`,
		})
		.from(events)
		.where(eq(events.id, eventId))
		.get();

	// Explicit deletes rather than trusting the cascade alone: a restored or
	// hand-created database may have been made without foreign keys enforced.
	await db.delete(submissionFlags).where(eq(submissionFlags.eventId, eventId));
	await db.delete(antiCheatEvents).where(eq(antiCheatEvents.eventId, eventId));
	await db.delete(hintUsage).where(eq(hintUsage.eventId, eventId));
	await db.delete(solves).where(eq(solves.eventId, eventId));
	await db.delete(submissions).where(eq(submissions.eventId, eventId));
	await db.delete(sessions).where(eq(sessions.eventId, eventId));
	await db.delete(participants).where(eq(participants.eventId, eventId));
	await db.update(events).set({ purgedAt: new Date() }).where(eq(events.id, eventId));

	return {
		slug: (await db.select({ slug: events.slug }).from(events).where(eq(events.id, eventId)).get())?.slug ?? '',
		participants: Number(counted?.participants ?? 0),
		submissions: Number(counted?.submissions ?? 0),
		solves: Number(counted?.solves ?? 0),
	};
}

/** The sweep: purge every expired, non-opted-in event. Returns what it did. */
export async function purgeExpiredEvents(db: DB, now: Date = new Date()): Promise<PurgeResult[]> {
	const done: PurgeResult[] = [];
	for (const candidate of await retentionCandidates(db, now)) {
		done.push(await purgeEventParticipants(db, candidate.id));
	}
	return done;
}

export interface ParticipantExport {
	event: { slug: string };
	participant: { rollNumber: number; status: string; score: number; createdAt: Date };
	sessions: { createdAt: Date; revokedAt: Date | null }[];
	submissions: { slot: number; answer: string; correct: boolean; createdAt: Date }[];
	solves: { slot: number; solvedAt: Date; finalScore: number }[];
	hints: { slot: number; hintNumber: number; usedAt: Date }[];
	flags: { slot: number; kind: string; detail: string | null }[];
}

/**
 * Everything held about one participant, in a shape a human can read. This is
 * both the data-access answer and the "what would be deleted" preview.
 */
export async function exportParticipant(
	db: DB,
	params: { eventId: number; rollNumber: number },
): Promise<ParticipantExport | null> {
	const participant = await db
		.select()
		.from(participants)
		.where(and(eq(participants.eventId, params.eventId), eq(participants.rollNumber, params.rollNumber)))
		.get();
	if (!participant) return null;

	const event = await db.select({ slug: events.slug }).from(events).where(eq(events.id, params.eventId)).get();
	const [ownSessions, ownSubmissions, ownSolves, ownHints, ownFlags] = await Promise.all([
		db.select({ createdAt: sessions.createdAt, revokedAt: sessions.revokedAt }).from(sessions).where(eq(sessions.participantId, participant.id)),
		db
			.select({
				slot: sql<number>`(SELECT slot FROM challenges WHERE id = ${submissions.challengeId})`,
				answer: submissions.submittedAnswer,
				correct: submissions.isCorrect,
				createdAt: submissions.createdAt,
			})
			.from(submissions)
			.where(eq(submissions.participantId, participant.id)),
		db
			.select({
				slot: sql<number>`(SELECT slot FROM challenges WHERE id = ${solves.challengeId})`,
				solvedAt: solves.solvedAt,
				finalScore: solves.finalScore,
			})
			.from(solves)
			.where(eq(solves.participantId, participant.id)),
		db
			.select({
				slot: sql<number>`(SELECT slot FROM challenges WHERE id = ${hintUsage.challengeId})`,
				hintNumber: hintUsage.hintNumber,
				usedAt: hintUsage.usedAt,
			})
			.from(hintUsage)
			.where(eq(hintUsage.participantId, participant.id)),
		db
			.select({
				slot: sql<number>`(SELECT slot FROM challenges WHERE id = ${submissionFlags.challengeId})`,
				kind: submissionFlags.kind,
				detail: submissionFlags.detail,
			})
			.from(submissionFlags)
			.where(eq(submissionFlags.participantId, participant.id)),
	]);

	return {
		event: { slug: event?.slug ?? '' },
		participant: {
			rollNumber: participant.rollNumber,
			status: participant.status,
			score: participant.score,
			createdAt: participant.createdAt,
		},
		sessions: ownSessions,
		submissions: ownSubmissions.map((s) => ({ ...s, correct: Boolean(s.correct) })),
		solves: ownSolves,
		hints: ownHints,
		flags: ownFlags,
	};
}

/**
 * Erasure request: delete one participant's rows. Their submissions and solves go
 * too — keeping "anonymous" solves keyed to a participant row would not be
 * erasure. Returns `false` when there was nothing to delete.
 */
export async function eraseParticipant(db: DB, params: { eventId: number; rollNumber: number }): Promise<boolean> {
	const participant = await db
		.select({ id: participants.id })
		.from(participants)
		.where(and(eq(participants.eventId, params.eventId), eq(participants.rollNumber, params.rollNumber)))
		.get();
	if (!participant) return false;

	await db.delete(submissionFlags).where(eq(submissionFlags.participantId, participant.id));
	await db.delete(antiCheatEvents).where(eq(antiCheatEvents.submitterParticipantId, participant.id));
	await db.delete(hintUsage).where(eq(hintUsage.participantId, participant.id));
	await db.delete(solves).where(eq(solves.participantId, participant.id));
	await db.delete(submissions).where(eq(submissions.participantId, participant.id));
	await db.delete(sessions).where(eq(sessions.participantId, participant.id));
	await db.delete(participants).where(eq(participants.id, participant.id));
	return true;
}

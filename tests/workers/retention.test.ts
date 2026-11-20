/**
 * Retention and erasure (m6.3).
 *
 * The property under test is not "the code runs" — it is that a deletion is
 * complete (no orphan rows keyed to a person), idempotent (running the sweep twice
 * is safe), and preventable by opt-in. A half-erasure is worse than none, because
 * the organiser believes the data is gone.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import {
	antiCheatEvents,
	challenges,
	events,
	hintUsage,
	participants,
	sessions,
	solves,
	submissionFlags,
	submissions,
} from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import {
	RETENTION_DAYS,
	eraseParticipant,
	exportParticipant,
	purgeExpiredEvents,
	retentionCandidates,
} from '../../src/lib/privacy/retention';

const DAY = 24 * 60 * 60 * 1000;

/** One database, several small events: retention is about rows, not the roster size. */
async function dbWithEvents() {
	const db = await freshDb();
	const make = async (slug: string, endedDaysAgo: number | null, keepData = false) => {
		const { eventId } = await seedEvent(db, { ...DEV_EVENT, slug, rollStart: 25_115_000, rollEnd: 25_115_003 });
		await syncChallengeRows(db, eventId);
		await db
			.update(events)
			.set({
				state: 'ARCHIVED',
				startedAt: new Date(Date.now() - 10 * DAY),
				endedAt: endedDaysAgo === null ? null : new Date(Date.now() - endedDaysAgo * DAY),
				keepData,
			})
			.where(eq(events.id, eventId));
		return eventId;
	};
	const fresh = await make('fresh-event', null);
	const inside = await make('inside-window', RETENTION_DAYS - 1);
	const expired = await make('expired-event', RETENTION_DAYS + 1);
	const kept = await make('kept-event', RETENTION_DAYS + 30, true);
	return { db, fresh, inside, expired, kept };
}

async function withParticipantData(db: Awaited<ReturnType<typeof freshDb>>, eventId: number) {
	const participant = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, eventId))
		.orderBy(participants.rollNumber)
		.get();
	const slot = await db
		.select({ id: challenges.id })
		.from(challenges)
		.where(eq(challenges.eventId, eventId))
		.orderBy(challenges.slot)
		.get();

	if (!participant || !slot) throw new Error('seed: participant or slot missing');

	await db.insert(sessions).values({
		eventId,
		participantId: participant.id,
		tokenHash: 'a'.repeat(64),
		expiresAt: new Date(Date.now() + DAY),
	});
	await db.insert(submissions).values({
		eventId,
		participantId: participant.id,
		challengeId: slot.id,
		submittedAnswer: 'guess',
		isCorrect: false,
	});
	await db.insert(solves).values({
		eventId,
		participantId: participant.id,
		challengeId: slot.id,
		solvedAt: new Date(),
		timeFactor: 900,
		hintFactor: 1000,
		finalScore: 90_000,
	});
	await db.insert(hintUsage).values({ eventId, participantId: participant.id, challengeId: slot.id, hintNumber: 1 });
	await db.insert(submissionFlags).values({
		eventId,
		participantId: participant.id,
		challengeId: slot.id,
		kind: 'fast_solve',
		detail: 'solved in 1 s',
	});
	await db.insert(antiCheatEvents).values({
		eventId,
		submitterParticipantId: participant.id,
		matchedParticipantId: participant.id,
		challengeId: slot.id,
		submittedAnswer: 'foreign',
	});
	return { participant, challengeId: slot.id };
}

describe('retention', () => {
	it('selects only events past the window, and never an opted-in one', async () => {
		const { db, fresh, inside, expired, kept } = await dbWithEvents();
		const ids = (await retentionCandidates(db, new Date())).map((c) => c.id);
		expect(ids).toEqual([expired]);
		expect(ids).not.toContain(inside);
		expect(ids).not.toContain(kept);
		expect(ids).not.toContain(fresh);
	});

	it('purges every participant-keyed table and marks the event once', async () => {
		const { db, expired } = await dbWithEvents();
		const { participant, challengeId } = await withParticipantData(db, expired);

		const [result] = await purgeExpiredEvents(db, new Date());
		expect(result).toMatchObject({ slug: 'expired-event', participants: 4, submissions: 1, solves: 1 });

		expect(await db.select().from(participants).where(eq(participants.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(sessions).where(eq(sessions.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(submissions).where(eq(submissions.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(solves).where(eq(solves.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(hintUsage).where(eq(hintUsage.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(submissionFlags).where(eq(submissionFlags.eventId, expired))).toHaveLength(0);
		expect(await db.select().from(antiCheatEvents).where(eq(antiCheatEvents.eventId, expired))).toHaveLength(0);
		// The event and its challenges survive: no personal data, and the archive
		// still needs to know the event existed.
		const row = await db.select().from(events).where(eq(events.id, expired)).get();
		expect(row?.purgedAt).toBeInstanceOf(Date);
		expect(await db.select().from(challenges).where(eq(challenges.eventId, expired))).toHaveLength(30);
		void participant;
		void challengeId;

		// Idempotent: a second sweep finds nothing.
		expect(await purgeExpiredEvents(db, new Date())).toHaveLength(0);
	});

	it('exports what is held and erases one participant without touching the rest', async () => {
		const { db, inside } = await dbWithEvents();
		const { participant } = await withParticipantData(db, inside);

		const data = await exportParticipant(db, { eventId: inside, rollNumber: participant.rollNumber });
		expect(data).not.toBeNull();
		if (!data) throw new Error('export returned null');
		expect(data.participant.rollNumber).toBe(participant.rollNumber);
		expect(data.submissions).toHaveLength(1);
		expect(data.submissions[0]).toMatchObject({ slot: 1, answer: 'guess', correct: false });
		expect(data.hints).toHaveLength(1);
		expect(data.flags).toHaveLength(1);
		expect(data.solves).toHaveLength(1);
		expect(data.sessions).toHaveLength(1);

		expect(await eraseParticipant(db, { eventId: inside, rollNumber: participant.rollNumber })).toBe(true);
		expect(await exportParticipant(db, { eventId: inside, rollNumber: participant.rollNumber })).toBeNull();

		const left = await db
			.select()
			.from(participants)
			.where(and(eq(participants.eventId, inside), eq(participants.id, participant.id)));
		expect(left).toHaveLength(0);
		// The three other participants keep their rows.
		expect(await db.select().from(participants).where(eq(participants.eventId, inside))).toHaveLength(3);
		expect(await db.select().from(solves).where(eq(solves.eventId, inside))).toHaveLength(0);

		// Erasing someone who is not there is a no-op, not an error.
		expect(await eraseParticipant(db, { eventId: inside, rollNumber: 999_999 })).toBe(false);
	});
});

/**
 * Post-event wrap (m4.5): FROZEN → REVIEW → RESULTS_PUBLISHED, with a manual
 * standing adjustment in the middle and the audit row it must leave behind.
 *
 * The danger in this path is silence: a score changed by hand with no record, or
 * a correction made after publication that the public table already contradicted.
 * Both are asserted here.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { adminActions, events, participants } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { adjustStanding, StandingError, MAX_STANDING, ADJUSTABLE_STATES } from '../../src/lib/admin';
import { beginEventReview, publishEventResults } from '../../src/lib/event/state';
import { getPublicLeaderboard } from '../../src/lib/leaderboard';
import type { EventRow } from '../../src/lib/auth/types';

async function frozenEvent() {
	const db = await freshDb();
	const { eventId } = await seedEvent(db, DEV_EVENT);
	await db.update(events).set({ state: 'FROZEN', startedAt: new Date(Date.now() - 3_600_000) }).where(eq(events.id, eventId));
	const event = (await db.select().from(events).where(eq(events.id, eventId)).get()) as EventRow;
	const participant = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, eventId))
		.orderBy(participants.rollNumber)
		.get();
	if (!participant) throw new Error('participant row missing');
	return { db, event, participant };
}

describe('manual standing adjustment', () => {
	it('replaces the score and records the previous value in the audit log', async () => {
		const { db, event, participant } = await frozenEvent();
		await db.update(participants).set({ score: 42_000 }).where(eq(participants.id, participant.id));

		const result = await adjustStanding(db, {
			event,
			participantId: participant.id,
			score: 99_500,
			reason: 'collusion confirmed on Q15',
		});
		expect(result).toEqual({ previousScore: 42_000, score: 99_500 });

		const rows = await db.select().from(adminActions).where(eq(adminActions.eventId, event.id));
		const adjust = rows.find((r) => r.actionType === 'admin_standing_adjust');
		if (!adjust) throw new Error('standing adjustment not audited');
		const payload = JSON.parse(adjust.payload ?? '{}');
		expect(payload).toMatchObject({ participantId: participant.id, previousScore: 42_000, score: 99_500 });
		expect(payload.reason).toContain('collusion');
	});

	it('refuses a score outside the ladder and a participant from another event', async () => {
		const { db, event, participant } = await frozenEvent();
		expect(ADJUSTABLE_STATES).toContain(event.state as never);

		await expect(
			adjustStanding(db, { event, participantId: participant.id, score: -1, reason: 'bad' }),
		).rejects.toMatchObject({ code: 'invalid_score' });
		await expect(
			adjustStanding(db, { event, participantId: participant.id, score: MAX_STANDING + 1, reason: 'bad' }),
		).rejects.toMatchObject({ code: 'invalid_score' });
		await expect(
			adjustStanding(db, { event, participantId: 999_999, score: 1, reason: 'nobody' }),
		).rejects.toMatchObject({ code: 'participant_not_found' });
		expect(await db.select().from(adminActions)).toHaveLength(0);
	});

	it('allows the correction in REVIEW but not after publication', async () => {
		const { db, event, participant } = await frozenEvent();
		await beginEventReview(db, event.id, 'admin');
		const review = (await db.select().from(events).where(eq(events.id, event.id)).get()) as EventRow;
		expect(review.state).toBe('REVIEW');
		await adjustStanding(db, { event: review, participantId: participant.id, score: 7_500, reason: 'ambiguous slot' });

		// Publish, then the same correction must be refused and leave no trace.
		await publishEventResults(db, event.id, 'admin');
		const published = (await db.select().from(events).where(eq(events.id, event.id)).get()) as EventRow;
		expect(published.state).toBe('RESULTS_PUBLISHED');
		await expect(
			adjustStanding(db, { event: published, participantId: participant.id, score: 1, reason: 'too late' }),
		).rejects.toBeInstanceOf(StandingError);

		const after = await db.select().from(adminActions).where(eq(adminActions.eventId, event.id));
		expect(after.filter((r) => r.actionType === 'admin_standing_adjust')).toHaveLength(1);

		// The published standings reflect the adjusted score, not the pre-review one.
		const board = await getPublicLeaderboard(db, published);
		expect(board.find((s) => s.rollNumber === participant.rollNumber)?.score).toBe(7_500);
	});
});

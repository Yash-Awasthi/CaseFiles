/**
 * Multi-event hosting: one deployment, several events, a secret each.
 *
 * The properties that make it safe are the ones tested here — an event-scoped
 * secret version resolves to its own binding (and nowhere else), two events in the
 * same database do not share participants, solves, scores or standings, and a
 * session for one event cannot be used to act on the other.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { challenges, events, participants, solves } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import {
	SECRET_VERSION_BINDINGS,
	SecretResolutionError,
	bindingForSecretVersion,
	resolveEventSecret,
} from '../../src/lib/crypto/secrets';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getPublicLeaderboard } from '../../src/lib/leaderboard';
import { processSubmission } from '../../src/lib/submission/submit';
import type { EventRow } from '../../src/lib/auth/types';

const ROSTER = [25_115_000, 25_115_001, 25_115_002];

describe('per-event secret binding', () => {
	it('keeps the shared version working and derives a binding per event', () => {
		expect(SECRET_VERSION_BINDINGS.v1).toBe('EVENT_SECRET');
		expect(bindingForSecretVersion('v1')).toBe('EVENT_SECRET');
		expect(bindingForSecretVersion('event:case-files-2026')).toBe('EVENT_SECRET_CASE_FILES_2026');
		expect(bindingForSecretVersion('event:case-files-2026-b')).toBe('EVENT_SECRET_CASE_FILES_2026_B');
	});

	it('refuses a version that is not a safe slug or a known version', () => {
		for (const bad of ['v2', 'event:', 'event:Case', 'event:a/b', 'event:x; DROP']) {
			expect(() => bindingForSecretVersion(bad), bad).toThrow(SecretResolutionError);
		}
	});

	it('resolves the event-scoped binding and refuses a missing one by name', () => {
		const env = { EVENT_SECRET_A: 'secret-for-a-000000000000000000', EVENT_SECRET_B: 'secret-for-b-111111111111111111' };
		expect(new TextDecoder().decode(resolveEventSecret(env, 'event:a'))).toBe(env.EVENT_SECRET_A);
		expect(new TextDecoder().decode(resolveEventSecret(env, 'event:b'))).toBe(env.EVENT_SECRET_B);
		expect(() => resolveEventSecret(env, 'event:c')).toThrow(/EVENT_SECRET_C/);
	});
});

async function twoEvents() {
	const db = await freshDb();
	const a = await seedEvent(db, DEV_EVENT);
	await syncChallengeRows(db, a.eventId);

	// A second event in the same database, with its own slug and its own secret.
	await db.insert(events).values({
		slug: 'case-files-second',
		name: 'Case Files — second',
		state: 'LIVE',
		startedAt: new Date(Date.now() - 600_000),
		durationSeconds: 14_400,
		secretVersion: 'event:case-files-second',
	});
	const second = await db.select().from(events).where(eq(events.slug, 'case-files-second')).get();
	if (!second) throw new Error('second event missing');
	await syncChallengeRows(db, second.id);

	await db.insert(participants).values({
		eventId: second.id,
		rollNumber: ROSTER[0],
		accessCodeHash: 'a'.repeat(64),
		status: 'active',
		currentChallenge: 1,
		score: 0,
	});

	const firstEvent = await db.select().from(events).where(eq(events.id, a.eventId)).get();
	if (!firstEvent) throw new Error('first event missing');
	return { db, first: firstEvent as EventRow, second: second as EventRow, eventAId: a.eventId, eventBId: second.id };
}

describe('two events in one database', () => {
	it('gives the same roll different answers under different secrets', async () => {
		const env = {
			EVENT_SECRET: 'shared-secret-000000000000000000000',
			EVENT_SECRET_CASE_FILES_SECOND: 'second-event-secret-abcdefghijklmnop',
		};
		const a = await generateChallengeForParticipant(
			{ env, event: { slug: DEV_EVENT.slug, secretVersion: 'v1' }, rollNumber: ROSTER[0], roster: ROSTER },
			10,
		);
		const b = await generateChallengeForParticipant(
			{
				env,
				event: { slug: 'case-files-second', secretVersion: 'event:case-files-second' },
				rollNumber: ROSTER[0],
				roster: ROSTER,
			},
			10,
		);
		expect((a.instance.privateData as { answer: string }).answer).not.toBe(
			(b.instance.privateData as { answer: string }).answer,
		);
	});

	it('keeps participants, solves and standings per event', async () => {
		const { db, first, second, eventAId, eventBId } = await twoEvents();

		const aParticipants = await db
			.select({ id: participants.id })
			.from(participants)
			.where(eq(participants.eventId, eventAId));
		const bParticipants = await db
			.select({ id: participants.id })
			.from(participants)
			.where(eq(participants.eventId, eventBId));
		expect(aParticipants.length).toBeGreaterThan(bParticipants.length);
		expect(bParticipants).toHaveLength(1);

		// Same slot number, different rows: a solve in one event is invisible to the other.
		const aChallenge = await db
			.select({ id: challenges.id })
			.from(challenges)
			.where(and(eq(challenges.eventId, eventAId), eq(challenges.slot, 1)))
			.get();
		const bChallenge = await db
			.select({ id: challenges.id })
			.from(challenges)
			.where(and(eq(challenges.eventId, eventBId), eq(challenges.slot, 1)))
			.get();
		if (!aChallenge || !bChallenge) throw new Error('challenge rows missing');
		expect(aChallenge.id).not.toBe(bChallenge.id);

		await db.insert(solves).values({
			eventId: eventAId,
			participantId: aParticipants[0].id,
			challengeId: aChallenge.id,
			solvedAt: new Date(),
			timeFactor: 900,
			hintFactor: 1000,
			finalScore: 90_000,
		});
		await db.update(participants).set({ score: 90_000 }).where(eq(participants.id, aParticipants[0].id));

		await db.update(events).set({ state: 'RESULTS_PUBLISHED' }).where(eq(events.id, eventBId));
		const publishedB = await db.select().from(events).where(eq(events.id, eventBId)).get();
		if (!publishedB) throw new Error('second event missing');

		const standingsB = await getPublicLeaderboard(db, publishedB as EventRow);
		expect(standingsB).toHaveLength(1);
		expect(standingsB[0].rollNumber).toBe(ROSTER[0]);

		await db.update(events).set({ state: 'RESULTS_PUBLISHED' }).where(eq(events.id, eventAId));
		const publishedA = await db.select().from(events).where(eq(events.id, eventAId)).get();
		if (!publishedA) throw new Error('first event missing');
		const standingsA = await getPublicLeaderboard(db, publishedA as EventRow);
		expect(standingsA.length).toBe(aParticipants.length);
		// The other event's participant never leaks into this leaderboard.
		expect(standingsA.some((row) => row.rollNumber === ROSTER[0])).toBe(true);
		expect(standingsA.every((row) => row.solveCount <= 1)).toBe(true);
		void second;
		void first;
	});

	it('writes only to the event the session belongs to', async () => {
		const { db, second, eventBId } = await twoEvents();
		const env = { EVENT_SECRET_CASE_FILES_SECOND: 'second-event-secret-abcdefghijklmnop' };
		const participantB = await db
			.select()
			.from(participants)
			.where(eq(participants.eventId, eventBId))
			.get();
		if (!participantB) throw new Error('participant missing');

		const roster = await db
			.select({ rollNumber: participants.rollNumber })
			.from(participants)
			.where(eq(participants.eventId, eventBId));
		const answer = (
			await generateChallengeForParticipant(
				{
					env,
					event: { slug: second.slug, secretVersion: second.secretVersion },
					rollNumber: participantB.rollNumber,
					roster: roster.map((r) => r.rollNumber),
				},
				1,
			)
		).instance;
		const expected = (answer.privateData as { answer: string }).answer;

		const outcome = await processSubmission(db, {
			env,
			event: second,
			participant: participantB,
			slot: 1,
			rawAnswer: expected,
			now: new Date(),
		});
		expect(outcome.outcome).toBe('correct');

		const written = await db
			.select({ eventId: solves.eventId })
			.from(solves)
			.where(eq(solves.participantId, participantB.id));
		expect(written).toHaveLength(1);
		expect(written[0].eventId).toBe(eventBId);
	});
});

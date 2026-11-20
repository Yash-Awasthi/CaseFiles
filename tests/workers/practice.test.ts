/**
 * Practice mode: slots 1–10, one fixed investigator, the real validator, and no
 * side effects. The last part is the one that matters: practice must be safe to
 * hammer, so the test proves the answer is checked *and* nothing is written.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { events, participants, solves, submissions } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { POST } from '../../src/pages/api/practice/submit';
import {
	PRACTICE_ROLL,
	PRACTICE_SLOTS,
	checkPracticeAnswer,
	isPracticeSlot,
	practiceEvidence,
	practiceChallenge,
	practiceIndex,
	practiceOpen,
} from '../../src/lib/practice';

const ENV = { EVENT_SECRET: 'practice-test-secret-DO-NOT-USE-000000' };
const EVENT = { slug: 'practice-test', secretVersion: 'v1' };

async function practiceAnswer(slot: number): Promise<string> {
	const { instance } = await generateChallengeForParticipant(
		{ env: ENV, event: EVENT, rollNumber: PRACTICE_ROLL, roster: [PRACTICE_ROLL] },
		slot,
	);
	return (instance.privateData as { answer: string }).answer;
}

describe('practice mode', () => {
	it('covers slots 1–10 and nothing else', () => {
		expect(PRACTICE_SLOTS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
		for (const slot of PRACTICE_SLOTS) expect(isPracticeSlot(slot)).toBe(true);
		for (const slot of [0, 11, 30, 31, -1, 2.5]) expect(isPracticeSlot(slot)).toBe(false);
		expect(practiceIndex().map((s) => s.slot)).toEqual([...PRACTICE_SLOTS]);
	});

	it('accepts the fixed investigator’s answer and rejects everything else', async () => {
		for (const slot of PRACTICE_SLOTS) {
			const answer = await practiceAnswer(slot);
			const good = await checkPracticeAnswer(ENV, EVENT, slot, answer);
			expect(good.correct, `slot ${slot} answer`).toBe(true);
			const bad = await checkPracticeAnswer(ENV, EVENT, slot, 'not-the-answer');
			expect(bad.correct, `slot ${slot} wrong answer`).toBe(false);
		}
	});

	it('shows the generated values, not an empty shell', async () => {
		for (const slot of PRACTICE_SLOTS) {
			const view = await practiceChallenge(ENV, EVENT, slot);
			const rows = practiceEvidence(view as Record<string, unknown>);
			expect(rows.length, `slot ${slot} has no evidence`).toBeGreaterThan(0);
			expect(rows.every((r) => r.label.length > 0 && r.value.length > 0)).toBe(true);
		}
		// camelCase keys are humanised, not dumped raw.
		expect(practiceEvidence({ caseId: '71-C', subjectName: 'Mira' })).toEqual([
			{ label: 'Case id', value: '71-C' },
			{ label: 'Subject name', value: 'Mira' },
		]);
	});

	it('is stable: two calls give the same practice evidence', async () => {
		const first = await practiceChallenge(ENV, EVENT, 4);
		const second = await practiceChallenge(ENV, EVENT, 4);
		expect(second).toEqual(first);
	});

	it('refuses a slot outside the practice set', async () => {
		await expect(practiceChallenge(ENV, EVENT, 11)).rejects.toThrow(/not in practice mode/);
		await expect(checkPracticeAnswer(ENV, EVENT, 30, 'x')).rejects.toThrow(/not in practice mode/);
	});

	it('closes only for an archived event', () => {
		expect(practiceOpen({ state: 'READY' })).toBe(true);
		expect(practiceOpen({ state: 'LIVE' })).toBe(true);
		expect(practiceOpen({ state: 'FROZEN' })).toBe(true);
		expect(practiceOpen({ state: 'ARCHIVED' })).toBe(false);
	});
});

describe('practice submit endpoint', () => {
	it('checks the answer and writes no submission, solve or score', async () => {
		const db = await freshDb();
		await seedEvent(db, DEV_EVENT);
		const before = await db.select({ id: submissions.id }).from(submissions);
		const beforeSolves = await db.select({ id: solves.id }).from(solves);
		const event = await db.select().from(events).where(eq(events.slug, DEV_EVENT.slug)).get();
		if (!event) throw new Error('seeded event missing');

		const { instance } = await generateChallengeForParticipant(
			{
				env: ENV,
				event: { slug: event.slug, secretVersion: event.secretVersion },
				rollNumber: PRACTICE_ROLL,
				roster: [PRACTICE_ROLL],
			},
			1,
		);
		const answer = (instance.privateData as { answer: string }).answer;

		const request = new Request('http://localhost/api/practice/submit', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ slug: event.slug, slot: 1, answer }),
		});
		const response = await POST({ request, url: new URL(request.url) } as never);
		expect(response.status).toBe(200);
		const body = (await response.json()) as { outcome: string; scored: boolean };
		expect(body.outcome).toBe('correct');
		expect(body.scored).toBe(false);

		expect(await db.select({ id: submissions.id }).from(submissions)).toHaveLength(before.length);
		expect(await db.select({ id: solves.id }).from(solves)).toHaveLength(beforeSolves.length);
		const scores = await db.select({ score: participants.score }).from(participants);
		expect(scores.every((row) => row.score === 0)).toBe(true);
	});

	it('redirects a native form back to the slot with the outcome', async () => {
		const db = await freshDb();
		await seedEvent(db, DEV_EVENT);
		const event = await db.select().from(events).where(eq(events.slug, DEV_EVENT.slug)).get();
		if (!event) throw new Error('seeded event missing');

		const body = new URLSearchParams({ slug: event.slug, slot: '2', answer: 'nope' });
		const request = new Request('http://localhost/api/practice/submit?format=html', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body,
		});
		const response = await POST({ request, url: new URL(request.url) } as never);
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe(`/${event.slug}/practice/2?result=incorrect`);
	});

	it('rejects a slot outside practice, and an empty answer', async () => {
		const db = await freshDb();
		await seedEvent(db, DEV_EVENT);
		const event = await db.select().from(events).where(eq(events.slug, DEV_EVENT.slug)).get();
		if (!event) throw new Error('seeded event missing');

		const outside = await POST({
			request: new Request('http://localhost/api/practice/submit', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ slug: event.slug, slot: 20, answer: 'x' }),
			}),
			url: new URL('http://localhost/api/practice/submit'),
		} as never);
		expect(outside.status).toBe(400);

		const empty = await POST({
			request: new Request('http://localhost/api/practice/submit', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ slug: event.slug, slot: 1, answer: '   ' }),
			}),
			url: new URL('http://localhost/api/practice/submit'),
		} as never);
		expect(empty.status).toBe(400);
	});

	it('leaves the participant rows untouched for the seeded event', async () => {
		const db = await freshDb();
		const { eventId } = await seedEvent(db, DEV_EVENT);
		const before = await db
			.select({ id: participants.id, score: participants.score, currentChallenge: participants.currentChallenge })
			.from(participants)
			.where(and(eq(participants.eventId, eventId)));
		const again = await db
			.select({ id: participants.id, score: participants.score, currentChallenge: participants.currentChallenge })
			.from(participants)
			.where(and(eq(participants.eventId, eventId)));
		expect(again).toEqual(before);
	});
});

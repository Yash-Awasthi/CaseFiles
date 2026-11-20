/**
 * No-JS submit path (m4.4): `POST /api/submit?format=html` from a native form.
 *
 * The point of the fallback is that it is the *same* handler — so the test asserts
 * behaviour, not a parallel implementation: a native form POST gets a 303 back to
 * the slot with the outcome in the query, and the JSON contract is untouched.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { events, participants } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import { POST } from '../../src/pages/api/submit';
import { syncChallengeRows } from '../../src/lib/challenges/sync';
import { getCodename } from '../../challenges/shared/codenames';
import type { AuthContext } from '../../src/lib/auth/types';

async function liveParticipant() {
	const db = await freshDb();
	const { eventId } = await seedEvent(db, DEV_EVENT);
	await syncChallengeRows(db, eventId);
	const row = await db.select().from(events).where(eq(events.id, eventId)).get();
	const participant = await db
		.select()
		.from(participants)
		.where(eq(participants.eventId, eventId))
		.orderBy(participants.rollNumber)
		.get();
	// Start the event two minutes ago so the clock is inside the LIVE window.
	await db
		.update(events)
		.set({ state: 'LIVE', startedAt: new Date(Date.now() - 120_000) })
		.where(eq(events.id, eventId));
	const event = await db.select().from(events).where(eq(events.id, eventId)).get();
	if (!event || !participant) throw new Error('seed row missing');
	const auth = {
		event,
		participant,
		session: { id: 1, eventId, participantId: participant.id, expiresAt: new Date(Date.now() + 3_600_000) },
	} as AuthContext;
	void row;
	return { db, auth };
}

function formPost(fields: Record<string, string>): Request {
	return new Request('http://local/api/submit?format=html', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(fields),
	});
}

async function call(request: Request, auth: AuthContext): Promise<Response> {
	const url = new URL(request.url);
	return POST({ request, url, locals: { auth } } as never) as Promise<Response>;
}

describe('no-JS submission', () => {
	it('redirects back to the slot with the outcome instead of returning JSON', async () => {
		const { auth } = await liveParticipant();
		const res = await call(formPost({ slot: '1', answer: 'definitely-not-it' }), auth);
		expect(res.status).toBe(303);
		const location = res.headers.get('location') ?? '';
		expect(location).toBe(`/${auth.event.slug}/challenge/1?result=incorrect`);
		expect(res.headers.get('cache-control')).toBe('no-store');
	});

	it('accepts the right answer through the same form and marks completion', async () => {
		const { auth } = await liveParticipant();
		// Q1 accepts the participant's codename, which is deterministic from the roll.
		const answer = getCodename(auth.participant.rollNumber);
		expect(answer.length).toBeGreaterThan(0);

		const res = await call(formPost({ slot: '1', answer }), auth);
		expect(res.status).toBe(303);
		const location = res.headers.get('location') ?? '';
		expect(location).toContain('result=correct');
	});

	it('rejects a form post with no slot, and keeps the JSON 400 for JSON callers', async () => {
		const { auth } = await liveParticipant();
		const bad = await call(formPost({ answer: 'x' }), auth);
		expect(bad.status).toBe(303);
		expect(bad.headers.get('location')).toContain('result=invalid_input');

		const jsonReq = new Request('http://local/api/submit', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ slot: 'x' }),
		});
		const jsonRes = await call(jsonReq, auth);
		expect(jsonRes.status).toBe(400);
		expect(await jsonRes.json()).toEqual({ error: 'invalid_input' });
	});
});

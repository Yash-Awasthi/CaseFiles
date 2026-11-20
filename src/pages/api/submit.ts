import type { APIRoute } from 'astro';
import { createDb } from '../../lib/db/client';
import { getEnv } from '../../lib/runtime';
import { ensureCurrentEventState } from '../../lib/event/state';
import { canSubmit } from '../../lib/event/access';
import { submitSchema } from '../../lib/validation/submission';
import { processSubmission } from '../../lib/submission';
import { allowAttempt, recordFailure } from '../../lib/auth/rate-limit';
import { RATE_LIMIT_PERIOD_SECONDS } from '../../lib/auth/constants';
import { syncLive } from '../../lib/live';
import { logEvent } from '../../lib/observability/log';

export const prerender = false;

function json(body: unknown, status: number, headers?: Record<string, string>): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers },
	});
}

/**
 * POST /api/submit — the deferred submission endpoint. Thin shell: auth →
 * authoritative LIVE state → Zod → processSubmission (Phase 5 validate + Phase 6
 * score + progression). Responses expose ONLY safe fields — never the correct
 * answer, private challenge data, seeds, or ownership maps.
 */
export const POST: APIRoute = async ({ request, locals, url }) => {
	const startedAt = Date.now();
	const auth = locals.auth;
	if (!auth) return json({ error: 'unauthenticated' }, 401);

	/**
	 * No-JS fallback (m4.4): the challenge forms are native `POST`s to
	 * `/api/submit?format=html`. The same handler runs — same validation, same
	 * scoring, same rate limit — and the player is redirected back to the slot with
	 * the outcome in the query string. Without this, a browser with JavaScript off
	 * cannot submit at all.
	 */
	const wantsHtml = url.searchParams.get('format') === 'html';
	const reply = (body: Record<string, unknown>, status: number, headers?: Record<string, string>): Response => {
		if (!wantsHtml) return json(body, status, headers);
		const result =
			typeof body.error === 'string'
				? body.error
				: body.correct === true
					? body.alreadySolved
						? 'already_solved'
						: 'correct'
					: 'incorrect';
		const slot = typeof formSlot === 'number' && Number.isInteger(formSlot) ? formSlot : 1;
		const location = `/${auth.event.slug}/challenge/${slot}?result=${encodeURIComponent(result)}${body.completed === true ? '&completed=1' : ''}`;
		return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store', ...headers } });
	};

	/** One log line per attempt, carrying the latency S2 is measured on. */
	const log = (result: 'ok' | 'error', status: number, detail?: Record<string, string | number | boolean>) =>
		logEvent({
			event_slug: auth.event.slug,
			actor: 'player',
			action: 'submit',
			result,
			status,
			detail: { durationMs: Date.now() - startedAt, ...detail },
		});

	const db = createDb(getEnv().DB);
	const now = new Date();
	const event = await ensureCurrentEventState(db, auth.event, now);

	// Submissions accepted only while LIVE (authoritative server timing).
	if (!canSubmit(event, now)) return reply({ error: 'event_not_live' }, 403);

	let payload: unknown;
	let formSlot: number | undefined;
	if (wantsHtml) {
		const form = await request.formData().catch(() => null);
		const rawSlot = form?.get('slot');
		formSlot = rawSlot === null || rawSlot === undefined ? undefined : Number(rawSlot);
		payload = form ? { slot: formSlot, answer: String(form.get('answer') ?? '') } : null;
	} else {
		try {
			payload = await request.json();
		} catch {
			return reply({ error: 'invalid_input' }, 400);
		}
	}
	const parsed = submitSchema.safeParse(payload);
	if (!parsed.success) return reply({ error: 'invalid_input' }, 400);

	// Per-participant throttle: without it the answer for a known slot can be
	// guessed without bound. Keyed on participant id, not IP, so a shared campus
	// NAT cannot throttle other players.
	const limitKey = {
		eventId: event.id,
		scope: 'submit' as const,
		subject: String(auth.participant.id),
	};
	if (!(await allowAttempt(getEnv().PLAYER_ACTION_LIMITER, `submit:${auth.participant.id}`))) {
		return reply({ error: 'rate_limited', retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS }, 429, {
			'retry-after': String(RATE_LIMIT_PERIOD_SECONDS),
		});
	}

	const outcome = await processSubmission(db, {
		env: getEnv(),
		event,
		participant: auth.participant,
		slot: parsed.data.slot,
		rawAnswer: parsed.data.answer,
		now,
	});

	switch (outcome.outcome) {
		case 'eliminated':
			log('error', 403, { outcome: 'eliminated' });
			return reply({ error: 'eliminated' }, 403);
		case 'not_found':
			log('error', 404, { outcome: 'not_found' });
			return reply({ error: 'not_found' }, 404);
		case 'locked':
			log('error', 403, { outcome: 'locked' });
			return reply({ error: 'locked' }, 403);
		case 'already_solved':
			log('ok', 200, { outcome: 'already_solved' });
			return reply({ correct: true, alreadySolved: true }, 200);
		case 'incorrect':
			await recordFailure(db, limitKey, now);
			log('ok', 200, { outcome: 'incorrect' });
			return reply({ correct: false }, 200);
		case 'correct':
			if (outcome.firstBlood) await syncLive(getEnv(), event.id);
			// Slot is logged; the answer never is.
			log('ok', 200, { outcome: 'correct', slot: parsed.data.slot, completed: outcome.completed });
			return reply(
				{
					correct: true,
					finalScore: outcome.finalScore,
					timeFactor: outcome.timeFactor,
					hintFactor: outcome.hintFactor,
					hintUsed: outcome.hintUsed,
					currentChallenge: outcome.currentChallenge,
					completed: outcome.completed,
					firstBlood: outcome.firstBlood,
				},
				200,
			);
	}
};

/**
 * Practice submit (slots 1–10, fixed seed, no writing).
 *
 * Same shape as `/api/submit`: JSON for the widget, `?format=html` for a native
 * form. The difference is what it does *not* do — no submission row, no solve, no
 * score, no anti-cheat, no progression. Rate-limited per IP, because practice is
 * the one path open without a session.
 */
import type { APIRoute } from 'astro';
import { getEnv } from '../../../lib/runtime';
import { createDb } from '../../../lib/db/client';
import { and, eq } from 'drizzle-orm';
import { events } from '../../../lib/db/schema';
import { allowAttempt, clientIp } from '../../../lib/auth/rate-limit';
import { checkPracticeAnswer, isPracticeSlot } from '../../../lib/practice';

const MAX_ANSWER_LENGTH = 256;

function redirectBack(slug: string, slot: number, result: string): Response {
	return new Response(null, {
		status: 303,
		headers: { location: `/${slug}/practice/${slot}?result=${result}` },
	});
}

export const POST: APIRoute = async ({ request, url }) => {
	const env = getEnv();
	const formMode = url.searchParams.get('format') === 'html';
	const contentType = request.headers.get('content-type') ?? '';
	const form = formMode || contentType.includes('application/x-www-form-urlencoded');

	let fields: Record<string, string>;
	if (form) {
		const data = await request.formData();
		fields = Object.fromEntries([...data.entries()].map(([k, v]) => [k, String(v)]));
	} else {
		try {
			fields = (await request.json()) as Record<string, string>;
		} catch {
			return new Response(JSON.stringify({ error: 'invalid_json' }), {
				status: 400,
				headers: { 'content-type': 'application/json' },
			});
		}
	}

	const slug = String(fields.slug ?? '');
	const slot = Number(fields.slot);
	if (!slug || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) || !Number.isInteger(slot)) {
		return new Response(JSON.stringify({ error: 'invalid_input' }), {
			status: 400,
			headers: { 'content-type': 'application/json' },
		});
	}

	const key = clientIp(request) ?? 'unknown';
	if (!(await allowAttempt(env.PRACTICE_LIMITER, `practice:${key}`))) {
		return form
			? redirectBack(slug, slot, 'rate_limited')
			: new Response(JSON.stringify({ outcome: 'rate_limited' }), {
					status: 429,
					headers: { 'content-type': 'application/json' },
				});
	}

	if (!isPracticeSlot(slot)) {
		return form
			? redirectBack(slug, slot, 'invalid_input')
			: new Response(JSON.stringify({ outcome: 'invalid_input' }), {
					status: 400,
					headers: { 'content-type': 'application/json' },
				});
	}

	const answer = String(fields.answer ?? '');
	if (!answer.trim() || answer.length > MAX_ANSWER_LENGTH) {
		return form
			? redirectBack(slug, slot, 'invalid_input')
			: new Response(JSON.stringify({ outcome: 'invalid_input' }), {
					status: 400,
					headers: { 'content-type': 'application/json' },
				});
	}

	const db = createDb(env.DB);
	const event = await db
		.select({ slug: events.slug, secretVersion: events.secretVersion, state: events.state })
		.from(events)
		.where(and(eq(events.slug, slug)))
		.get();
	if (!event) {
		return form
			? redirectBack(slug, slot, 'invalid_input')
			: new Response(JSON.stringify({ outcome: 'invalid_input' }), {
					status: 404,
					headers: { 'content-type': 'application/json' },
				});
	}

	const { correct } = await checkPracticeAnswer(
		{ EVENT_SECRET: env.EVENT_SECRET },
		{ slug: event.slug, secretVersion: event.secretVersion },
		slot,
		answer,
	);
	const result = correct ? 'correct' : 'incorrect';

	if (form) return redirectBack(slug, slot, result);
	return new Response(JSON.stringify({ outcome: result, slot, scored: false }), {
		status: 200,
		headers: { 'content-type': 'application/json' },
	});
};

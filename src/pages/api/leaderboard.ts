import type { APIRoute } from 'astro';
import { createDb } from '../../lib/db/client';
import { getEnv } from '../../lib/runtime';
import { resolveEventBySlug } from '../../lib/event/resolve';
import { getPublicLeaderboard, LeaderboardNotPublicError } from '../../lib/leaderboard/index';
import { conditionalJson } from '../../lib/http/conditional';

export const prerender = false;

function json(b: unknown, s: number) {
	return new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
}

/**
 * Public leaderboard — served ONLY when the event is RESULTS_PUBLISHED. Before
 * that it 403s (never leaks standings during the competition). Unmasked rolls.
 */
export const GET: APIRoute = async ({ url, request }) => {
	const slug = url.searchParams.get('event');
	if (!slug) return json({ error: 'event_required' }, 400);
	const db = createDb(getEnv().DB);
	const event = await resolveEventBySlug(db, slug);
	if (!event) return json({ error: 'event_not_found' }, 404);
	// Public and deterministic for a given event state: a client that already has
	// these standings gets a 304 instead of the whole table (m3.2).
	try {
		const leaderboard = await getPublicLeaderboard(db, event);
		return conditionalJson(request, { eventSlug: event.slug, state: event.state, leaderboard });
	} catch (e) {
		if (e instanceof LeaderboardNotPublicError) return json({ error: 'not_published' }, 403);
		throw e;
	}
};

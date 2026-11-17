import type { APIRoute } from 'astro';
import { createDb } from '../../lib/db/client';
import { getEnv } from '../../lib/runtime';
import { resolveEventBySlug } from '../../lib/event/resolve';
import { getEventTiming } from '../../lib/event/timer';
import { dbStats } from '../../lib/observability/db-stats';
import { sql } from 'drizzle-orm';

export const prerender = false;

/**
 * Liveness + readiness probe (m2.5).
 *
 * Deliberately three things and nothing else:
 *
 * 1. `status` — `ok` when D1 answered, `degraded` when it did not. A probe that
 *    returns 200 for a Worker that cannot reach its database is worse than no
 *    probe: it hides the one failure mode that matters (D1 outage).
 * 2. `db` — a single `SELECT 1`. Cheap enough for a 60-second interval, and it
 *    exercises the same binding the request path uses.
 * 3. `event` — the current event's slug/state and seconds remaining, so an
 *    operator waking up at 02:00 can tell "the site is up and the event is LIVE
 *    with 41 minutes left" from `curl` alone.
 *
 * It returns 503 when D1 fails so an uptime monitor alerts on status, not on a
 * field inside a 200 body. It never returns participant data, answers, seeds or
 * counts that would tell a competitor how many solves exist.
 */
export const GET: APIRoute = async ({ url }) => {
	const env = getEnv();
	const started = Date.now();

	let dbOk = false;
	let dbError: string | undefined;
	try {
		await createDb(env.DB).run(sql`SELECT 1`);
		dbOk = true;
	} catch (e) {
		dbError = (e as Error)?.message?.slice(0, 120) ?? 'unknown';
	}

	// `?event=<slug>` lets the probe watch a specific event. There is no "current
	// event" concept in this app — every route is slug-scoped — so without the
	// parameter the probe reports D1 liveness only rather than guessing an event.
	const db = createDb(env.DB);
	const slug = url.searchParams.get('event');
	const event = dbOk && slug ? await resolveEventBySlug(db, slug) : null;

	const body = {
		status: dbOk ? 'ok' : 'degraded',
		service: 'case-files-ctf',
		db: dbOk ? 'ok' : { error: dbError ?? 'unreachable' },
		event: event
			? (() => {
					const timing = getEventTiming(event);
					return {
						slug: event.slug,
						state: event.state,
						remainingSeconds: timing.remainingSeconds,
					};
				})()
			: null,
		latencyMs: Date.now() - started,
		timestamp: new Date().toISOString(),
		// `?stats=1` adds the isolate's D1 query counters. They exist for
		// `scripts/load-live.ts` (m3.2), which is the only consumer, and they are off
		// by default so the probe body a monitor parses stays the same shape.
		...(url.searchParams.get('stats') === '1' ? { dbStats: dbStats() } : {}),
	};

	return new Response(JSON.stringify(body), {
		status: dbOk ? 200 : 503,
		headers: {
			'content-type': 'application/json',
			// A monitor that caches a probe is not a probe.
			'cache-control': 'no-store',
		},
	});
};

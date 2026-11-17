import { defineMiddleware } from 'astro:middleware';
import { createDb } from '../lib/db/client';
import { getEnv } from '../lib/runtime';
import { getAuthenticatedParticipant } from '../lib/auth/authenticate';
import { getSecurityHeaders } from '../lib/security/headers';

/**
 * Resolves the request's auth context ONCE and exposes it as `locals.auth`
 * (null if unauthenticated). Pages redirect to login; API routes return 401 —
 * each enforces using `locals.auth`, so auth queries are never duplicated.
 *
 * Security headers are applied here because the app renders on demand: Cloudflare's
 * `_headers` file only decorates static assets, so an SSR document would never
 * receive them from that mechanism.
 */
export const onRequest = defineMiddleware(async (context, next) => {
	context.locals.auth = null;

	const db = createDb(getEnv().DB);
	context.locals.auth = await getAuthenticatedParticipant(context.cookies, db);

	const response = await next();

	for (const [key, value] of Object.entries(getSecurityHeaders())) {
		response.headers.set(key, value);
	}

	// Nothing authenticated may be cached by default (m3.2). Set here rather than per
	// route so a new page cannot forget it: the response of a request that carried a
	// session is player-specific by definition — it names their slot, their score,
	// their evidence — and a shared cache that stores one player's page would show it
	// to the next. `Vary: Cookie` is not enough on its own: a CDN keyed on it still
	// stores a copy per cookie.
	if (context.locals.auth) {
		// The one exception is a route that has explicitly asked for a *private* cache:
		// personalised evidence is immutable for the player who owns it (Q26 opens 400
		// files, audio players re-request while seeking), and a private cache is the
		// player's own browser. It must still say `private` — a `public` cache-control
		// from a route is overridden here, and the default stays no-store.
		const declared = response.headers.get('cache-control') ?? '';
		const privateCache = declared
			.split(',')
			.some((directive) => directive.trim().toLowerCase() === 'private');

		if (!privateCache) {
			response.headers.set('cache-control', 'no-store');
			// Also drop a validator: a 304 would revalidate the *cached* body.
			response.headers.delete('etag');
			response.headers.delete('last-modified');
		}
	}

	return response;
});

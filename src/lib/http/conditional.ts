/**
 * Weak ETags for public, deterministic responses (m3.2).
 *
 * The case artifacts and the published leaderboard do not change once generated,
 * but they are built per request from D1, so every poll re-sends the whole body.
 * A conditional GET turns that into a 304 with no body — which matters most at
 * exactly the moment it is hardest to serve: 195 players refreshing results.
 *
 * Weak (`W/"…"`) on purpose: the validator is a hash of the bytes, and two
 * responses with the same bytes are equivalent for caching, but no promise is made
 * about their transfer encoding. `If-None-Match` may carry a list and may carry
 * the strong form; both match.
 */

/** FNV-1a 64-bit over the body, hex. Cheap, no crypto dependency, no async. */
function fingerprint(body: string): string {
	let hash = 0xcbf29ce484222325n;
	const prime = 0x100000001b3n;
	for (let i = 0; i < body.length; i++) {
		hash ^= BigInt(body.charCodeAt(i));
		hash = (hash * prime) & 0xffffffffffffffffn;
	}
	return hash.toString(16).padStart(16, '0');
}

/**
 * Answer a GET with an ETag, or 304 when the client already has these bytes.
 *
 * `cacheControl` defaults to `public, max-age=0, must-revalidate`: caches may
 * store the response but must ask again, so an event that publishes results
 * mid-life is picked up on the next request rather than after a TTL. Never use
 * this for a personalised response — the middleware forces `no-store` on those,
 * and revalidation of a body that differs per session is a data leak with extra
 * steps.
 */
export function conditionalJson(
	request: Request,
	body: unknown,
	init: { headers?: Record<string, string>; status?: number; cacheControl?: string } = {},
): Response {
	const text = JSON.stringify(body);
	const etag = `W/"${fingerprint(text)}"`;
	const headers: Record<string, string> = {
		'content-type': 'application/json',
		etag,
		'cache-control': init.cacheControl ?? 'public, max-age=0, must-revalidate',
		...init.headers,
	};

	const ifNoneMatch = request.headers.get('if-none-match');
	if (ifNoneMatch) {
		const candidates = ifNoneMatch.split(',').map((part) => part.trim());
		// A weak validator matches by opaque tag: compare with the W/ prefix removed.
		const bare = etag.slice(2);
		if (candidates.some((candidate) => candidate === etag || candidate === bare || candidate === '*')) {
			return new Response(null, { status: 304, headers });
		}
	}

	return new Response(text, { status: init.status ?? 200, headers });
}

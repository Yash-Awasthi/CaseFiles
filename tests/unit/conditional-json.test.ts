import { describe, expect, it } from 'vitest';
import { conditionalJson } from '../../src/lib/http/conditional';

const body = { eventSlug: 'case-files-dev-2026', state: 'RESULTS_PUBLISHED', leaderboard: [{ rank: 1 }] };

function get(ifNoneMatch?: string): Request {
	return new Request('https://example.test/api/leaderboard?event=x', {
		headers: ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch },
	});
}

describe('conditionalJson', () => {
	it('sends a body, an etag and a revalidating cache-control on a first request', async () => {
		const response = conditionalJson(get(), body);
		expect(response.status).toBe(200);
		expect(response.headers.get('etag')).toMatch(/^W\/"[0-9a-f]{16}"$/);
		expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(await response.json()).toEqual(body);
	});

	it('answers 304 with no body when the client sends the same validator', async () => {
		const etag = conditionalJson(get(), body).headers.get('etag') ?? '';
		const response = conditionalJson(get(etag), body);
		expect(response.status).toBe(304);
		expect(await response.text()).toBe('');
		expect(response.headers.get('etag')).toBe(etag);
	});

	it('matches a validator list, the strong form, and the wildcard', async () => {
		const etag = conditionalJson(get(), body).headers.get('etag') ?? '';
		expect(conditionalJson(get(`"other", ${etag}`), body).status).toBe(304);
		// A cache or proxy may strip the weak prefix; RFC 9110 compares weak tags by
		// their opaque value, so this must still be a hit.
		expect(conditionalJson(get(etag.slice(2)), body).status).toBe(304);
		expect(conditionalJson(get('*'), body).status).toBe(304);
	});

	it('revalidates when the bytes changed', async () => {
		const stale = conditionalJson(get(), body).headers.get('etag') ?? '';
		const changed = conditionalJson(get(stale), { ...body, state: 'ARCHIVED' });
		expect(changed.status).toBe(200);
		expect(changed.headers.get('etag')).not.toBe(stale);
	});

	it('does not collide across small differences', () => {
		const a = conditionalJson(get(), { rank: 1 }).headers.get('etag');
		const b = conditionalJson(get(), { rank: 2 }).headers.get('etag');
		expect(a).not.toBe(b);
	});
});

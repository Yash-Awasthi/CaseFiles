import { test, expect } from '@playwright/test';
import { sqlVerified } from './helpers/db';

const SLUG = 'case-files-dev-2026';
const ROLL = '25115020';

/**
 * Caching is a correctness property here, not a performance one (m3.2).
 *
 * Every authenticated response names the player — their slot, their score, their
 * evidence — so a cache that stores one is a data leak with a latency win. And
 * every *public* deterministic body should be revalidatable, or 195 players
 * refreshing results pull the whole table each time.
 */
test.describe('caching', () => {
	test('an authenticated page and API are never cacheable', async ({ page }) => {
		await page.goto(`/${SLUG}/login`);
		await page.fill('input[name="rollNumber"]', ROLL);
		await page.fill('input[name="password"]', ROLL);
		await page.click('button[type="submit"]');
		await page.waitForURL(`**/${SLUG}/home`);

		const home = await page.request.get(`/${SLUG}/home`);
		expect(home.status()).toBe(200);
		expect(home.headers()['cache-control']).toContain('no-store');
		// A validator on a no-store response is a contradiction: a 304 would hand back
		// the cached body without re-running the request.
		expect(home.headers().etag).toBeUndefined();

		const session = await page.request.get('/api/session');
		expect(session.status()).toBe(200);
		expect(session.headers()['cache-control']).toContain('no-store');
	});

	test('the published leaderboard revalidates instead of re-sending', async ({ request }) => {
		// The dev event is READY between suites; publishing is what makes the public
		// endpoint answer at all.
		sqlVerified(
			`UPDATE events SET state='RESULTS_PUBLISHED' WHERE slug='${SLUG}';`,
			`SELECT state FROM events WHERE slug='${SLUG}'`,
			'RESULTS_PUBLISHED',
		);
		try {
			const first = await request.get(`/api/leaderboard?event=${SLUG}`);
			expect(first.status()).toBe(200);
			const etag = first.headers().etag;
			expect(etag).toMatch(/^W\/"/);
			expect(first.headers()['cache-control']).toContain('must-revalidate');

			const second = await request.get(`/api/leaderboard?event=${SLUG}`, {
				headers: { 'if-none-match': etag },
			});
			expect(second.status()).toBe(304);
			expect(await second.text()).toBe('');
		} finally {
			sqlVerified(
				`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
				`SELECT state FROM events WHERE slug='${SLUG}'`,
				'READY',
			);
		}
	});

	/**
	 * Evidence revalidates rather than re-sending (m3.3). Q26 asks a player to open
	 * 400 files; an artefact is byte-identical for the same participant, so a second
	 * read must cost a 304 and no body.
	 */
	test('evidence answers a revalidation with 304', async ({ page }) => {
		await page.goto(`/${SLUG}/login`);
		await page.fill('input[name="rollNumber"]', ROLL);
		await page.fill('input[name="password"]', ROLL);
		await page.click('button[type="submit"]');
		await page.waitForURL(`**/${SLUG}/home`);

		// Unlock slot 26 and put the event live; both are restored below. One statement per
		// call: `--command` runs the first statement and ignores the rest.
		sqlVerified(
			`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
			`SELECT state FROM events WHERE slug='${SLUG}'`,
			'LIVE',
		);
		sqlVerified(
			`UPDATE participants SET current_challenge=26 WHERE event_id=(SELECT id FROM events WHERE slug='${SLUG}') AND roll_number=${ROLL};`,
			`SELECT current_challenge FROM participants WHERE event_id=(SELECT id FROM events WHERE slug='${SLUG}') AND roll_number=${ROLL}`,
			'26',
		);
		try {
			const url = `/${SLUG}/evidence/26/P-0001.txt`;
			const first = await page.request.get(url);
			expect(first.status()).toBe(200);
			const etag = first.headers().etag;
			expect(etag).toMatch(/^W\//);
			expect(first.headers()['cache-control']).toContain('private');
			const body = await first.text();
			expect(body).toContain('BLACKWOOD INVESTIGATIVE BUREAU');

			const second = await page.request.get(url, { headers: { 'if-none-match': etag } });
			expect(second.status()).toBe(304);
			expect(await second.text()).toBe('');
		} finally {
			sqlVerified(
				`UPDATE participants SET current_challenge=1 WHERE event_id=(SELECT id FROM events WHERE slug='${SLUG}') AND roll_number=${ROLL};`,
				`SELECT current_challenge FROM participants WHERE event_id=(SELECT id FROM events WHERE slug='${SLUG}') AND roll_number=${ROLL}`,
				'1',
			);
			sqlVerified(
				`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
				`SELECT state FROM events WHERE slug='${SLUG}'`,
				'READY',
			);
		}
	});
});

import { test, expect } from '@playwright/test';
import { sqlVerified } from './helpers/db';

const SLUG = 'case-files-dev-2026';

test.afterAll(() => {
	sqlVerified(
		`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'READY',
	);
});

test('public leaderboard is hidden until RESULTS_PUBLISHED, then served with unmasked rolls', async ({ request }) => {
	// During the competition (not published) → 403.
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'LIVE',
	);
	const during = await request.get(`/api/leaderboard?event=${SLUG}`);
	expect(during.status()).toBe(403);

	// After publication → 200 with standings + unmasked roll numbers.
	sqlVerified(
		`UPDATE events SET state='RESULTS_PUBLISHED' WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'RESULTS_PUBLISHED',
	);
	const after = await request.get(`/api/leaderboard?event=${SLUG}`);
	expect(after.status()).toBe(200);
	const body = await after.json();
	expect(Array.isArray(body.leaderboard)).toBe(true);
	expect(body.leaderboard.length).toBeGreaterThan(0);
	expect(body.leaderboard[0].rollNumber).toBeGreaterThan(25_000_000);
});

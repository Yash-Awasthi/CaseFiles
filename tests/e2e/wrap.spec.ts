import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { sqlVerified } from './helpers/db';

/**
 * Post-event wrap (m4.5), driven through the admin API exactly as an operator
 * would: FROZEN → REVIEW → (manual correction) → RESULTS_PUBLISHED, then the
 * published archive walked with every backend call blocked.
 *
 * Serial: the transitions share one event row.
 */
test.describe.configure({ mode: 'serial' });

const SLUG = 'case-files-dev-2026';

function adminPassword(): string {
	const raw = readFileSync(join(process.cwd(), '.dev.vars'), 'utf8');
	const match = raw.match(/^ADMIN_SECRET="?([^"\n]+)"?/m);
	if (!match) throw new Error(".dev.vars has no ADMIN_SECRET");
	return match[1];
}

test.afterAll(() => {
	sqlVerified(
		`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'READY',
	);
});

test('the wrap: freeze, review, correct a score, publish, then locked', async ({ request }) => {
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch()-1800, duration_seconds=3600 WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'LIVE',
	);
	await request.post('/api/admin/login', { data: { password: adminPassword() } });

	const frozen = await request.post('/api/admin/freeze', { data: { eventSlug: SLUG } });
	expect(frozen.status()).toBe(200);

	const review = await request.post('/api/admin/advance', { data: { eventSlug: SLUG, action: 'review' } });
	expect(review.status()).toBe(200);

	// Pick a real participant from the dashboard, then correct their score by hand.
	const overview = await request.get(`/api/admin/overview?event=${SLUG}`);
	const board = (await overview.json()).leaderboard as { participantId: number }[];
	expect(board.length).toBeGreaterThan(0);
	const target = board[0].participantId;
	const adjusted = await request.post('/api/admin/adjust-score', {
		data: { eventSlug: SLUG, participantId: target, score: 123_000, reason: 'e2e wrap rehearsal' },
	});
	expect(adjusted.status()).toBe(200);
	expect((await adjusted.json()).score).toBe(123_000);

	const published = await request.post('/api/admin/advance', { data: { eventSlug: SLUG, action: 'publish' } });
	expect(published.status()).toBe(200);

	// After publication the correction is refused: the public table is the record.
	const late = await request.post('/api/admin/adjust-score', {
		data: { eventSlug: SLUG, participantId: target, score: 1, reason: 'too late' },
	});
	expect(late.status()).toBe(409);
	expect((await late.json()).error).toBe('not_adjustable_state');

	const report = await request.get(`/api/admin/report?event=${SLUG}&format=csv`);
	expect(report.status()).toBe(200);
	expect(await report.text()).toContain('rank,roll_number,score_milli,solves,status');
});

test('the published archive renders with every backend call blocked', async ({ page }) => {
	// "Backend stopped": every real /api request fails, and no session cookie exists.
	// Matched by pathname, not a glob, so Vite's own module URLs are untouched.
	await page.route((url) => url.pathname.startsWith('/api/'), (route) => route.abort());

	await page.goto('/replay/');
	await expect(page.getByRole('heading', { name: 'CaseFiles — Replay' })).toBeVisible();
	await expect(page.locator('[data-title]')).not.toBeEmpty();
	const expected = await page.locator('[data-replay]').getAttribute('data-expected');
	expect(expected).toBeTruthy();
	await page.fill('input[name="answer"]', expected as string);
	// Dev-mode Vite shows an error overlay when a proxied API call is aborted; it
	// intercepts clicks but not a programmatic submit, which is what a form does.
	await page.locator('[data-form]').evaluate((form) => (form as HTMLFormElement).requestSubmit());
	await expect(page.locator('[data-progress]')).toHaveText(/Challenge 2 \/ 30/);
	await expect(page.locator('[data-result]')).toHaveText(/Correct/);
});

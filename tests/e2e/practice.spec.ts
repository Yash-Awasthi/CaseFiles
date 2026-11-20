import { test, expect } from '@playwright/test';
import { query, sql, sqlVerified } from './helpers/db';

const SLUG = 'case-files-dev-2026';
const ROLL = '25115030';
const stateCheck = `SELECT state FROM events WHERE slug='${SLUG}'`;

async function login(page: import('@playwright/test').Page) {
	await page.goto(`/${SLUG}/login`);
	await page.fill('input[name="rollNumber"]', ROLL);
	await page.fill('input[name="password"]', ROLL);
	await page.click('button[type="submit"]');
	await page.waitForURL(`**/${SLUG}/home`);
}

test.beforeAll(() => {
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		stateCheck,
		'LIVE',
	);
});

test.afterAll(() => {
	sql(`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`);
});

test('practice: index lists ten slots and a slot page renders evidence + form', async ({ page }) => {
	await login(page);
	await page.goto(`/${SLUG}/practice`);

	await expect(page.getByRole('heading', { level: 1 })).toContainText('first ten slots');
	for (const slot of [1, 10]) {
		await expect(page.locator(`a[href$="/${SLUG}/practice/${slot}"]`)).toHaveCount(1);
	}
	// Slot 11 is not practice.
	await expect(page.locator(`a[href$="/${SLUG}/practice/11"]`)).toHaveCount(0);

	await page.goto(`/${SLUG}/practice/1`);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Q01');
	await expect(page.locator('form[action="/api/practice/submit?format=html"]')).toHaveCount(1);
	await expect(page.getByText('not scored', { exact: false }).first()).toBeVisible();
});

test('practice: a wrong answer is reported and nothing is recorded', async ({ page }) => {
	const count = () =>
		query(
			`SELECT COUNT(*) AS n FROM solves JOIN participants ON participants.id = solves.participant_id WHERE participants.roll_number=${ROLL};`,
		)[0];
	const before = count();

	await login(page);
	await page.goto(`/${SLUG}/practice/1`);
	await page.fill('input[name="answer"]', 'definitely-not-the-answer');
	await page.getByRole('button', { name: /submit/i }).click();
	await page.waitForURL(`**/${SLUG}/practice/1?result=incorrect`);
	await expect(page.getByRole('status')).toContainText(/Finding rejected/i);

	expect(count()).toBe(before);
});

test('practice: slot 11 redirects back to the index', async ({ page }) => {
	await login(page);
	await page.goto(`/${SLUG}/practice/11`);
	await page.waitForURL(`**/${SLUG}/practice`);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('first ten slots');
});

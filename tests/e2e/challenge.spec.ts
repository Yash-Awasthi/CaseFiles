import { test, expect } from '@playwright/test';
import { sql, sqlVerified } from './helpers/db';

const SLUG = 'case-files-dev-2026';
const ROLL = '25115030';
const stateCheck = `SELECT state FROM events WHERE slug='${SLUG}'`;

async function loginAndOpenHome(page: import('@playwright/test').Page) {
	await page.goto(`/${SLUG}/login`);
	await page.fill('input[name="rollNumber"]', ROLL);
	await page.fill('input[name="password"]', ROLL);
	await page.click('button[type="submit"]');
	await page.waitForURL(`**/${SLUG}/home`);
}

test.beforeAll(() => {
	// Prove the write landed: the server and this process share one SQLite file.
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		stateCheck,
		'LIVE',
	);
	// Ensure this participant starts at challenge 1 (default), unlocked slot = 1.
	sqlVerified(
		`UPDATE participants SET current_challenge=1 WHERE roll_number=${ROLL};`,
		`SELECT current_challenge FROM participants WHERE roll_number=${ROLL}`,
		'1',
	);
});

test.afterAll(() => {
	sql(`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`);
});

test('LIVE → open current challenge → stable content → future locked', async ({ page }) => {
	await loginAndOpenHome(page);

	// Home links to the current challenge. Assert the href, not the CTA copy:
		// the copy is presentation, the href is the contract.
	const link = page.locator(`a[href$="/${SLUG}/challenge/1"]`).first();
	await expect(link).toBeVisible();
	await link.click();

	await page.waitForURL(`**/${SLUG}/challenge/1`);
	// The rendered challenge, identified by the attributes the page owns.
	const challenge = page.locator('[data-challenge][data-slot="1"]');
	await expect(challenge).toBeVisible();
	await expect(challenge).toHaveAttribute('data-slot', '1');

	// Capture the personalized token, then reload → identical (deterministic).
	const tokenLocator = page.locator('dt:text-is("Session") + dd');
	const token1 = (await tokenLocator.textContent())?.trim();
	expect(token1).toBeTruthy();
	await page.reload();
	const token2 = (await tokenLocator.textContent())?.trim();
	expect(token2).toBe(token1);

	// Future challenge locked → URL manipulation redirects back to current (1).
	await page.goto(`/${SLUG}/challenge/2`);
	await page.waitForURL(`**/${SLUG}/challenge/1`);
	await expect(page.locator('[data-challenge][data-slot="1"]')).toBeVisible();

	// API enforces the same progression guard (slot 2 locked → 403).
	const res = await page.request.get(`/api/challenges/2`);
	expect(res.status()).toBe(403);
});

test('invalid slot → 404', async ({ page }) => {
	await loginAndOpenHome(page);
	const res = await page.request.get(`/api/challenges/999`);
	expect(res.status()).toBe(404);
});

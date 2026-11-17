import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { sqlVerified } from './helpers/db';

const SLUG = 'case-files-dev-2026';

function adminPassword(): string {
	const raw = readFileSync(join(process.cwd(), '.dev.vars'), 'utf8');
	return raw.match(/^ADMIN_SECRET="?([^"\n]+)"?/m)![1];
}

test.afterAll(() => {
	sqlVerified(
		`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'READY',
	);
});

test('admin API requires the admin cookie; participant session does not grant it', async ({ request }) => {
	// Unauthenticated admin API → 401.
	const un = await request.get(`/api/admin/overview?event=${SLUG}`);
	expect(un.status()).toBe(401);

	// Wrong password → 401, no cookie.
	const bad = await request.post('/api/admin/login', { data: { password: 'nope' } });
	expect(bad.status()).toBe(401);

	// Correct password → dashboard API works.
	const ok = await request.post('/api/admin/login', { data: { password: adminPassword() } });
	expect(ok.status()).toBe(200);
	const overview = await request.get(`/api/admin/overview?event=${SLUG}`);
	expect(overview.status()).toBe(200);
	const body = await overview.json();
	expect(body.participantCount).toBe(116);
	expect(Array.isArray(body.leaderboard)).toBe(true);
});

test('participant login does not grant admin access', async ({ page }) => {
	sqlVerified(
		`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'READY',
	);
	await page.goto(`/${SLUG}/login`);
	await page.fill('input[name="rollNumber"]', '25115040');
	await page.fill('input[name="password"]', '25115040');
	await page.click('button[type="submit"]');
	await page.waitForURL(`**/${SLUG}/home`);
	// The participant session cookie must NOT authorize admin APIs.
	const res = await page.request.get(`/api/admin/overview?event=${SLUG}`);
	expect(res.status()).toBe(401);
});

test('admin timer extension respects the 48h cap and freeze works', async ({ request }) => {
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'LIVE',
	);
	await request.post('/api/admin/login', { data: { password: adminPassword() } });

	const ok = await request.post('/api/admin/extend', { data: { eventSlug: SLUG, seconds: 3600 } });
	expect(ok.status()).toBe(200);

	// 48h cap: pushing beyond 172800 total is rejected.
	const tooMuch = await request.post('/api/admin/extend', { data: { eventSlug: SLUG, seconds: 172800 } });
	expect(tooMuch.status()).toBe(409);

	const freeze = await request.post('/api/admin/freeze', { data: { eventSlug: SLUG } });
	expect(freeze.status()).toBe(200);
});

test('announcements reach an open player page over the live WebSocket', async ({ page, request }) => {
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'LIVE',
	);
	const socket = page.waitForEvent('websocket', (ws) => ws.url().includes('/api/events/live'));
	await page.goto(`/${SLUG}/login`);
	await page.fill('input[name="rollNumber"]', '25115041');
	await page.fill('input[name="password"]', '25115041');
	await page.click('button[type="submit"]');
	await page.waitForURL(`**/${SLUG}/home`);
	const ws = await socket;
	// The replayed state frame proves the socket is open before anything is announced.
	await ws.waitForEvent('framereceived', (f) => String(f.payload).includes('"type":"state"'));

	const message = `Live check ${Date.now()}`;
	const frame = ws.waitForEvent('framereceived', (f) => String(f.payload).includes(message));
	await request.post('/api/admin/login', { data: { password: adminPassword() } });
	const res = await request.post('/api/admin/announce', { data: { eventSlug: SLUG, message } });
	expect(res.status()).toBe(200);
	await frame;
	await expect(page.getByRole('status').filter({ hasText: message })).toBeVisible();
});

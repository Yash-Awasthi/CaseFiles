import { test, expect } from '@playwright/test';

const SLUG = 'case-files-dev-2026';

/**
 * The health probe is an uptime monitor's only view of the app, so it is tested
 * like a contract: the status code must track D1, and the body must carry the
 * event state without leaking anything a competitor could use.
 *
 * Tested over real HTTP (not by importing the route) because the 503 path is the
 * part that matters and a unit test with a stubbed DB would never exercise it.
 */
test.describe('health probe', () => {
	test('answers 200 with D1 reachable and the event state', async ({ request }) => {
		const reply = await request.get(`/api/health?event=${SLUG}`);
		expect(reply.status()).toBe(200);
		expect(reply.headers()['cache-control']).toContain('no-store');

		const body = (await reply.json()) as {
			status: string;
			db: string;
			service: string;
			event: { slug: string; state: string; remainingSeconds: number | null } | null;
			latencyMs: number;
		};

		expect(body.status).toBe('ok');
		expect(body.db).toBe('ok');
		expect(body.service).toBe('case-files-ctf');
		expect(body.event?.slug).toBe(SLUG);
		expect(['DRAFT', 'READY', 'LIVE', 'FROZEN', 'REVIEW', 'RESULTS_PUBLISHED', 'ARCHIVED']).toContain(
			body.event?.state,
		);
		expect(typeof body.latencyMs).toBe('number');
	});

	test('omits the event when no slug is asked for, and does not guess one', async ({ request }) => {
		// Every route in this app is slug-scoped; a probe that invented a "current
		// event" would be reporting a decision the application never makes.
		const reply = await request.get('/api/health');
		expect(reply.status()).toBe(200);
		const body = (await reply.json()) as { event: unknown };
		expect(body.event).toBeNull();
	});

	test('leaks no participant data, answer or secret', async ({ request }) => {
		const text = await (await request.get(`/api/health?event=${SLUG}`)).text();
		// The probe is public and unauthenticated: it must not become a side channel.
		for (const forbidden of ['seed', 'answer', 'ownerName', 'rollNumber', 'password', 'ADMIN_PASSWORD']) {
			expect(text.toLowerCase()).not.toContain(forbidden.toLowerCase());
		}
	});
});

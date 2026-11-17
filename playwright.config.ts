import { defineConfig, devices } from '@playwright/test';

const PORT = 4321;

// PW_BUILT=1 drives the BUILT worker (`wrangler dev` over dist/, served by
// src/worker.ts) instead of `astro dev`. CI uses it (m2.1.1): a bundling error or
// an asset-binding mistake is invisible under the dev server and fatal in
// production, so the e2e gate has to exercise the artifact that ships.
const BUILT = process.env.PW_BUILT === '1';

export default defineConfig({
	testDir: './tests/e2e',
	// Serial: the small auth suite shares one dev server + local D1 (and a single
	// client IP for rate limiting), so parallel workers would race. Determinism
	// over speed here.
	fullyParallel: false,
	workers: 1,
	forbidOnly: !!process.env.CI,
	// One retry locally too: absorbs the rare residual cold-compile/wrangler-exec
	// hiccup so a clean cold run is reliably green (warmup handles the common case).
	retries: 1,
	reporter: 'list',
	// Warm every key route before the first timed test (fixes the cold-compile flake).
	globalSetup: './tests/e2e/global-setup.ts',
	timeout: 45_000,
	use: {
		baseURL: `http://localhost:${PORT}`,
		trace: 'on-first-retry',
		navigationTimeout: 30_000,
		actionTimeout: 15_000,
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		// `astro dev` daemonizes (foreground process exits), which Playwright
		// treats as "exited early"; `tail` keeps the webServer process alive.
		// When a dev server is already up, reuseExistingServer skips this entirely.
		// `wrangler dev` stays in the foreground, so it needs no keep-alive.
		command: BUILT ? `wrangler dev --port ${PORT}` : 'pnpm dev && tail -f /dev/null',
		url: `http://localhost:${PORT}`,
		// Reuse is a local convenience only: in CI a stale server would hide exactly
		// the build-time faults this mode exists to catch.
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
	},
});

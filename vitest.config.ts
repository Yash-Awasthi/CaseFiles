import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
	const migrations = await readD1Migrations({
		migrationsDir: 'migrations',
		migrationsPattern: 'migrations/*/migration.sql',
	});
	return {
		test: {
			// Roster-wide crypto checks run thousands of HMAC derivations. Measured cost on this
			// Windows host: 2.1 ms per crypto.subtle.sign (2000 signs in 4212 ms), so the
			// 116-participant and 3480-combination loops need up to ~72 s for one test in
			// isolation. 120 s clears that with headroom; CI on ubuntu runs the same suite
			// far faster. A test that still trips this is genuinely too slow.
			testTimeout: 120_000,
			// Four workers, not one per core: the roster-wide tests are pure CPU on
			// WebCrypto, and letting 50 files run at once pushed single tests past the
			// timeout on a loaded machine. Total time is unchanged; determinism is not.
			maxWorkers: 4,
			projects: [
				{
					extends: true,
					test: {
						name: 'unit',
						include: ['tests/unit/**/*.{test,spec}.ts', 'src/**/*.{test,spec}.ts'],
						environment: 'node',
					},
				},
				{
					extends: true,
					// D1-backed tests run inside workerd against a real local D1.
					plugins: [
						cloudflareTest({
							main: './tests/workers/worker.ts',
							wrangler: { configPath: './wrangler.jsonc' },
							miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
						}),
					],
					test: {
						name: 'workers',
						// workerd cannot read Vitest's on-disk module cache through its virtual fs.
						fsModuleCache: false,
						// Files share one workerd, and freshDb()'s reset() wipes every D1 in it.
						fileParallelism: false,
						include: ['tests/workers/**/*.test.ts'],
					},
				},
			],
		},
	};
});

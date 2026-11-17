/**
 * Q26 evidence enumeration profile (m3.3).
 *
 *   pnpm profile:q26                 400 files against `wrangler dev`
 *   pnpm profile:q26 -- --files 400 --json
 *
 * Q26 asks a player to open every personnel file: 400 GETs of
 * `/{event}/evidence/26/P-NNNN.txt`. That loop is the single heaviest thing a
 * player does, so it is measured directly rather than inferred from the route.
 *
 * Reports, per file: wall time, bytes, and D1 statements (from the isolate's own
 * counter, so the authentication and gate reads are included — they are most of
 * the cost, and excluding them is how a route looks cheap while the loop is slow).
 */
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Client, createDevServer, createReporter, deleteEvent, readAccessCodes, readDevVars, seedEvent } from './lib/harness';

const argv = process.argv.slice(2);
const value = (name: string, fallback: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const FILES = Number(value('files', '400'));
/** How many evidence requests are in flight at once (a scripted sweep, not a click). */
const CONCURRENCY = Number(value('concurrency', '8'));
/** Two passes: the first fills the isolate's caches, the second measures the warm path. */
const PASSES = Number(value('passes', '2'));
/** Fail the run above this. Generous for CI; a lost cache doubles it. */
const BUDGET_MS = Number(value('budget-ms', '8000'));
/** Statements per file: 1 is the auth join, so anything above 2 means a cache was lost. */
const MAX_STATEMENTS = Number(value('max-statements-per-file', '2'));
const SLOT = 26;
const PORT = Number(value('port', '4324'));
const ROLL_BASE = Number(value('roll-base', '77900001'));
const PLAYER_COUNT = 20;
const ROLLS = Array.from({ length: PLAYER_COUNT }, (_, i) => ROLL_BASE + i);
const SLUG = `q26-${Date.now().toString(36)}`;

const reporter = createReporter();
const { step, ok, fail } = reporter;

const median = (xs: number[]) =>
	xs.length === 0 ? Number.NaN : xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs: number[]) =>
	xs.length === 0 ? Number.NaN : xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))];
const round = (n: number) => Math.round(n * 100) / 100;

async function queryCount(base: string): Promise<number> {
	const reply = await fetch(`${base}/api/health?stats=1`);
	const body = (await reply.json()) as { dbStats?: { queries?: number } };
	return Number(body.dbStats?.queries ?? Number.NaN);
}

async function main() {
	const env = readDevVars();
	const server = createDevServer({ port: PORT, verbose: false, reporter });
	seedEvent({ slug: SLUG, name: `Q26 profile ${SLUG}`, hours: 3, firstRoll: ROLLS[0], lastRoll: ROLLS[ROLLS.length - 1], reporter });
	await server.start();

	try {
		const admin = new Client(server.base, 'admin');
		if ((await admin.post('/api/admin/login', { password: env.ADMIN_SECRET })).status !== 200) throw new Error('admin login failed');
		if ((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'start' })).status !== 200) throw new Error('event did not start');

		const player = new Client(server.base, 'player');
		const codes = readAccessCodes(SLUG);
		const login = await player.post('/api/auth/login', {
			eventSlug: SLUG,
			rollNumber: ROLLS[0],
			password: codes.get(ROLLS[0]) ?? '',
		});
		if (login.status !== 200) throw new Error(`player login failed (${login.status})`);

		// Slot 26 must be reachable for the gate to serve its evidence.
		execSync(
			`pnpm exec wrangler d1 execute case-files-db --local --file ${JSON.stringify(writeSql(SLUG, ROLLS[0]))}`,
			{ stdio: ['ignore', 'pipe', 'pipe'] },
		);

		const before = await queryCount(server.base);
		const times: number[] = [];
		let bytes = 0;
		let failures = 0;

		// Baseline: what one bare authenticated-free request costs in this dev server.
		// Without it, every millisecond of the enumeration looks like evidence-building.
		const pingTimes: number[] = [];
		for (let i = 0; i < 20; i++) {
			const t0 = performance.now();
			await fetch(`${server.base}/api/health`);
			pingTimes.push(performance.now() - t0);
		}

		const started = Date.now();
		for (let pass = 1; pass <= PASSES; pass++) {
			const passStart = Date.now();
			const passBefore = pass === 1 ? before : await queryCount(server.base);
			let next = 1;
			const worker = async () => {
				while (next <= FILES) {
					const n = next++;
					const name = `P-${String(n).padStart(4, '0')}.txt`;
					const t0 = performance.now();
					const reply = await player.get(`/${SLUG}/evidence/${SLOT}/${name}`);
					times.push(performance.now() - t0);
					if (reply.status !== 200) failures += 1;
					if (pass === 1) bytes += reply.text.length;
				}
			};
			await Promise.all(Array.from({ length: Math.max(1, CONCURRENCY) }, worker));
			const passMs = Date.now() - passStart;
			const passAfter = await queryCount(server.base);
			const passQueries = Math.max(0, passAfter - passBefore - 1);
			const label = pass === 1 ? 'cold' : 'warm';
			step(
				`pass ${pass} (${label}): ${round(passMs / 1000)}s, ${round(passQueries / FILES)} D1 statements/file`,
			);
			if (passQueries / FILES > MAX_STATEMENTS) {
				fail(`${round(passQueries / FILES)} statements per file exceeds the ${MAX_STATEMENTS} budget on pass ${pass}`);
			}
			if (passMs > BUDGET_MS) {
				fail(`pass ${pass} took ${round(passMs / 1000)}s, over the ${round(BUDGET_MS / 1000)}s budget`);
			}
		}
		const totalMs = Date.now() - started;
		const after = await queryCount(server.base);

		const queries = Math.max(0, after - before - PASSES - 1 - 1); // probe reads: per pass, the closing one, and the baseline ping

		console.log('');
		step(`baseline: /api/health p50 ${round(median(pingTimes))}ms (dev-server per-request cost)`);
		step(
			`${FILES} files at concurrency ${CONCURRENCY} in ${round(totalMs / 1000)}s (${round(totalMs / FILES)}ms/file, median ${round(median(times))}ms, p95 ${round(p95(times))}ms)`,
		);
		step(`${round(bytes / 1024)} KiB of evidence, ${failures} non-200 responses`);
		ok(`${round(queries / FILES)} D1 statements per file (${queries} total)`);
		ok(`enumeration total: ${round(totalMs / 1000)}s`);
		if (failures > 0) fail(`${failures} of ${FILES} evidence requests did not answer 200`);
	} finally {
		await server.stop();
		deleteEvent(SLUG);
		step(`cleaned up event ${SLUG}`);
	}

	if (reporter.failures() > 0) process.exit(1);
}

/**
 * Seat the participant at slot 26 so `gateArtifact` unlocks it. Written through a
 * .sql file: the statements contain single quotes, which do not survive a
 * shell-quoted `--command` on Windows (see scripts/lib/harness.ts).
 */
function writeSql(slug: string, roll: number): string {
	const path = '.logs/q26-profile.sql';
	mkdirSync('.logs', { recursive: true });
	writeFileSync(
		path,
		`UPDATE participants SET current_challenge = ${SLOT} WHERE roll_number = ${roll} AND event_id = (SELECT id FROM events WHERE slug = '${slug}');\n`,
	);
	return path;
}

main().catch((error: unknown) => {
	console.error(`\nprofile aborted: ${(error as Error).message}`);
	process.exit(1);
});

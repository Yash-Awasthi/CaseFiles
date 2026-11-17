/**
 * Shared scaffolding for the scripts that drive a real server over HTTP:
 * `rehearse-event.ts` (a full event, m2.3) and `load-live.ts` (the load profile,
 * m3.2).
 *
 * Both need the same six things — a cookie-jar client, the `.dev.vars` secrets, a
 * `wrangler dev` child process that is actually listening, the operator's own
 * `create-event.ts` seeding step, the access-code CSV, and a reporter whose exit
 * code reflects every assertion. Duplicating them once was how the Windows
 * `.cmd`-shim bug (m1.5.1) got fixed in one script and not the other.
 */
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// ── reporter ────────────────────────────────────────────────────────────────

export interface Reporter {
	step(message: string): void;
	ok(message: string): void;
	fail(message: string): void;
	check(condition: boolean, message: string): void;
	failures(): number;
}

export function createReporter(): Reporter {
	let failures = 0;
	const step = (message: string) => console.log(`  ${message}`);
	const ok = (message: string) => console.log(`  \u2713 ${message}`);
	const fail = (message: string) => {
		failures += 1;
		console.error(`  \u2717 ${message}`);
	};
	const check = (condition: boolean, message: string) => (condition ? ok(message) : fail(message));
	return { step, ok, fail, check, failures: () => failures };
}

// ── client ──────────────────────────────────────────────────────────────────

export interface Reply {
	status: number;
	headers: Headers;
	text: string;
	json: unknown;
}

/**
 * One browser-equivalent client. The session cookie is the whole auth model, so a
 * jar per role is what keeps "the player" and "the admin" separate — sharing a
 * jar would let an admin cookie satisfy a player route and hide an auth defect.
 */
export class Client {
	private cookies = new Map<string, string>();

	constructor(
		private readonly base: string,
		private readonly label = '',
		private readonly verbose = false,
	) {}

	async request(path: string, init: RequestInit = {}): Promise<Reply> {
		const headers = new Headers(init.headers);
		if (this.cookies.size > 0) {
			headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
		}
		if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');

		const response = await fetch(`${this.base}${path}`, { ...init, headers, redirect: 'manual' });
		for (const cookie of response.headers.getSetCookie()) {
			const [pair] = cookie.split(';');
			const index = pair.indexOf('=');
			const name = pair.slice(0, index).trim();
			const val = pair.slice(index + 1).trim();
			// An empty value is a deletion (`Set-Cookie: name=; Max-Age=0`).
			if (val === '') this.cookies.delete(name);
			else this.cookies.set(name, val);
		}
		const text = await response.text();
		let json: unknown = null;
		try {
			json = text.length > 0 ? JSON.parse(text) : null;
		} catch {
			json = null;
		}
		if (this.verbose) console.log(`    ${this.label} ${init.method ?? 'GET'} ${path} → ${response.status}`);
		return { status: response.status, headers: response.headers, text, json };
	}

	get(path: string) {
		return this.request(path);
	}

	post(path: string, body?: unknown) {
		return this.request(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
	}

	/** The raw cookie header, for consumers that open a WebSocket (no jar support). */
	cookieHeader(): string {
		return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
	}
}

/**
 * POST with rate-limit backoff. The player action limiter is 10/minute (see the
 * `ratelimits` block in `wrangler.jsonc`), which a 30-slot solve legitimately
 * exceeds — so the caller waits exactly as `retry-after` says, which also proves
 * the limiter answers a real client correctly.
 */
export async function postWithBackoff(
	client: Client,
	path: string,
	body: unknown,
	onWait: (seconds: number) => void,
): Promise<Reply> {
	let waits = 0;
	for (;;) {
		const reply = await client.post(path, body);
		if (reply.status !== 429) return reply;
		const seconds = Number(reply.headers.get('retry-after') ?? '60');
		waits += 1;
		if (waits > 12) throw new Error(`${path}: still rate limited after ${waits} waits`);
		onWait(seconds);
		await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
	}
}

// ── environment ─────────────────────────────────────────────────────────────

/**
 * Resolve a package's real entry script instead of its node_modules/.bin shim.
 *
 * On Windows those shims are `.cmd` batch files, which `node` cannot execute, and
 * spawning them through a shell splits the quoting of a slug or a path with a
 * space. Reading `bin` from the package.json gives the JS file node can run
 * directly, the same fix `create-event.ts` needed for wrangler (m1.5.1).
 */
export function packageEntry(pkg: string): string {
	const pkgPath = createRequire(import.meta.url).resolve(`${pkg}/package.json`) as string;
	const { bin } = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin?: string | Record<string, string> };
	const rel = typeof bin === 'string' ? bin : bin?.[pkg];
	if (!rel) throw new Error(`${pkg} exposes no bin entry`);
	return join(dirname(pkgPath), rel);
}

/** The secrets the server needs, read from `.dev.vars` (never printed). */
export function readDevVars(required: string[] = ['EVENT_SECRET', 'ADMIN_SECRET']): Record<string, string> {
	if (!existsSync('.dev.vars')) {
		throw new Error('.dev.vars is missing: copy .env.example first (the server will not derive a key without it)');
	}
	const vars: Record<string, string> = {};
	for (const line of readFileSync('.dev.vars', 'utf8').split('\n')) {
		const match = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/.exec(line);
		if (match) vars[match[1]] = match[2];
	}
	for (const name of required) {
		if (!vars[name]) throw new Error(`.dev.vars has no ${name}`);
	}
	return vars;
}

// ── seeding ─────────────────────────────────────────────────────────────────

/** Seed an event with `pnpm event:create`, exactly as an operator would. */
export function seedEvent(args: {
	slug: string;
	name: string;
	hours: number;
	firstRoll: number;
	lastRoll: number;
	reporter: Reporter;
}): void {
	const cliArgs = [
		'scripts/create-event.ts',
		'--slug',
		args.slug,
		'--name',
		args.name,
		'--hours',
		String(args.hours),
		'--rolls',
		`${args.firstRoll}-${args.lastRoll}`,
		'--apply',
		'local',
	];
	const command = `"${process.execPath}" "${packageEntry('tsx')}" ${cliArgs.map((a) => `"${a}"`).join(' ')}`;
	execSync(command, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
	args.reporter.ok(`seeded event ${args.slug} with ${args.lastRoll - args.firstRoll + 1} players and 30 challenge rows`);
}

/** Human-readable roll → access code, from the file the create step wrote. */
export function readAccessCodes(slug: string): Map<number, string> {
	const path = join('events', slug, 'access-codes.csv');
	const codes = new Map<number, string>();
	for (const line of readFileSync(path, 'utf8').split('\n').slice(1)) {
		const [roll, code] = line.trim().split(',');
		if (roll && code) codes.set(Number(roll), code);
	}
	return codes;
}

// ── server lifecycle ────────────────────────────────────────────────────────

export interface DevServer {
	base: string;
	start(): Promise<void>;
	stop(): Promise<void>;
}

/**
 * A `wrangler dev` child process on a spare port, with a stop that matters:
 * wrangler holds the D1 SQLite file open, so a `d1 execute` issued the instant
 * after `kill()` can lose the write — the failure the e2e helper was rewritten
 * for (m1.6.5). `stop()` waits for the process to exit before returning.
 *
 * `wrangler dev` serves `dist/`, not `src/`: it is the built Worker the plan's CI
 * jobs build first (`pnpm build` then `pnpm rehearse`). Running it after editing
 * a route therefore tests the *previous* build, which is how the health probe
 * first looked unchanged after it had been rewritten. `start()` refuses a missing
 * build and warns loudly when `src/` is newer than `dist/`.
 */
export function createDevServer(options: {
	port: number;
	verbose: boolean;
	reporter: Reporter;
}): DevServer {
	let server: ChildProcess | null = null;
	const base = `http://localhost:${options.port}`;

	async function waitForHealth(timeoutMs = 120_000) {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			try {
				const response = await fetch(`${base}/api/health`);
				if (response.status === 200) return;
			} catch {
				// not listening yet
			}
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
		throw new Error(`${base}/api/health never answered within ${timeoutMs / 1000}s`);
	}

	return {
		base,
		async start() {
			assertBuildPresent(options.reporter);
			options.reporter.step(`starting wrangler dev on port ${options.port}`);
			server = spawn(process.execPath, [packageEntry('wrangler'), 'dev', '--port', String(options.port)], {
				stdio: ['ignore', 'pipe', 'pipe'],
			});
			server.stdout?.on('data', (chunk: Buffer) => {
				if (options.verbose) process.stdout.write(`    [wrangler] ${String(chunk).trim()}\n`);
			});
			server.stderr?.on('data', (chunk: Buffer) => {
				if (options.verbose) process.stderr.write(`    [wrangler] ${String(chunk).trim()}\n`);
			});
			await waitForHealth();
			options.reporter.ok('server is answering /api/health');
		},
		async stop() {
			if (!server || server.exitCode !== null) return;
			const exited = new Promise<void>((resolve) => server?.once('exit', () => resolve()));
			server.kill();
			await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
			server = null;
		},
	};
}

/** Delete an event and every child row through a .sql file, not `--command`. */
export function deleteEvent(slug: string): void {
	// A single quote inside a shell-quoted `--command` does not survive Git Bash →
	// cmd → wrangler intact (measured: SQLITE_ERROR `unrecognized token`). A file
	// has no quoting at all.
	const path = join('.logs', 'harness-cleanup.sql');
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `DELETE FROM events WHERE slug = '${slug}';\n`);
	execSync(`pnpm exec wrangler d1 execute case-files-db --local --file ${JSON.stringify(path)}`, {
		stdio: ['ignore', 'pipe', 'pipe'],
		encoding: 'utf8',
	});
}

/**
 * `wrangler dev` runs `dist/`, so a stale build silently tests old code.
 *
 * Missing build → refuse: the failure otherwise looks like a 404, or worse, a
 * green run against last week's code. Newer `src/` → warn once, loudly, and
 * continue; a warning that blocked would make `--base-url` runs against someone
 * else's server impossible to keep.
 */
function assertBuildPresent(reporter: Reporter): void {
	const entry = join('dist', 'server', 'entry.mjs');
	if (!existsSync(entry)) {
		throw new Error('dist/server/entry.mjs is missing — wrangler dev serves that build, so run pnpm build first');
	}
	if (newestMtime(join('src')) > statSync(entry).mtimeMs) {
		reporter.step(
			'WARNING: src/ is newer than dist/ — this run exercises the previous build. Run `pnpm build` to test the current one.',
		);
	}
}

/** Newest mtime under `dir`. Walking the tree is cheap next to a dev-server boot. */
function newestMtime(dir: string): number {
	let newest = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) newest = Math.max(newest, newestMtime(path));
		else newest = Math.max(newest, statSync(path).mtimeMs);
	}
	return newest;
}

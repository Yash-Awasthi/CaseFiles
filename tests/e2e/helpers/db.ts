import { execSync } from 'node:child_process';

const DB = 'case-files-db';

function run(args: string[]): string {
	// Through the shell on purpose: on Windows `pnpm` is a .cmd shim, and
	// execFileSync('pnpm') fails with ENOENT inside the Playwright worker.
	return execSync(
		`pnpm exec wrangler d1 execute ${DB} --local ${args.map((a) => JSON.stringify(a)).join(' ')}`,
		{ cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
	);
}

/**
 * Run one statement against the local D1 the dev server is using.
 *
 * Two things this must not do: swallow the error, and assume the write landed.
 * The dev server holds the same SQLite file open, so a competing write can come
 * back SQLITE_BUSY — a silent `stdio: 'ignore'` call then leaves the test
 * running against the previous state, which is exactly how an e2e run turns
 * flaky. So: surface stderr, and verify with `sqlVerified`.
 */
export function sql(command: string): void {
	run(['--command', command]);
}

/** One column of every row, as text. */
export function query(command: string): string[] {
	const out = run(['--json', '--command', command]);
	const parsed = JSON.parse(out.slice(out.indexOf('['))) as {
		results?: Record<string, unknown>[];
	}[];
	return parsed.flatMap((r) => r.results ?? []).map((r) => String(Object.values(r)[0]));
}

/** Apply a statement and prove it took effect before the test goes on. */
export function sqlVerified(command: string, check: string, expected: string, attempts = 5): void {
	let last = '';
	for (let i = 0; i < attempts; i++) {
		try {
			sql(command);
		} catch {
			// Busy or contended: the check below decides whether to try again.
		}
		last = query(check).join(',');
		if (last === expected) return;
	}
	throw new Error(`${command}\n  expected ${check} → ${expected}, saw ${last}`);
}

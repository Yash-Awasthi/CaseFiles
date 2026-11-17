// Talk to the local (or remote) D1 the way the rest of the scripts do: through
// wrangler, one statement at a time, JSON out.
//
// Quoting rule: the SQL goes through a shell (on Windows `pnpm` is a .cmd shim,
// so there is no other way), so statements built here never contain a double
// quote. Identifiers are plain table/column names, which is why `SELECT *` and
// `DELETE FROM x` are the forms used.
import { execSync } from 'node:child_process';

export const DB_NAME = 'case-files-db';

export type Target = 'local' | 'remote';

function shuffle(sqlText: string): string {
	if (sqlText.includes('"')) throw new Error('SQL with a double quote cannot be shell-quoted here');
	return JSON.stringify(sqlText);
}

/** Wrangler prints human chatter before the JSON body; take the last JSON value. */
function parseJson(out: string): { results?: Record<string, unknown>[] }[] {
	const start = out.search(/[[{]/);
	if (start < 0) throw new Error(`no JSON in wrangler output:\n${out.slice(0, 400)}`);
	return JSON.parse(out.slice(start));
}

export function query(sqlText: string, target: Target = 'local'): Record<string, unknown>[] {
	const out = execSync(
		`pnpm exec wrangler d1 execute ${DB_NAME} --${target} --json --command ${shuffle(sqlText)}`,
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 },
	);
	return parseJson(out).flatMap((r) => r.results ?? []);
}

/** Run a .sql file: one process for the whole restore instead of one per row. */
export function executeFile(path: string, target: Target = 'local'): void {
	execSync(
		`pnpm exec wrangler d1 execute ${DB_NAME} --${target} --file ${JSON.stringify(path)}`,
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 },
	);
}

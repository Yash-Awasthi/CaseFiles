// Retention sweep (m6.3). Dry-run by default: deletion is irreversible, so the
// scheduled job has to say what it would do before doing it.
//
//   pnpm privacy:purge             → list events past the retention window
//   pnpm privacy:purge --apply     → delete their participant data
//   pnpm privacy:purge --export <slug> --roll <n>  → one participant's data as JSON
//
// Local by default (`--local`); `--remote` targets the deployed database.
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const apply = process.argv.includes('--apply');
const remote = process.argv.includes('--remote');

function query(sql) {
	const dir = mkdtempSync(join(tmpdir(), 'privacy-'));
	const file = join(dir, 'q.sql');
	writeFileSync(file, sql);
	try {
		const out = execSync(
			`pnpm exec wrangler d1 execute case-files-db ${remote ? '--remote' : '--local'} --json --file ${JSON.stringify(file)}`,
			{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
		);
		return JSON.parse(out)[0]?.results ?? [];
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const cutoffExpr = `strftime('%s','now') - ${90 * 86400}`;
const candidates = query(
	`SELECT id, slug FROM events
	 WHERE ended_at IS NOT NULL AND purged_at IS NULL AND keep_data = 0 AND ended_at <= ${cutoffExpr}
	 ORDER BY ended_at ASC;`,
);

if (candidates.length === 0) {
	process.stdout.write('nothing past the retention window\n');
	process.exit(0);
}

process.stdout.write(`${candidates.length} event(s) past 90 days:\n`);
for (const row of candidates) process.stdout.write(`  ${row.slug} (id ${row.id})\n`);

if (!apply) {
	process.stdout.write('\ndry run — re-run with --apply to delete participant data\n');
	process.exit(0);
}

for (const row of candidates) {
	const id = Number(row.id);
	for (const table of ['submission_flags', 'anti_cheat_events', 'hint_usage', 'solves', 'submissions', 'sessions', 'participants']) {
		query(`DELETE FROM ${table} WHERE event_id = ${id};`);
	}
	query(`UPDATE events SET purged_at = unixepoch() WHERE id = ${id};`);
	process.stdout.write(`purged ${row.slug}\n`);
}
process.stdout.write(
	'\nkept: the event row, challenges, audit log, announcements. Deleted: participants and everything keyed to them.\n',
);

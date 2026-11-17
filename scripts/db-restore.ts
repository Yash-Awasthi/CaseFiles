// Restore a dump written by `pnpm db:export` into a local D1, then verify the
// row count of every table matches the file. Refuses an unknown format version
// and refuses to run without --yes unless the database is empty.
//
//   pnpm db:restore backups/x.json --yes
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertDumpShape, buildRestoreSql, orderTables, type Dump } from '../src/lib/db/dump';
import { DB_NAME, executeFile, query } from './lib/d1';

const [file, ...flags] = process.argv.slice(2);
if (!file) {
	console.error('usage: pnpm db:restore <dump.json> [--yes]');
	process.exit(2);
}
const yes = flags.includes('--yes');

const dump = JSON.parse(readFileSync(file, 'utf8')) as Dump;
assertDumpShape(dump);

const before = orderTables(Object.keys(dump.tables)).map((t) => {
	const rows = query(`SELECT COUNT(*) AS n FROM ${t}`);
	return { table: t, rows: Number(rows[0]?.n ?? 0) };
});
const occupied = before.filter((b) => b.rows > 0);
if (occupied.length > 0 && !yes) {
	console.error(
		`refusing to overwrite data: ${occupied.map((b) => `${b.table}=${b.rows}`).join(' ')}\n` +
			'pass --yes if this dump should replace what is in the database.',
	);
	process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'casefiles-restore-'));
const sqlPath = join(dir, 'restore.sql');
writeFileSync(sqlPath, buildRestoreSql(dump));
executeFile(sqlPath);

// The proof that the restore is complete: every table has the row count in the file.
const mismatches = orderTables(Object.keys(dump.tables))
	.map((t) => {
		const rows = query(`SELECT COUNT(*) AS n FROM ${t}`);
		const expected = dump.tables[t].length;
		const actual = Number(rows[0]?.n ?? 0);
		return actual === expected ? null : `${t}: file ${expected}, database ${actual}`;
	})
	.filter(Boolean);

if (mismatches.length > 0) {
	console.error(`restore incomplete (${DB_NAME}):\n  ${mismatches.join('\n  ')}`);
	process.exit(1);
}

console.log(
	`restored ${Object.values(dump.tables).reduce((a, r) => a + r.length, 0)} rows into ${DB_NAME} — every table matches ${file}`,
);

// Export final public standings from local D1 → public/replay/leaderboard.json.
// Run AFTER the event reaches RESULTS_PUBLISHED. Excludes eliminated
// participants, unmasked rolls, deterministic order. Uses wrangler (export-time
// only); the produced JSON is a plain static asset with no live dependency.
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const slug = process.argv[2] ?? 'case-files-dev-2026';

// The slug is interpolated into SQL, so it is validated rather than escaped:
// slugs are lowercase alphanumeric + hyphen by construction (create-event.ts).
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) {
	throw new Error(`invalid event slug: ${JSON.stringify(slug)}`);
}

const sql = `SELECT p.roll_number AS rollNumber, p.score AS scoreMilli,
  (SELECT COUNT(*) FROM solves s WHERE s.participant_id=p.id) AS solveCount
  FROM participants p JOIN events e ON e.id=p.event_id
  WHERE e.slug='${slug}' AND p.status<>'disqualified'
  ORDER BY p.score DESC, p.roll_number ASC;`;

// Through a .sql file, not `--command`. The statement contains single quotes, and
// a shell-quoted `--command` does not survive Git Bash → cmd → wrangler intact on
// Windows (measured: SQLITE_ERROR `unrecognized token "\"` at the first quote).
// A file has no quoting at all, so this works from any shell.
const dir = mkdtempSync(join(tmpdir(), 'replay-export-'));
const sqlPath = join(dir, 'standings.sql');
writeFileSync(sqlPath, sql);

let out;
try {
	out = execSync(
		`pnpm exec wrangler d1 execute case-files-db --local --json --file ${JSON.stringify(sqlPath)}`,
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
	);
} finally {
	rmSync(dir, { recursive: true, force: true });
}

const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results;
const standings = rows.map((r, i) => ({
	rank: i + 1,
	rollNumber: r.rollNumber,
	scoreMilli: r.scoreMilli,
	score: r.scoreMilli / 1000,
	solveCount: r.solveCount,
}));
writeFileSync('public/replay/leaderboard.json', JSON.stringify({ generatedFrom: slug, standings }, null, 2));
console.log(`Wrote ${standings.length} standings to public/replay/leaderboard.json`);

// Export final public standings from local D1 → public/replay/leaderboard.json.
// Run AFTER the event reaches RESULTS_PUBLISHED (or ARCHIVED).
//
//   pnpm replay:export                        # the dev event
//   pnpm replay:export case-files-2026        # any finished event slug
//
// Uses wrangler (export-time only); the JSON it writes is a plain static asset
// with no live dependency. The state gate and row mapping live in
// src/lib/replay/export.ts so they are unit-tested without a database.
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertFinished, assertSlug, standingsFromRows, type StandingRow } from '../src/lib/replay/export.ts';

const slug = process.argv[2] ?? 'case-files-dev-2026';
assertSlug(slug);

// Two result sets in one file: the state gate, then the standings.
const sql = [
	`SELECT slug AS slug, state AS state FROM events WHERE slug='${slug}';`,
	`SELECT p.roll_number AS rollNumber, p.score AS scoreMilli,
  (SELECT COUNT(*) FROM solves s WHERE s.participant_id=p.id) AS solveCount
  FROM participants p JOIN events e ON e.id=p.event_id
  WHERE e.slug='${slug}' AND p.status<>'disqualified'
  ORDER BY p.score DESC, p.roll_number ASC;`,
].join('\n');

// Through a .sql file, not `--command`. The statement contains single quotes, and
// a shell-quoted `--command` does not survive Git Bash → cmd → wrangler intact on
// Windows (measured: SQLITE_ERROR `unrecognized token "\"` at the first quote).
// A file has no quoting at all, so this works from any shell.
const dir = mkdtempSync(join(tmpdir(), 'replay-export-'));
const sqlPath = join(dir, 'standings.sql');
writeFileSync(sqlPath, sql);

let out: string;
try {
	out = execSync(
		`pnpm exec wrangler d1 execute case-files-db --local --json --file ${JSON.stringify(sqlPath)}`,
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
	);
} finally {
	rmSync(dir, { recursive: true, force: true });
}

const results = JSON.parse(out.slice(out.indexOf('['))) as Array<{ results: Array<Record<string, unknown>> }>;
const event = results[0]?.results?.[0] as { slug: string; state: string } | undefined;
if (!event) throw new Error(`no event with slug ${JSON.stringify(slug)} in the local database`);
assertFinished(slug, event.state);

const standings = standingsFromRows(results[1].results as unknown as StandingRow[]);
writeFileSync(
	'public/replay/leaderboard.json',
	JSON.stringify({ generatedFrom: slug, state: event.state, standings }, null, 2),
);
console.log(
	`Wrote ${standings.length} standings from ${slug} (${event.state}) to public/replay/leaderboard.json`,
);

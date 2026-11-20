// Private post-event export (m4.5): participants, scores, solves and timing.
//
// Written OUTSIDE the repository on purpose. This is the only artefact in the
// project that contains roll numbers joined to scores and timings, and the rule
// is that it never lands in a commit — so the default destination is the OS temp
// directory and a path inside the repo is refused, not warned about.
//
// Usage:
//   node scripts/report-export.mjs [slug]
//   CASEFILES_EXPORT_DIR=~/casefiles-private node scripts/report-export.mjs
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

/**
 * Where the CSV may be written. Pure and exported so the refusal is tested
 * (`tests/unit/report-export.test.ts`) rather than trusted.
 */
export function resolveExportDir(env, repoRoot, cwd = repoRoot) {
	const raw = env.CASEFILES_EXPORT_DIR?.trim();
	const target = raw
		? resolve(cwd, raw.replace(/^~(?=$|[/\\])/, homedir()))
		: join(tmpdir(), 'casefiles-exports');
	const rel = relative(resolve(repoRoot), target);
	const inside = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
	if (inside) {
		throw new Error(
			`refusing to export inside the repository (${target}); set CASEFILES_EXPORT_DIR to a path outside ${repoRoot}`,
		);
	}
	return target;
}

function csvCell(value) {
	const text = value === null || value === undefined ? '' : String(value);
	return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One flat row per participant with their solves folded in — what a spreadsheet wants. */
export function buildCsv(rows) {
	const header = ['roll_number', 'status', 'score_milli', 'solved_slots', 'solve_count', 'first_solve_at', 'last_solve_at'];
	const lines = [header.join(',')];
	for (const row of rows) {
		lines.push(
			[
				row.rollNumber,
				row.status,
				row.score,
				row.solvedSlots ?? '',
				row.solveCount,
				row.firstSolveAt ?? '',
				row.lastSolveAt ?? '',
			]
				.map(csvCell)
				.join(','),
		);
	}
	return `${lines.join('\n')}\n`;
}

const SQL = (slug) => `SELECT p.roll_number AS rollNumber, p.status AS status, p.score AS score,
  (SELECT COUNT(*) FROM solves s WHERE s.participant_id = p.id) AS solveCount,
  (SELECT group_concat(c.slot) FROM solves s JOIN challenges c ON c.id = s.challenge_id WHERE s.participant_id = p.id) AS solvedSlots,
  (SELECT datetime(MIN(s.solved_at), 'unixepoch') FROM solves s WHERE s.participant_id = p.id) AS firstSolveAt,
  (SELECT datetime(MAX(s.solved_at), 'unixepoch') FROM solves s WHERE s.participant_id = p.id) AS lastSolveAt
  FROM participants p JOIN events e ON e.id = p.event_id
  WHERE e.slug = '${slug}'
  ORDER BY p.roll_number ASC;`;

function query(sql) {
	const dir = mkdtempSync(join(tmpdir(), 'casefiles-export-'));
	const file = join(dir, 'report.sql');
	writeFileSync(file, sql);
	try {
		const out = execSync(`pnpm exec wrangler d1 execute case-files-db --local --json --file ${JSON.stringify(file)}`, {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		const parsed = JSON.parse(out);
		return parsed[0]?.results ?? [];
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

if (process.argv[1]?.endsWith('report-export.mjs')) {
	const slug = process.argv[2] ?? 'case-files-dev-2026';
	if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) throw new Error(`invalid event slug: ${JSON.stringify(slug)}`);

	const repoRoot = resolve(import.meta.dirname, '..');
	const dir = resolveExportDir(process.env, repoRoot);
	mkdirSync(dir, { recursive: true });
	const target = join(dir, `${slug}-report.csv`);
	writeFileSync(target, buildCsv(query(SQL(slug))));
	process.stdout.write(`wrote ${target} (outside the repository)\n`);
}

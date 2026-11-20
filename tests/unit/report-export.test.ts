/**
 * Private export guard (m4.5). The export contains roll numbers joined to scores
 * and timings, so the one property that matters is that it cannot be written
 * inside the repository — where a `git add .` would commit it.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCsv, resolveExportDir } from '../../scripts/report-export.mjs';

const REPO = join(__dirname, '..', '..');

describe('private report export', () => {
	it('defaults outside the repository', () => {
		const dir = resolveExportDir({}, REPO);
		expect(dir).not.toContain('CaseFiles');
	});

	it('refuses an explicit path inside the repository', () => {
		for (const bad of ['.', 'exports', './tmp', REPO]) {
			expect(() => resolveExportDir({ CASEFILES_EXPORT_DIR: bad }, REPO, REPO)).toThrow(/refusing to export inside the repository/);
		}
	});

	it('accepts an external path, expanding ~', () => {
		expect(() => resolveExportDir({ CASEFILES_EXPORT_DIR: join(REPO, '..', 'private-exports') }, REPO)).not.toThrow();
		expect(resolveExportDir({ CASEFILES_EXPORT_DIR: '~/casefiles-private' }, REPO)).toMatch(/casefiles-private$/);
	});

	it('quotes CSV fields and emits one row per participant', () => {
		const csv = buildCsv([
			{ rollNumber: 25115040, status: 'active', score: 123456, solvedSlots: '1,2,3', solveCount: 3, firstSolveAt: '2026-07-08 10:01:00', lastSolveAt: null },
		]);
		const [header, row] = csv.trim().split('\n');
		expect(header).toBe('roll_number,status,score_milli,solved_slots,solve_count,first_solve_at,last_solve_at');
		expect(row).toBe('25115040,active,123456,"1,2,3",3,2026-07-08 10:01:00,');
	});

	it('is not tracked by git and is covered by an ignore rule if pointed into the repo', () => {
		// Belt and braces: the script refuses repo paths, and the ignore file names the
		// directory anyway for anyone who works around the script.
		const ignored = readFileSync(join(REPO, '.gitignore'), 'utf8');
		expect(ignored).toMatch(/^exports\/$/m);
		const tracked = execFileSync('git', ['ls-files', '--', 'exports'], { cwd: REPO, encoding: 'utf8' }).trim();
		expect(tracked).toBe('');
	});
});

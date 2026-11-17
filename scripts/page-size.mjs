#!/usr/bin/env node
/**
 * Page/component size gate (m1.4).
 *
 * A single route that grows without limit is a design failure: it makes every
 * challenge depend on every other challenge's markup. This script measures the
 * size of every `.astro` page and component and fails when one exceeds the
 * budget (25 KB) and is not grandfathered in `docs/PAGE-SIZES.json`.
 *
 * The baseline is a ratchet, not an excuse: a grandfathered file may only
 * shrink. When a file falls under the budget the baseline entry must be deleted
 * (the `stale` list reports it), so the exception cannot outlive the problem.
 *
 * Usage:
 *   node scripts/page-size.mjs                 # report
 *   node scripts/page-size.mjs --check         # exit 1 on a violation
 *   node scripts/page-size.mjs --json          # machine-readable
 *   node scripts/page-size.mjs --write-baseline  # record current offenders
 */
import fs from 'node:fs';
import path from 'node:path';

export const BUDGET_BYTES = 25_600; // 25 KB, the stated ceiling
export const BASELINE_PATH = 'docs/PAGE-SIZES.json';
export const SCAN_DIRS = ['src/pages', 'src/components', 'src/layouts'];

/** Every `.astro` file under the scan dirs, as repo-relative posix paths. */
export function listAstroFiles(root, dirs = SCAN_DIRS) {
	const out = [];
	const walk = (dir) => {
		let entries;
		try {
			entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const rel = `${dir}/${entry.name}`;
			if (entry.isDirectory()) walk(rel);
			else if (entry.name.endsWith('.astro')) out.push(rel);
		}
	};
	for (const dir of dirs) walk(dir);
	return out.sort();
}

/**
 * Compare measured sizes against the budget and the grandfather baseline.
 * Pure: no filesystem access, so it is unit-testable.
 *
 * @param {{file: string, bytes: number}[]} files
 * @param {number} budget
 * @param {Record<string, number>} baseline
 */
export function classify(files, budget, baseline = {}) {
	const violations = [];
	const stale = [];
	const grandfathered = [];
	for (const f of files) {
		const known = baseline[f.file];
		if (f.bytes > budget) {
			if (known === undefined) {
				violations.push({ ...f, reason: 'over budget and not grandfathered' });
			} else if (f.bytes > known) {
				violations.push({ ...f, baseline: known, reason: `grew past its ${known}-byte baseline` });
			} else {
				grandfathered.push({ ...f, baseline: known });
			}
		} else if (known !== undefined) {
			stale.push({ file: f.file, baseline: known, bytes: f.bytes });
		}
	}
	return { violations, stale, grandfathered };
}

function main(argv) {
	const root = process.cwd();
	const files = listAstroFiles(root).map((file) => ({ file, bytes: fs.statSync(path.join(root, file)).size }));
	const baseline = fs.existsSync(path.join(root, BASELINE_PATH))
		? JSON.parse(fs.readFileSync(path.join(root, BASELINE_PATH), 'utf8'))
		: {};

	if (argv.includes('--write-baseline')) {
		const next = {};
		for (const f of files) if (f.bytes > BUDGET_BYTES) next[f.file] = f.bytes;
		fs.mkdirSync(path.dirname(path.join(root, BASELINE_PATH)), { recursive: true });
		fs.writeFileSync(path.join(root, BASELINE_PATH), `${JSON.stringify(next, null, '\t')}\n`);
		console.log(`wrote ${BASELINE_PATH} with ${Object.keys(next).length} grandfathered file(s)`);
		return 0;
	}

	const result = classify(files, BUDGET_BYTES, baseline);

	if (argv.includes('--json')) {
		console.log(JSON.stringify({ budget: BUDGET_BYTES, files, ...result }, null, 2));
		return argv.includes('--check') && result.violations.length > 0 ? 1 : 0;
	}

	const over = files.filter((f) => f.bytes > BUDGET_BYTES).length;
	console.log(`page sizes: ${files.length} files, budget ${BUDGET_BYTES} B, ${over} over budget`);
	for (const f of [...files].sort((a, b) => b.bytes - a.bytes)) {
		if (f.bytes <= BUDGET_BYTES) break;
		console.log(`  ${(f.bytes / 1024).toFixed(1).padStart(7)} KB  ${f.file}`);
	}
	for (const v of result.violations) console.log(`VIOLATION ${v.file}: ${v.reason}`);
	for (const s of result.stale) {
		console.log(`STALE ${s.file}: under budget (${s.bytes} B) but still grandfathered — delete its ${BASELINE_PATH} entry`);
	}
	return argv.includes('--check') && result.violations.length > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('page-size.mjs')) {
	process.exit(main(process.argv.slice(2)));
}

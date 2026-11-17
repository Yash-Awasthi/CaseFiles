// Coverage floor (m2.1.1). Runs the unit project with coverage over src/lib and
// fails when any metric drops below the recorded floor.
//
//   node scripts/coverage-gate.mjs            check against docs/COVERAGE-BASELINE.json
//   node scripts/coverage-gate.mjs --update   record the measured values (raise only)
//
// Only the unit project is measured: the workers project runs inside workerd via
// @cloudflare/vitest-plugin, and v8 instrumentation there aborts with
// "Values are not strictly equal: __vitest_stopV8Coverage" (14 unhandled errors,
// measured). Those tests still gate CI through `pnpm test`; they just do not
// contribute to this number, which is why the floor is what it is.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASELINE = 'docs/COVERAGE-BASELINE.json';
const SUMMARY = 'coverage/coverage-summary.json';
const update = process.argv.includes('--update');
const bin = (name) => join('node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

execSync(
	`"${bin('vitest')}" run --project=unit --coverage --coverage.reporter=json-summary --coverage.reporter=text-summary --coverage.include=src/lib/**`,
	{ stdio: ['ignore', 'inherit', 'inherit'], maxBuffer: 64 * 1024 * 1024 },
);

const summary = JSON.parse(readFileSync(SUMMARY, 'utf8'));
const total = summary.total;
const metrics = ['statements', 'branches', 'functions', 'lines'];
const measured = Object.fromEntries(metrics.map((m) => [m, total[m].pct]));

if (update) {
	const before = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;
	if (before?.floor) {
		const dropped = metrics.filter((m) => measured[m] < before.floor[m]);
		if (dropped.length > 0) {
			console.error(
				`refusing to lower the floor: ${dropped.map((m) => `${m} ${before.floor[m]} → ${measured[m]}`).join(', ')}`,
			);
			process.exit(1);
		}
	}
	writeFileSync(
		BASELINE,
		`${JSON.stringify(
			{
				note: 'Coverage floor for `vitest --project=unit --coverage --coverage.include=src/lib/**`. --check fails below it; --update may only raise it.',
				measuredAt: new Date().toISOString(),
				scope: 'src/lib/** (unit project only; workerd tests cannot be instrumented)',
				floor: measured,
			},
			null,
			2,
		)}\n`,
	);
	console.log(`${BASELINE} updated: ${JSON.stringify(measured)}`);
	process.exit(0);
}

if (!existsSync(BASELINE)) {
	console.error(`no ${BASELINE}: run \`node scripts/coverage-gate.mjs --update\` once.`);
	process.exit(1);
}
const floor = JSON.parse(readFileSync(BASELINE, 'utf8')).floor;
const below = metrics.filter((m) => measured[m] + 1e-9 < floor[m]);
if (below.length > 0) {
	console.error(
		`coverage below floor:\n  ${below.map((m) => `${m}: floor ${floor[m]}%, measured ${measured[m]}%`).join('\n  ')}`,
	);
	process.exit(1);
}
console.log(`coverage ok: ${metrics.map((m) => `${m} ${measured[m]}% (floor ${floor[m]}%)`).join(', ')}`);

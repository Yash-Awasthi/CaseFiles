// Lint ratchet: Biome may not get worse than the recorded baseline.
//
//   node scripts/lint-ratchet.mjs --check     (CI: exit 1 on any increase)
//   node scripts/lint-ratchet.mjs --update    (lower the baseline, never raise it)
//   node scripts/lint-ratchet.mjs --update --force
//   node scripts/lint-ratchet.mjs --json      (what the check sees)
//
// Why a ratchet and not "clean from day one": adopting a linter on a live project
// yields hundreds of existing warnings. Fixing them all before the next event is
// a refactor with its own risk, so the first run records the count and every later
// run must stay at or below it. The count only moves down.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASELINE = 'docs/LINT-BASELINE.json';
const argv = process.argv.slice(2);
const update = argv.includes('--update');
const force = argv.includes('--force');
const asJson = argv.includes('--json');
const check = argv.includes('--check') || (!update && !asJson);

function measure() {
	// The local binary, not `pnpm exec`: this runs from a plain `node` in CI too,
	// where the pnpm shim may not be on PATH for cmd.exe.
	const biome = join('node_modules', '.bin', process.platform === 'win32' ? 'biome.cmd' : 'biome');
	const out = execSync(`"${biome}" lint --reporter=json .`, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		maxBuffer: 64 * 1024 * 1024,
	});
	const report = JSON.parse(out.slice(out.indexOf('{')));
	const rules = {};
	const severity = { error: 0, warning: 0, info: 0 };
	for (const d of report.diagnostics) {
		const key = d.category;
		rules[key] = (rules[key] ?? 0) + 1;
		if (d.severity in severity) severity[d.severity] += 1;
	}
	// The summary is the authority on file count; the diagnostics carry severity.
	return { rules, severity, files: report.summary.changed + report.summary.unchanged };
}

const now = measure();
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;

if (asJson) {
	console.log(JSON.stringify({ now, baseline }, null, 2));
	process.exit(0);
}

if (update) {
	if (baseline && !force) {
		const worse = Object.entries(now.rules).filter(([k, v]) => v > (baseline.rules[k] ?? 0));
		const newRules = Object.keys(now.rules).filter((k) => !(k in baseline.rules));
		if (worse.length > 0 || newRules.length > 0) {
			console.error(
				`refusing to raise the baseline:\n  ${[
					...worse.map(([k, v]) => `${k}: ${baseline.rules[k] ?? 0} → ${v}`),
					...newRules.map((k) => `${k}: new rule, ${now.rules[k]} hit(s)`),
				].join('\n  ')}\nfix the code, or pass --force if the rule is genuinely new work.`,
			);
			process.exit(1);
		}
	}
	writeFileSync(
		BASELINE,
		JSON.stringify(
			{
				note: 'Biome lint diagnostics allowed today. --check fails on any increase; --update may only lower these numbers.',
				generatedAt: new Date().toISOString(),
				files: now.files,
				severity: now.severity,
				rules: Object.fromEntries(Object.entries(now.rules).sort(([a], [b]) => a.localeCompare(b))),
			},
			null,
			2,
		) + '\n',
	);
	console.log(`${BASELINE} updated: ${now.files} files, ${JSON.stringify(now.severity)}`);
	process.exit(0);
}

if (!baseline) {
	console.error(`no ${BASELINE}: run the lint tool once, then \`node scripts/lint-ratchet.mjs --update\`.`);
	process.exit(1);
}

const problems = [];
for (const [rule, count] of Object.entries(now.rules)) {
	const allowed = baseline.rules[rule] ?? 0;
	if (count > allowed) problems.push(`${rule}: ${allowed} allowed, ${count} found`);
}
for (const rule of Object.keys(baseline.rules)) {
	if (!(rule in now.rules) && baseline.rules[rule] > 0) {
		// Fixed: fine, the next --update records the lower number.
	}
}
if (now.severity.error > (baseline.severity.error ?? 0)) {
	problems.push(`errors: ${baseline.severity.error} allowed, ${now.severity.error} found`);
}

if (check && problems.length > 0) {
	console.error(`lint ratchet failed (${now.files} files scanned):\n  ${problems.join('\n  ')}`);
	console.error('\nfix the new findings, or lower the baseline with `node scripts/lint-ratchet.mjs --update` after a fix.');
	process.exit(1);
}

const fixed = Object.entries(baseline.rules)
	.filter(([k, v]) => (now.rules[k] ?? 0) < v)
	.map(([k, v]) => `${k}: ${v} → ${now.rules[k] ?? 0}`);
console.log(
	`lint ratchet ok — ${now.files} files, ${now.severity.error} errors, ${now.severity.warning} warnings` +
		(fixed.length ? `\n  lower than baseline: ${fixed.join(', ')} (run --update to record it)` : ''),
);

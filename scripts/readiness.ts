/**
 * Readiness table: `pnpm readiness`.
 *
 * Lists every readiness check against the evidence committed under
 * `ops/readiness/<id>.json`. Evidence is a human artefact checked into git; this
 * script never writes it. `--strict` is the event gate: it exits 1 when any check
 * is missing or failing, and also when no checks are loaded, because an empty
 * table proves nothing.
 *
 *   --strict     exit 1 unless every check passes
 *   --json       one JSON object on stdout
 *   --only <id>  evaluate a single check
 */
import { join } from 'node:path';
import { loadChecks, runCheck, sortOutcomes, summarise } from './lib/readiness/harness';

const argv = process.argv.slice(2);
const strict = argv.includes('--strict');
const json = argv.includes('--json');
const onlyIndex = argv.indexOf('--only');
const only = onlyIndex >= 0 ? argv[onlyIndex + 1] : undefined;

const root = process.cwd();
const checks = await loadChecks(join(root, 'scripts/lib/readiness/checks'), only);

if (only !== undefined && checks.length === 0) {
	console.error(`unknown check: ${only}`);
	process.exit(2);
}

const outcomes = sortOutcomes(checks.map((check) => runCheck(check, root)));
const totals = summarise(outcomes);
const failing = outcomes.filter((outcome) => outcome.level !== 'pass').length;
const ready = outcomes.length > 0 && failing === 0;

if (json) {
	console.log(
		JSON.stringify({
			rows: totals.rows,
			pass: totals.pass,
			fail: totals.fail,
			missing: totals.missing,
			outcomes: outcomes.map((outcome) => ({
				id: outcome.id,
				rows: outcome.rows,
				level: outcome.level,
				detail: outcome.detail,
				problems: outcome.problems,
				evidence: outcome.evidence,
				needs: outcome.needs,
			})),
		}),
	);
} else {
	console.log(`CaseFiles readiness: ${totals.rows} rows`);
	for (const outcome of outcomes) {
		const detail =
			outcome.detail.length > 110 ? `${outcome.detail.slice(0, 110)}...` : outcome.detail;
		const line = `  ${outcome.level.toUpperCase().padEnd(8)} ${outcome.rows.join('/').padEnd(6)} ${outcome.id.padEnd(18)} ${detail}`;
		console.log(line);
	}
	console.log(
		`summary: ${totals.pass} pass, ${totals.fail} fail, ${totals.missing} missing`,
	);
	if (outcomes.length === 0) {
		console.log('readiness: NOT READY (no checks loaded)');
	} else if (ready) {
		console.log('readiness: READY (all checks pass)');
	} else {
		console.log(`readiness: NOT READY (${failing} check${failing === 1 ? '' : 's'} missing or failing)`);
	}
}

if (strict && !ready) process.exit(1);

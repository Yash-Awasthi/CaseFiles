// Build-size gate (m2.1.2). Records the bytes the build actually emits and fails
// when the artifact grows more than 10% over the recorded base.
//
//   node scripts/build-size.mjs --check    (CI: exit 1 on >10% growth)
//   node scripts/build-size.mjs --update   (re-record the base, raise only in bulk)
//
// Why a ratio and not a byte budget: a page can legitimately grow when a slot
// gains a widget, so a fixed ceiling would either be uselessly high or fail on
// every honest change. What must never happen silently is a *step change* — a
// dependency pulled into the client bundle, an artifact cached twice, a source
// map shipped by accident. 10% absorbs ordinary editing and catches all of those.
//
// Measured per directory, not per file: file names are content-hashed, so a file
// rename is not growth, and a single file shrinking to nothing must still move
// the number it belongs to.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASELINE = 'docs/BUILD-SIZES.json';
const DIST = 'dist';
const TOLERANCE = 0.1;
const argv = process.argv.slice(2);
const update = argv.includes('--update');
const asJson = argv.includes('--json');

/** Total bytes under one path, counting files only. */
function bytesUnder(path) {
	let total = 0;
	for (const entry of readdirSync(path, { withFileTypes: true })) {
		const child = join(path, entry.name);
		total += entry.isDirectory() ? bytesUnder(child) : statSync(child).size;
	}
	return total;
}

if (!existsSync(DIST)) {
	console.error(`${DIST}/ is missing: run \`pnpm build\` first.`);
	process.exit(1);
}

// Every top-level entry of dist, plus the whole tree: a file added beside
// client/ and server/ must show up somewhere rather than hiding in the total only.
const sections = {};
for (const entry of readdirSync(DIST, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
	const path = join(DIST, entry.name);
	sections[entry.name] = entry.isDirectory() ? bytesUnder(path) : statSync(path).size;
}
const measured = { total: bytesUnder(DIST), sections };

const fmt = (n) => `${(n / 1024).toFixed(1)} KiB`;

if (asJson) {
	console.log(JSON.stringify(measured, null, 2));
	process.exit(0);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;

if (update) {
	// Recording may only raise the base when told to; a shrink is always fine and
	// is recorded so the next growth has to fight for its bytes from the new floor.
	const grew = baseline
		? Object.entries(measured.sections).filter(([k, v]) => v > (baseline.sections[k] ?? 0) * (1 + TOLERANCE))
		: [];
	if (grew.length > 0 && !argv.includes('--force')) {
		console.error(
			`refusing to raise the base by more than ${TOLERANCE * 100}%:\n  ${grew
				.map(([k, v]) => `${k}: ${fmt(baseline.sections[k] ?? 0)} → ${fmt(v)}`)
				.join('\n  ')}\npass --force if the growth is intended and reviewed.`,
		);
		process.exit(1);
	}
	writeFileSync(
		BASELINE,
		`${JSON.stringify(
			{
				note: 'Measured bytes of dist/. --check fails when a section grows more than 10% over `base`; --update may only raise a section with --force.',
				measuredAt: new Date().toISOString(),
				tolerance: TOLERANCE,
				base: measured,
			},
			null,
			2,
		)}\n`,
	);
	console.log(`${BASELINE} updated: ${fmt(measured.total)} total`);
	process.exit(0);
}

if (!baseline) {
	console.error(`no ${BASELINE}: run \`node scripts/build-size.mjs --update --force\` once after a reviewed build.`);
	process.exit(1);
}

const problems = [];
for (const [section, bytes] of Object.entries(measured.sections)) {
	const base = baseline.base.sections[section];
	if (base === undefined) {
		problems.push(`${section}: new artifact, ${fmt(bytes)} with no recorded base`);
		continue;
	}
	const ceiling = base * (1 + TOLERANCE);
	if (bytes > ceiling) {
		const pct = (((bytes - base) / base) * 100).toFixed(1);
		problems.push(`${section}: ${fmt(base)} → ${fmt(bytes)} (+${pct}%, ceiling ${fmt(ceiling)})`);
	}
}

if (problems.length > 0) {
	console.error(`build size grew past the ${TOLERANCE * 100}% budget:\n  ${problems.join('\n  ')}`);
	console.error('\nfind what was added (a client import is the usual cause), or record it with --update after a review.');
	process.exit(1);
}

const deltas = Object.entries(measured.sections)
	.filter(([k, v]) => (baseline.base.sections[k] ?? v) !== v)
	.map(([k, v]) => `${k}: ${fmt(baseline.base.sections[k] ?? 0)} → ${fmt(v)}`);
console.log(
	`build size ok — ${fmt(measured.total)} total, ${Object.keys(measured.sections).length} sections` +
		(deltas.length ? `\n  changed: ${deltas.join(', ')}` : ''),
);

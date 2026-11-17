// Dependency audit gate (m2.2).
//
//   node scripts/audit-deps.mjs            (CI: exit 1 on an unallowlisted advisory)
//   node scripts/audit-deps.mjs --json     (print the findings and the allowlist)
//
// The allowlist is keyed by PACKAGE and lists the advisory ids accepted for it.
// That is deliberately tighter than allowlisting ids alone: a *new* advisory on an
// already-accepted package still fails, which is the case that matters — a package
// stays in the tree for a reason, but it does not get a blank cheque.
//
// Every entry carries a reason and an expiry date. An expired entry is a failure,
// not a warning: an allowlist nobody revisits is how an unpatched transitive
// dependency survives a year of green builds.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWLIST = 'docs/AUDIT-ALLOWLIST.json';

/**
 * pnpm is the package manager, not a dependency of this project, so it is not
 * always in node_modules/.bin. Candidates are probed in order because the runner
 * differs: a pnpm-managed install has the shim, CI has pnpm on PATH, and a bare
 * `node` on a developer machine may only have `npx` (no corepack). The pinned
 * version comes from packageManager so the audit runs against the real resolver.
 */
function resolvePnpm() {
	const local = join('node_modules', '.bin', process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
	const pinned = JSON.parse(readFileSync('package.json', 'utf8')).packageManager?.split('@')[1] ?? 'latest';
	const candidates = [existsSync(local) ? `"${local}"` : null, 'pnpm', `npx pnpm@${pinned}`].filter(Boolean);
	for (const candidate of candidates) {
		try {
			execSync(`${candidate} --version`, { stdio: 'ignore' });
			return candidate;
		} catch {
			// try the next one
		}
	}
	throw new Error('no pnpm found: tried node_modules/.bin, PATH and npx (m2.2 dependency audit)');
}

function audit() {
	const pnpm = resolvePnpm();
	try {
		return execSync(`${pnpm} audit --prod --json`, {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			maxBuffer: 64 * 1024 * 1024,
		});
	} catch (err) {
		// pnpm exits non-zero when it *finds* advisories, and writes the JSON to
		// stdout either way. A failure with no JSON is a real failure (offline, no
		// registry) and must not be mistaken for "clean".
		if (typeof err.stdout === 'string' && err.stdout.trimStart().startsWith('{')) return err.stdout;
		throw new Error(`pnpm audit could not run: ${String(err.stderr ?? err.message).slice(0, 500)}`);
	}
}

const report = JSON.parse(audit());
const advisories = Object.values(report.advisories ?? {});
const findings = advisories.map((a) => ({
	id: a.github_advisory_id ?? String(a.id),
	numericId: a.id,
	package: a.module_name,
	severity: a.severity,
	title: a.title,
	url: a.url,
	paths: [...new Set((a.findings ?? []).flatMap((f) => f.paths ?? []))],
}));

const allowlist = existsSync(ALLOWLIST) ? JSON.parse(readFileSync(ALLOWLIST, 'utf8')) : { packages: {} };

if (process.argv.includes('--json')) {
	console.log(JSON.stringify({ findings, allowlist }, null, 2));
	process.exit(0);
}

const today = new Date().toISOString().slice(0, 10);
const problems = [];

for (const finding of findings) {
	const entry = allowlist.packages?.[finding.package];
	if (!entry) {
		problems.push(`${finding.package} ${finding.id} (${finding.severity}): not allowlisted — ${finding.title}`);
		continue;
	}
	if (!entry.ids.includes(finding.id)) {
		problems.push(`${finding.package} ${finding.id} (${finding.severity}): new advisory on an allowlisted package — ${finding.title}`);
		continue;
	}
	if (entry.expires < today) {
		problems.push(`${finding.package} ${finding.id}: allowlist entry expired on ${entry.expires} — ${entry.reason}`);
	}
	if (typeof entry.reason !== 'string' || entry.reason.length < 20) {
		problems.push(`${finding.package} ${finding.id}: allowlist entry has no usable reason`);
	}
}

// An entry for an advisory that no longer exists is stale documentation: drop it,
// do not leave it behind pretending the risk is still tracked.
for (const [pkg, entry] of Object.entries(allowlist.packages ?? {})) {
	const live = new Set(findings.filter((f) => f.package === pkg).map((f) => f.id));
	const gone = entry.ids.filter((id) => !live.has(id));
	if (gone.length > 0) {
		console.log(`note: ${pkg} no longer reports ${gone.join(', ')} — remove it from ${ALLOWLIST}`);
	}
	if (live.size === 0 && entry.ids.length > 0) {
		console.log(`note: ${pkg} has no advisories left — remove the entry from ${ALLOWLIST}`);
	}
}

if (problems.length > 0) {
	console.error(`dependency audit failed — ${findings.length} advisories, ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
	console.error(`\nfix by upgrading, or record a decision in ${ALLOWLIST} with a reason and a review date.`);
	process.exit(1);
}

const bySeverity = new Map();
for (const finding of findings) bySeverity.set(finding.severity, (bySeverity.get(finding.severity) ?? 0) + 1);
const severityText = [...bySeverity].map(([severity, count]) => `${count} ${severity}`).join(', ');
console.log(
	`dependency audit ok — ${findings.length} advisory(s) across ${new Set(findings.map((f) => f.package)).size} package(s), all allowlisted` +
		` (${severityText || 'none'})`,
);

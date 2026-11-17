// Credential-file hygiene (m2.2). Two separate claims, both cheap to check:
//
//   1. the files that hold credentials are ignored, so a rushed `git add -A`
//      cannot stage them, and
//   2. they were never committed, in any branch or tag, so the history is clean.
//
// `git check-ignore` alone proves (1) and says nothing about (2); a file added
// with `git add -f` is both ignored and committed. The history walk is the only
// check that catches that, and it is the one that matters once a repo is public.
//
//   node scripts/check-gitignore.mjs
import { execSync } from 'node:child_process';

/** Paths whose whole point is that they are never in the repository. */
const SECRET_PATHS = ['.dev.vars', 'events/case-files-dev-2026/access-codes.csv', 'backups/dump.json'];

const git = (cmd) => execSync(`git ${cmd}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 });
const problems = [];

// (1) ignored today
for (const path of SECRET_PATHS) {
	try {
		git(`check-ignore -q -- ${JSON.stringify(path)}`);
	} catch {
		problems.push(`${path} is not gitignored — a plain \`git add -A\` would stage it`);
	}
}

// (2) absent from every commit, in every ref. `git log --all` covers branches and
// tags; `--diff-filter=A` would only see additions, so the full name list is used
// to catch a file that was added, removed and re-added.
const committed = new Set();
for (const line of git('log --all --name-only --pretty=format:').split('\n')) {
	if (line.trim().length > 0) committed.add(line.trim());
}
for (const path of SECRET_PATHS) {
	if (committed.has(path)) problems.push(`${path} appears in git history — it must be rotated and purged, not just ignored`);
}
// A directory commit of the whole event tree lands as `events/<slug>/...` paths
// even when the exact file name above is absent.
for (const path of committed) {
	if (/^events\/.+\/access-codes\.csv$/.test(path)) problems.push(`${path} appears in git history — every event access-code file must be purged`);
	if (/^backups\//.test(path)) problems.push(`${path} appears in git history — database dumps carry participant data`);
}
// Tracked-but-ignored files (the `git add -f` case, still present in the index).
const tracked = git('ls-files')
	.split('\n')
	.map((l) => l.trim())
	.filter((l) => SECRET_PATHS.includes(l) || /^backups\//.test(l));
for (const path of tracked) problems.push(`${path} is tracked in the index`);

if (problems.length > 0) {
	console.error(`credential hygiene failed:\n  ${problems.join('\n  ')}`);
	process.exit(1);
}

console.log(
	`credential hygiene ok — ${SECRET_PATHS.length} paths ignored, absent from ${committed.size} committed paths in every ref`,
);

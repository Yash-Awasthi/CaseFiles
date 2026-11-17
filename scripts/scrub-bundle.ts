// Secret and answer scrub of the built client bundle (m2.2).
//
//   pnpm check:bundle        (CI: exit 1 on any hit)
//   pnpm check:bundle --list (print what is scanned, do not fail)
//
// Why the client bundle only: `dist/server` is the Workers script, which by design
// contains the code that derives answers. The client bundle is what a player can
// download with devtools, so a secret name, a live secret value, an answer string
// or an ownership map there is a defect no other gate would notice — the unit
// tests exercise the code paths, and the page-size gate only measures bytes.
//
// The answers are not a static list: they are regenerated here for one synthetic
// participant, so a slot that later hardcodes its answer (as several already do)
// is covered without editing this file.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { generateChallengeForParticipant } from '../src/lib/challenges/engine';
import { TOTAL_SLOTS } from '../src/lib/challenges/registry';

const CLIENT = 'dist/client';
const EVENT = { slug: 'case-files-dev-2026', secretVersion: 'v1' };
/** 1..116 is the real roster size (README: at most 195 participants). */
const ROSTER = Array.from({ length: 116 }, (_, i) => i + 1);
/** Names that must never reach the browser, whatever their value. */
const FORBIDDEN_NAMES = [
	'EVENT_SECRET',
	'ADMIN_SECRET',
	'RATE_LIMIT_SECRET',
	'SECRET_VERSION_BINDINGS',
	'attributionAnswer',
	'ownershipMap',
];
/** Text files only: a binary that happens to contain a byte sequence is noise. */
const TEXT = /\.(?:js|mjs|cjs|css|html|json|txt|webmanifest|map|svg|astro)$/i;

const listOnly = process.argv.includes('--list');

function walk(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const child = join(dir, entry.name);
		return entry.isDirectory() ? walk(child) : [child];
	});
}

if (!existsSync(CLIENT)) {
	console.error(`${CLIENT}/ is missing: run \`pnpm build\` first.`);
	process.exit(1);
}

// Generated answers for one participant. The env is deliberately fake: the values
// only have to be long enough to derive a key, and nothing is written anywhere.
const env = { EVENT_SECRET: 'scrub-bundle-not-a-secret-'.padEnd(64, '0') };
const answers: { slot: number; answer: string }[] = [];
for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
	const { instance } = await generateChallengeForParticipant(
		{ env, event: EVENT, rollNumber: ROSTER[0], roster: ROSTER },
		slot,
	);
	const answer = (instance.privateData as { answer?: unknown }).answer;
	if (typeof answer === 'string' && answer.length >= 4) answers.push({ slot, answer });
}

// Live dev values, when they exist. A .dev.vars value inside the bundle is the
// same leak as the name, and it is the one a name-only scan would miss.
const devValues: string[] = [];
if (existsSync('.dev.vars')) {
	for (const line of readFileSync('.dev.vars', 'utf8').split('\n')) {
		const match = /^\s*([A-Z_]+)\s*=\s*"?([^"#\r\n]+)"?/.exec(line);
		if (match && match[2].length >= 16) devValues.push(match[2]);
	}
}

const files = walk(CLIENT).filter((f) => TEXT.test(f) && statSync(f).size > 0);
const scanned = files.map((path) => ({ path, text: readFileSync(path, 'utf8') }));
const hits: string[] = [];

for (const file of scanned) {
	const rel = relative(CLIENT, file.path);
	for (const name of FORBIDDEN_NAMES) {
		if (file.text.includes(name)) hits.push(`${rel}: contains ${name}`);
	}
	for (const [i, value] of devValues.entries()) {
		if (file.text.includes(value)) hits.push(`${rel}: contains the value of .dev.vars secret #${i + 1}`);
	}
	for (const { slot, answer } of answers) {
		if (file.text.includes(answer)) hits.push(`${rel}: contains the slot ${slot} answer ${JSON.stringify(answer)}`);
	}
}

if (listOnly) {
	console.log(`${scanned.length} files scanned under ${CLIENT}; ${answers.length} generated answers; ${devValues.length} dev secret values`);
	for (const f of scanned) console.log(`  ${relative(CLIENT, f.path)}`);
	process.exit(0);
}

if (hits.length > 0) {
	console.error(`client bundle scrub failed — ${hits.length} hit(s):\n  ${hits.join('\n  ')}`);
	console.error('\nserver-only material reached the browser bundle. Find the import that pulled it in.');
	process.exit(1);
}

console.log(
	`client bundle clean — ${scanned.length} files, ${answers.length} answers, ${devValues.length} dev secret values, ${FORBIDDEN_NAMES.length} forbidden names`,
);

/**
 * Create a real event: the event row (READY, so players can reach the waiting
 * room), one participant per roll number with a random access code, and the 30
 * challenge rows mirrored from the challenge registry.
 *
 *   pnpm event:create --slug spring-2026 --name "CaseFiles — Spring 2026" \
 *     --hours 3 --rolls 25115000-25115059 [--apply local|remote]
 *   (or --roster rolls.txt, one roll number per line)
 *
 * Writes events/<slug>/setup.sql and events/<slug>/access-codes.csv. The CSV is
 * the only copy of the codes: hand each player their line, keep it private.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { getAllChallenges } from '../src/lib/challenges/registry';
import { hashAccessCode } from '../src/lib/auth/credentials';
import { assertReissuable, reissueSql } from '../src/lib/event/reissue';
import { CODENAME_CAPACITY } from '../challenges/shared/codenames';
import { MAX_EVENT_DURATION_SECONDS } from '../src/lib/event/constants';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(`--${name}`);
	return i > 0 ? process.argv[i + 1] : undefined;
}

function fail(msg: string): never {
	console.error(`create-event: ${msg}`);
	process.exit(1);
}

const sql = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);

function newCode(): string {
	const chars = Array.from({ length: 12 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]);
	return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8).join('')}`;
}

function readRolls(): number[] {
	const range = arg('rolls');
	const file = arg('roster');
	let rolls: number[];
	if (range) {
		const m = /^(\d+)-(\d+)$/.exec(range);
		if (!m) fail('--rolls must look like 25115000-25115059');
		const [a, b] = [Number(m[1]), Number(m[2])];
		if (b < a) fail('--rolls end must not be below its start');
		rolls = Array.from({ length: b - a + 1 }, (_, i) => a + i);
	} else if (file) {
		rolls = readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map(Number);
	} else {
		fail('give --rolls START-END or --roster FILE');
	}
	if (rolls.some((r) => !Number.isSafeInteger(r) || r <= 0)) fail('roll numbers must be positive integers');
	if (new Set(rolls).size !== rolls.length) fail('roll numbers must be unique');
	// Codenames are a fixed 1,000-name permutation; more players would share one.
	if (rolls.length > CODENAME_CAPACITY) fail(`at most ${CODENAME_CAPACITY} participants per event`);
	return rolls;
}

function wranglerBin(): string {
	// `wrangler/bin/wrangler.js` is not in the package's exports map, so resolve the
	// package.json (which is) and read its bin entry instead.
	const pkgPath = createRequire(import.meta.url).resolve('wrangler/package.json');
	const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin?: string | Record<string, string> };
	const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.wrangler;
	if (!rel) fail('the wrangler package exposes no bin entry');
	return join(dirname(pkgPath), rel);
}

/** Run one query against the target database and return its rows. */
function queryRows(apply: string, command: string): Record<string, unknown>[] {
	const out = execFileSync(
		process.execPath,
		[wranglerBin(), 'd1', 'execute', 'case-files-db', `--${apply}`, '--json', '--command', command],
		{ encoding: 'utf8' },
	);
	try {
		return (JSON.parse(out) as { results?: Record<string, unknown>[] }[])[0]?.results ?? [];
	} catch {
		fail(`could not read the ${apply} database (wrangler printed something that is not JSON)`);
	}
}

/**
 * `--reissue`: replace every access code for an existing event.
 *
 * Refuses unless the event is READY (see src/lib/event/reissue.ts) and keeps the
 * previous list as `access-codes.pre-reissue.csv`, because the CSV is the only
 * copy of the codes and a re-issue invalidates every one already handed out.
 */
async function reissue(slug: string, apply: string | undefined) {
	if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(slug)) fail('--slug must be lowercase letters, digits and dashes');
	const target = apply ?? 'remote';
	const dir = join('events', slug);
	const csvPath = join(dir, 'access-codes.csv');
	if (!existsSync(csvPath)) fail(`${csvPath} is missing: re-issue needs the roster of roll numbers it holds`);

	const rolls = readFileSync(csvPath, 'utf8')
		.split(/\r?\n/)
		.slice(1)
		.map((l) => Number(l.split(',')[0]))
		.filter((n) => Number.isSafeInteger(n) && n > 0);
	if (rolls.length === 0) fail(`${csvPath} has no roll numbers`);

	const state = String(queryRows(target, `SELECT state FROM events WHERE slug = ${sql(slug)};`)[0]?.state ?? '');
	if (!state) fail(`event ${slug} not found in the ${target} database`);
	assertReissuable(state);

	const codes = rolls.map((roll) => ({ roll, code: newCode() }));
	const hashes = await Promise.all(codes.map(async (c) => ({ roll: c.roll, hash: await hashAccessCode(c.code) })));
	const sqlPath = join(dir, 'reissue.sql');
	writeFileSync(sqlPath, reissueSql(slug, hashes));

	const previous = join(dir, 'access-codes.pre-reissue.csv');
	renameSync(csvPath, previous);
	writeFileSync(csvPath, `${['roll_number,access_code', ...codes.map((c) => `${c.roll},${c.code}`)].join('\n')}\n`);
	console.log(`Re-issued ${codes.length} codes for ${slug} (state ${state}). Previous list: ${previous}. Guarded SQL: ${sqlPath}.`);

	if (apply) {
		execFileSync(
			process.execPath,
			[wranglerBin(), 'd1', 'execute', 'case-files-db', `--${apply}`, '--file', sqlPath],
			{ stdio: 'inherit' },
		);
		console.log(`Applied to the ${apply} database.`);
	}
}

async function main() {
	const slug = arg('slug') ?? fail('--slug is required');
	if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(slug)) fail('--slug must be lowercase letters, digits and dashes');
	const apply = arg('apply');
	if (apply && apply !== 'local' && apply !== 'remote') fail('--apply must be local or remote');
	if (process.argv.includes('--reissue')) return reissue(slug, apply);

	const name = arg('name') ?? fail('--name is required');
	const hours = Number(arg('hours') ?? '3');
	const duration = Math.round(hours * 3600);
	if (!(duration > 0 && duration <= MAX_EVENT_DURATION_SECONDS)) fail(`--hours must be between 0 and ${MAX_EVENT_DURATION_SECONDS / 3600}`);
	const rolls = readRolls();

	const dir = join('events', slug);
	if (existsSync(join(dir, 'access-codes.csv'))) fail(`${dir}/access-codes.csv exists; refusing to issue a second set of codes`);
	mkdirSync(dir, { recursive: true });

	const codes = rolls.map((roll) => ({ roll, code: newCode() }));
	const eventId = `(SELECT id FROM events WHERE slug = ${sql(slug)})`;
	const lines = [
		`INSERT INTO events (name, slug, state, duration_seconds, secret_version, created_at) VALUES (${sql(name)}, ${sql(slug)}, 'READY', ${duration}, 'v1', unixepoch());`,
	];
	for (const { roll, code } of codes) {
		lines.push(`INSERT INTO participants (event_id, roll_number, access_code_hash, current_challenge, score, status, created_at) VALUES (${eventId}, ${roll}, ${sql(await hashAccessCode(code))}, 1, 0, 'registered', unixepoch());`);
	}
	for (const { metadata: m } of getAllChallenges()) {
		lines.push(`INSERT INTO challenges (event_id, slot, tier, base_points, attribution_enabled, prerequisites, created_at) VALUES (${eventId}, ${m.slot}, ${sql(m.tier)}, ${m.basePoints}, ${m.attributionEnabled ? 1 : 0}, NULL, unixepoch());`);
	}
	writeFileSync(join(dir, 'setup.sql'), `${lines.join('\n')}\n`);
	writeFileSync(join(dir, 'access-codes.csv'), `${['roll_number,access_code', ...codes.map((c) => `${c.roll},${c.code}`)].join('\n')}\n`);
	console.log(`Wrote ${dir}/setup.sql and ${dir}/access-codes.csv (${codes.length} participants, ${getAllChallenges().length} challenges).`);

	if (apply) {
		const wrangler = wranglerBin();
		execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'case-files-db', `--${apply}`, '--file', join(dir, 'setup.sql')], { stdio: 'inherit' });
		console.log(`Applied to the ${apply} database. Players log in at /${slug}/login with their roll number and access code.`);
	}
}

main().catch((e) => fail((e as Error).message));

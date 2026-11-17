// Schema gate (m2.1.1): the migrations must (a) apply cleanly to an empty SQLite
// and (b) still describe src/lib/db/schema.ts exactly — a schema edit that was
// never turned into a migration shows up as a newly generated migration here.
//
//   node scripts/check-migrations.mjs
//
// Works on a scratch persist directory, so the developer's .wrangler state is
// never touched. Any migration the drift check generates is deleted again.
import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The local binaries, not `pnpm exec`: this also runs from a plain `node` in CI.
const bin = (name) => join('node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

const run = (cmd, opts = {}) =>
	execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...opts });

const folders = () => readdirSync('migrations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

const before = folders();
if (before.length === 0) {
	console.error('migrations: no migration folders in migrations/');
	process.exit(1);
}

// (a) from nothing to the current schema
const scratch = mkdtempSync(join(tmpdir(), 'casefiles-migrations-'));
try {
	const out = run(`"${bin('wrangler')}" d1 migrations apply case-files-db --local --persist-to ${JSON.stringify(scratch)} 2>&1`);
	console.log(`migrations applied to an empty database (${before.length} folders)`);
	const applied = out.match(/Migrations to be applied:([\s\S]*?)\n\n/);
	if (applied) console.log(applied[0].trim().slice(0, 400));
} catch (err) {
	console.error(`migrations do not apply to a fresh database:\n${err.stdout ?? ''}${err.stderr ?? ''}`);
	rmSync(scratch, { recursive: true, force: true });
	process.exit(1);
}
rmSync(scratch, { recursive: true, force: true });

// (b) schema.ts vs migrations/
let generated;
try {
	generated = run(`"${bin('drizzle-kit')}" generate 2>&1`);
} catch (err) {
	console.error(`drizzle-kit generate failed:\n${err.stdout ?? ''}${err.stderr ?? ''}`);
	process.exit(1);
}
const after = folders();
const drift = after.filter((f) => !before.includes(f));

if (drift.length > 0) {
	for (const d of drift) rmSync(join('migrations', d), { recursive: true, force: true });
	console.error(
		`schema drift: src/lib/db/schema.ts is not described by the migrations.\n` +
			`  drizzle-kit wanted to create: ${drift.join(', ')}\n` +
			'  generate the migration deliberately and commit it with its schema change.',
	);
	process.exit(1);
}

console.log(`no drift: ${before.length} migrations describe src/lib/db/schema.ts (${generated.trim().split('\n').pop()})`);

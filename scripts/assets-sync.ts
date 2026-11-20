/**
 * Asset sync (`pnpm assets:plan` / `pnpm assets:check`).
 *
 *   plan   print the R2 keys that would be written, with the source each comes from
 *   check  validate the manifest, verify every source exists, gate on rights, and
 *          confirm the generated assets have not drifted
 *
 * Deliberately no upload: the R2 bucket is reached with `wrangler r2 object put`
 * during an event build, and a script that silently writes to production storage is
 * the kind of convenience that ends up in a CI job. The plan is the contract; the
 * upload is an operator step in `docs/ASSET-RIGHTS.md`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
	AssetError,
	parseManifest,
	rightsProblems,
	uploadPlan,
	type AssetManifest,
} from '../src/lib/assets/pipeline';

const MANIFEST = 'assets/manifest.json';
const mode = process.argv.includes('--check') ? 'check' : 'plan';
const now = new Date();

let raw: unknown;
try {
	raw = JSON.parse(readFileSync(MANIFEST, 'utf8'));
} catch (error) {
	console.error(`${MANIFEST}: ${(error as Error).message}`);
	process.exit(1);
}

let manifest: AssetManifest;
try {
	manifest = parseManifest(raw);
} catch (error) {
	if (error instanceof AssetError) {
		console.error(`${MANIFEST}: ${error.message}`);
		process.exit(1);
	}
	throw error;
}

// Rights first: an unpublished asset with an expired licence must never reach a bake.
const problems = manifest.assets.flatMap((entry) => rightsProblems(entry, now));
if (problems.length > 0) {
	console.error(`rights are not in order:\n  ${problems.join('\n  ')}`);
	process.exit(1);
}

const missing = manifest.assets.filter((entry) => !existsSync(entry.source));
if (missing.length > 0) {
	console.error(`missing source files:\n  ${missing.map((m) => `${m.id}: ${m.source}`).join('\n  ')}`);
	process.exit(1);
}

const shas: Record<string, string> = {};
for (const entry of manifest.assets) {
	shas[entry.source] ??= createHash('sha256').update(readFileSync(entry.source)).digest('hex');
}

if (mode === 'check') {
	// The generated assets are reproducible; drift means someone hand-edited a file.
	execFileSync(process.execPath, ['scripts/make-assets.mjs', '--check'], { stdio: 'inherit' });
	console.log(`assets ok — ${manifest.assets.length} entries, ${Object.keys(shas).length} sources, rights valid at ${now.toISOString().slice(0, 10)}`);
	process.exit(0);
}

console.log(`upload plan (${manifest.assets.length} objects):`);
for (const line of uploadPlan(manifest, shas)) console.log(`  ${line}`);

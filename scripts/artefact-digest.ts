/**
 * Artefact digest + memory probe (m3.4).
 *
 *   pnpm tsx scripts/artefact-digest.ts --secret <test-secret> --roll 25115020
 *   pnpm tsx scripts/artefact-digest.ts --secret <test-secret> --measure
 *
 * Prints one line per generated evidence file: slot, name, byte length, SHA-256.
 * `tests/unit/artefact-determinism.test.ts` runs this in two child processes and
 * compares the output with its own in-process digests, which is the "two isolates"
 * check — a different process is a different V8 heap, so anything derived from
 * insertion order, a shared random source or a Date would show up as a mismatch.
 *
 * `--measure` reports the memory cost of the largest builders (Q25's 480×320 PNG
 * and the WAV writers): RSS and heap before/after each artefact, plus the peak RSS
 * the process reached. That is the number M3.4's "bound generation memory" item
 * needs, and it is measured rather than reasoned about.
 */
import { readFileSync } from 'node:fs';
import { generateChallengeForParticipant } from '../src/lib/challenges/engine';
import { getChallengeBySlot } from '../src/lib/challenges/registry';
import type { GeneratedChallenge } from '../src/lib/challenges/types';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const value = (name: string, fallback?: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

/**
 * A test-only secret. Either passed explicitly (tests) or read from `.dev.vars`
 * so the script also works by hand; never printed.
 */
function resolveSecret(): string {
	const explicit = value('secret');
	if (explicit) return explicit;
	try {
		const vars = readFileSync('.dev.vars', 'utf8');
		const match = /^EVENT_SECRET\s*=\s*"?([^"\n]+)"?/m.exec(vars);
		if (match) return match[1];
	} catch {
		// fall through to the error below
	}
	throw new Error('no EVENT_SECRET: pass --secret or create .dev.vars');
}

const SECRET = resolveSecret();
const ROLL = Number(value('roll', '25115020'));
const EVENT = { slug: value('event', 'artefact-digest'), secretVersion: 'v1' } as never;
const ENV = { EVENT_SECRET: SECRET } as unknown as Env;
const ROSTER = Array.from({ length: 20 }, (_, i) => 25_115_000 + i);
const ONLY_SLOT = value('slot') ? Number(value('slot')) : undefined;

const sha256 = async (body: string | Uint8Array<ArrayBuffer>): Promise<string> => {
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const kb = (bytes: number) => `${Math.round((bytes / 1024) * 10) / 10} KiB`;
const mb = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MiB`;

interface Row {
	slot: number;
	name: string;
	bytes: number;
	sha256: string;
	ms: number;
	heapDelta: number;
}

async function collect(): Promise<Row[]> {
	const rows: Row[] = [];
	for (let slot = 1; slot <= 30; slot++) {
		if (ONLY_SLOT && slot !== ONLY_SLOT) continue;
		const module = getChallengeBySlot(slot);
		if (!module?.artifact || !module.artifactNames) continue;
		const { instance } = await generateChallengeForParticipant({ env: ENV, event: EVENT, rollNumber: ROLL, roster: ROSTER } as never, slot);
		const names = typeof module.artifactNames === 'function' ? module.artifactNames(instance as GeneratedChallenge) : module.artifactNames;
		for (const name of names) {
			const before = process.memoryUsage().heapUsed;
			const t0 = performance.now();
			const file = await module.artifact(instance as GeneratedChallenge, name);
			const ms = performance.now() - t0;
			const heapDelta = process.memoryUsage().heapUsed - before;
			if (!file) throw new Error(`slot ${slot}: artifact('${name}') returned null but the module lists it in artifactNames`);
			const bytes = typeof file.body === 'string' ? new TextEncoder().encode(file.body).byteLength : file.body.byteLength;
			rows.push({ slot, name, bytes, sha256: await sha256(file.body), ms, heapDelta });
		}
	}
	return rows;
}

async function main() {
	const peakBefore = process.resourceUsage().maxRSS;
	const rows = await collect();
	const peakAfter = process.resourceUsage().maxRSS;

	if (flag('measure')) {
		const largest = rows.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 8);
		const heaviest = rows.slice().sort((a, b) => b.heapDelta - a.heapDelta).slice(0, 8);
		const slowest = rows.slice().sort((a, b) => b.ms - a.ms).slice(0, 8);
		const total = rows.reduce((sum, r) => sum + r.bytes, 0);

		console.log(`${rows.length} evidence files, ${kb(total)} total, ${mb(peakAfter - peakBefore)} peak RSS growth`);
		console.log('\nlargest artefacts');
		for (const r of largest) console.log(`  Q${r.slot} ${r.name.padEnd(30)} ${kb(r.bytes).padStart(10)}`);
		console.log('\nlargest heap deltas (uncollected — these are transient buffers)');
		for (const r of heaviest) console.log(`  Q${r.slot} ${r.name.padEnd(30)} ${kb(r.heapDelta).padStart(10)}`);
		console.log('\nslowest to build');
		for (const r of slowest) console.log(`  Q${r.slot} ${r.name.padEnd(30)} ${r.ms.toFixed(1).padStart(9)} ms`);
		return;
	}

	for (const r of rows) console.log(`${r.slot}\t${r.name}\t${r.bytes}\t${r.sha256}`);
}

main().catch((error: unknown) => {
	console.error(`artefact-digest failed: ${(error as Error).message}`);
	process.exit(1);
});

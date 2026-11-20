/**
 * Artefact determinism and generation cost (m3.4).
 *
 * The R2 cache (`src/lib/challenges/artifact-cache.ts`) serves stored bytes instead
 * of rebuilding them, which is only safe if generation is *pure*: same inputs, same
 * bytes, forever. The unit-level determinism tests in `challenge-factory.ts` compare
 * two calls inside one module registry — same heap, same process. That is weaker
 * than it looks: a builder seeded from `Math.random`, a `Date`, a Map's iteration
 * order or a growing module-level buffer would pass it and still hand player A a
 * file built from player B's state, or two isolates different bytes for the same
 * participant.
 *
 * So this test compares the process it runs in against **two child processes**
 * (`scripts/artefact-digest.ts`), each a separate V8 heap. Anything leaked through
 * global state shows up as a hash mismatch.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getChallengeBySlot } from '../../src/lib/challenges/registry';
import type { GeneratedChallenge } from '../../src/lib/challenges/types';

const SECRET = 'test-secret-DO-NOT-USE-00000000000';
const ROLL = 25_115_020;
const ENV = { EVENT_SECRET: SECRET } as unknown as Env;
const EVENT = { slug: 'artefact-determinism', secretVersion: 'v1' } as never;
const ROSTER = Array.from({ length: 20 }, (_, i) => 25_115_000 + i);
const require = createRequire(import.meta.url);

const sha256 = async (body: string | Uint8Array<ArrayBuffer>): Promise<string> => {
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** `slot\tname\tbytes\tsha256` for every evidence file, in this process. */
async function localDigests(): Promise<string[]> {
	const lines: string[] = [];
	for (let slot = 1; slot <= 30; slot++) {
		const module = getChallengeBySlot(slot);
		if (!module?.artifact || !module.artifactNames) continue;
		const { instance } = await generateChallengeForParticipant({ env: ENV, event: EVENT, rollNumber: ROLL, roster: ROSTER } as never, slot);
		const names = typeof module.artifactNames === 'function' ? module.artifactNames(instance as GeneratedChallenge) : module.artifactNames;
		for (const name of names) {
			const file = await module.artifact(instance as GeneratedChallenge, name);
			if (!file) throw new Error(`slot ${slot} lists ${name} but artifact() returned null`);
			const bytes = typeof file.body === 'string' ? new TextEncoder().encode(file.body).byteLength : file.body.byteLength;
			lines.push(`${slot}\t${name}\t${bytes}\t${await sha256(file.body)}`);
		}
	}
	return lines;
}

function childDigests(): string[] {
	// `npx` is npx.cmd on Windows and execFileSync cannot run a shell shim, so the
	// runner is resolved to a JS entry and started with the same node binary as this
	// process. (Same class of fault as the `.cmd` wrangler shim in scripts/lib/harness.ts.)
	const tsx = require.resolve('tsx/cli');
	const out = execFileSync(
		process.execPath,
		[tsx, 'scripts/artefact-digest.ts', '--secret', SECRET, '--roll', String(ROLL), '--event', 'artefact-determinism'],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
	);
	return out.trim().split('\n');
}

describe('artefact determinism', () => {
	it('is byte-identical across two separate isolates', async () => {
		const local = await localDigests();
		expect(local.length).toBeGreaterThan(400); // Q26 alone contributes 401

		const first = childDigests();
		const second = childDigests();

		expect(first).toEqual(second);
		expect(first).toEqual(local);
	}, 60_000);

	it('produces evidence whose size is bounded for every builder', async () => {
		// A bound, not a target: the largest is Q23's 703 KiB WAV. A builder that grows
		// an artefact into the megabytes would be a memory and egress problem at 195
		// players, and would also make the R2 cache store junk.
		for (let slot = 1; slot <= 30; slot++) {
			const module = getChallengeBySlot(slot);
			if (!module?.artifact || !module.artifactNames) continue;
			const { instance } = await generateChallengeForParticipant({ env: ENV, event: EVENT, rollNumber: ROLL, roster: ROSTER } as never, slot);
			const names = typeof module.artifactNames === 'function' ? module.artifactNames(instance as GeneratedChallenge) : module.artifactNames;
			for (const name of names) {
				const file = await module.artifact(instance as GeneratedChallenge, name);
				if (!file) throw new Error(`Q${slot} ${name} returned null`);
				const bytes = typeof file.body === 'string' ? new TextEncoder().encode(file.body).byteLength : file.body.byteLength;
				expect(bytes, `Q${slot} ${name}`).toBeLessThan(2 * 1024 * 1024);
			}
		}
	}, 60_000);
});

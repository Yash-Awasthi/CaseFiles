/**
 * Per-slot READMEs (m5.4) must describe the module that exists, not the one that
 * existed when the file was written. The generator is deterministic, so the test
 * is a byte comparison against it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderReadme } from '../../scripts/challenge-docs';
import { getAllChallenges, getChallengeBySlot } from '../../src/lib/challenges/registry';

const ROOT = join(__dirname, '..', '..');
const dirFor = (slot: number) => (slot === 30 ? '30-final' : String(slot).padStart(2, '0'));

describe('per-slot documentation', () => {
	it('documents all 30 slots, and only slots that exist', () => {
		const slots = getAllChallenges().map((m) => m.metadata.slot).sort((a, b) => a - b);
		expect(slots).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
		for (const slot of slots) {
			const path = join(ROOT, 'challenges', dirFor(slot), 'README.md');
			expect(existsSync(path), `missing README for Q${slot}`).toBe(true);
		}
	});

	it('is in sync with the modules', () => {
		for (const module of getAllChallenges()) {
			const slot = module.metadata.slot;
			const onDisk = readFileSync(join(ROOT, 'challenges', dirFor(slot), 'README.md'), 'utf8');
			expect(onDisk, `Q${slot} README drifted — run pnpm docs:challenges`).toBe(renderReadme(slot));
		}
	});

	it('carries the sections a reviewer needs', () => {
		for (const slot of Array.from({ length: 30 }, (_, i) => i + 1)) {
			const readme = readFileSync(join(ROOT, 'challenges', dirFor(slot), 'README.md'), 'utf8');
			for (const heading of ['## Mechanic and design intent', '## Hint ladder', '## Deterministic path', '## Answer handling', '## Verification']) {
				expect(readme, `Q${slot} is missing ${heading}`).toContain(heading);
			}
			const module = getChallengeBySlot(slot)!;
			for (const hint of module.hints) {
				expect(readme, `Q${slot} is missing hint ${hint.order}`).toContain(hint.text);
			}
			expect(readme).toContain(`Base points | ${module.metadata.basePoints}`);
			expect(readme).toContain(module.metadata.attributionEnabled ? 'attribution map' : 'derived from the player');
		}
	});
});

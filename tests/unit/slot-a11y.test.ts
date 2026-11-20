/**
 * Per-slot accessibility audit (m4.4).
 *
 * The assertion that matters is completeness: every slot must say *how* a player who
 * cannot see the screen gets the clue, and a slot that needs senses must name its
 * barrier and a mitigation. Without this, a new slot ships accessible by assumption.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { audit, barriers, channelsOf, formatTable, reachability } from '../../src/lib/a11y/slot-reachability';
import { describeMarks } from '../../challenges/shared/portrait';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getChallengeBySlot } from '../../src/lib/challenges/registry';

const ENV = { EVENT_SECRET: 'a11y-test-secret-DO-NOT-USE-000000000' };
const EVENT = { slug: 'case-71c-test', secretVersion: 'v1' };
const ROLL = 25_115_000;

describe('the audit covers every slot', () => {
	it('has exactly 30 rows, one per slot, in order', () => {
		const rows = audit();
		expect(rows).toHaveLength(30);
		expect(rows.map((r) => r.slot)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
	});

	it('gives every slot a channel and a non-empty verdict', () => {
		for (const row of audit()) {
			expect(row.channels.length, `Q${row.slot} has no channel`).toBeGreaterThan(0);
			expect(row.note.trim().length, `Q${row.slot} has no note`).toBeGreaterThan(10);
		}
	});

	it('names the barrier and the mitigation for every slot without an equivalent', () => {
		for (const row of barriers()) {
			expect(row.barrier?.what, `Q${row.slot} barrier has no description`).toBeTruthy();
			expect(row.barrier?.mitigation, `Q${row.slot} barrier has no mitigation`).toBeTruthy();
			expect(row.equivalence).not.toBe('native');
		}
	});

	it('records exactly the two known sense-only slots, so a new one cannot slip in', () => {
		expect(barriers().map((r) => r.slot)).toEqual([18, 23]);
	});

	it('derives channels from the modules rather than from prose', () => {
		// Q18 ships a wav; Q25 ships a png; Q26 lists files per player (text).
		expect(channelsOf(18)).toContain('audio');
		expect(channelsOf(25)).toContain('image');
		expect(channelsOf(26)).toContain('text');
		expect(channelsOf(2)).toContain('dom');
		// A text-only slot must not claim an image channel.
		expect(channelsOf(1)).toEqual(['text']);
	});

	it('returns null for a slot that is not in the registry', () => {
		expect(reachability(0)).toBeNull();
		expect(reachability(31)).toBeNull();
	});

	it('keeps docs/ACCESSIBILITY-PER-SLOT.md in sync — the table is reviewable in a diff', () => {
		const doc = readFileSync('docs/ACCESSIBILITY-PER-SLOT.md', 'utf8');
		expect(doc).toContain(formatTable());
		for (const row of barriers()) {
			expect(doc).toContain(`**Q${String(row.slot).padStart(2, '0')}**`);
		}
	});
});

describe('the text equivalent of the drawn portraits', () => {
	it('describes all three marks in words a player can compare', () => {
		expect(describeMarks({ mole: 'left-cheek', scar: 'right-brow', parting: 'left' })).toBe(
			'a mole on the left cheek, a pale scar through the right eyebrow, hair parted to the left',
		);
		expect(describeMarks({ mole: 'none', scar: 'none', parting: 'centre' })).toBe(
			'no distinguishing mark on the cheeks or chin, no scar, hair parted in the centre',
		);
	});

	it('distinguishes every pair of mark sets — otherwise the description loses the puzzle', async () => {
		const { MOLES, SCARS, PARTINGS } = await import('../../challenges/shared/portrait');
		const all = MOLES.flatMap((mole) => SCARS.flatMap((scar) => PARTINGS.map((parting) => ({ mole, scar, parting }))));
		const described = new Set(all.map((marks) => describeMarks(marks)));
		expect(described.size).toBe(all.length);
	});

	it('embeds the description in both Q10 artefacts', async () => {
		const module = getChallengeBySlot(10);
		if (!module?.artifact) throw new Error('Q10 has no artefacts');
		const { instance } = await generateChallengeForParticipant(
			{ env: ENV, event: EVENT, rollNumber: ROLL, roster: [ROLL] },
			10,
		);
		for (const name of ['doll.svg', 'register.svg'] as const) {
			const file = await module.artifact(instance, name);
			if (!file) throw new Error(`Q10 produced no ${name}`);
			const body = String(file.body);
			expect(body).toContain('role="img"');
			expect(body).toContain('<title>');
			const desc = body.match(/<desc>([\s\S]*?)<\/desc>/)?.[1] ?? '';
			// Both files describe marks, so the comparison is possible without pixels.
			expect(desc).toMatch(/mole|no distinguishing mark/);
			expect(desc).toMatch(/hair parted/);
		}
	});
});

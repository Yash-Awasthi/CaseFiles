/**
 * m1.4.1 — the challenge page context is now a module, so the layout
 * discriminants, shell grouping and per-slot public data can be tested without
 * a database, a request or a rendered page.
 */
import { describe, expect, it } from 'vitest';
import { buildChallengePageContext } from '../../src/lib/challenge-page/context';
import type { PublicChallengeData } from '../../src/lib/challenges';

const ROLL = 25_115_030;

function view(overrides: Partial<{ slot: number; key: string; tier: string; publicData: unknown }>) {
	return {
		slot: overrides.slot ?? 1,
		key: overrides.key ?? 'the-assignment',
		tier: overrides.tier ?? 'easy',
		title: 'T',
		basePoints: 100,
		publicData: overrides.publicData ?? {},
	} as unknown as PublicChallengeData;
}

function ctx(key: string, slot: number, tier = 'easy', publicData: unknown = { prompt: 'p', token: 't' }) {
	return buildChallengePageContext({
		view: view({ slot, key, tier, publicData }),
		rollNumber: ROLL,
		currentChallenge: slot,
	});
}

describe('challenge page context', () => {
	it('maps a slot key to exactly one layout discriminant', () => {
		const q1 = ctx('the-assignment', 1);
		expect(q1.isQ1).toBe(true);
		expect(q1.isQ2 || q1.isQ5 || q1.isCustomQ12to30).toBe(false);

		const q30 = ctx('the-subject', 30);
		expect(q30.isQ30).toBe(true);
		expect(q30.isShellF).toBe(true);
		expect(q30.isShellA).toBe(false);
	});

	it('groups the custom shells the way the page did', () => {
		expect(ctx('daniel-reyes', 12).isShellA).toBe(true); // Archive / System Terminal
		expect(ctx('the-memo', 15).isShellB).toBe(true); // Document Examination
		expect(ctx('for-you', 18).isShellB).toBe(true);
		expect(ctx('the-same-file', 19).isShellB).toBe(true);
		expect(ctx('stop-looking-for-people', 27).isShellB).toBe(true);
		expect(ctx('three-sources', 25).isShellC).toBe(true); // Forensic Evidence
		expect(ctx('case-closed', 24).isShellD).toBe(true); // Case Synthesis Board
		expect(ctx('the-ledger', 28).isShellE).toBe(true); // The Ledger
		expect(ctx('the-continuity', 29).isShellF).toBe(true); // The Continuity
		expect(ctx('the-alibi', 22).isShellC).toBe(false);
	});

	it('exposes the per-slot public data only for the slot it belongs to', () => {
		const q12 = ctx('daniel-reyes', 12, 'hard', { prompt: 'archive', token: 'tok' });
		expect(q12.qm?.systemLabel).toBe('Vale Archive File System');
		expect(q12.cp).toEqual({ prompt: 'archive', token: 'tok' });
		// A dossier slot has no custom shell metadata.
		expect(ctx('lot-47', 8).qm).toBeNull();
		expect(ctx('lot-47', 8).cp).toBeNull();
	});

	it('derives tier colours, label and progress from the view', () => {
		const q5 = ctx('marrow-house', 5, 'capstone');
		expect(q5.slotLabel).toBe('05');
		expect(q5.progressPct).toBe(17);
		expect(q5.ts.badge).toContain('neutral');
		expect(ctx('lot-47', 8, 'unknown-tier').ts.badge).toContain('emerald'); // falls back to easy
	});

	it('turns on the later-page flags once the participant has gone past them', () => {
		const early = buildChallengePageContext({ view: view({ slot: 3, key: 'the-last-notebook' }), rollNumber: ROLL, currentChallenge: 3 });
		expect(early.pageChanged20).toBe(false);
		expect(early.pageChanged27).toBe(false);
		expect(early.continuity).toBe(false);

		const late = buildChallengePageContext({ view: view({ slot: 3, key: 'the-last-notebook' }), rollNumber: ROLL, currentChallenge: 30 });
		expect(late.pageChanged20).toBe(true);
		expect(late.pageChanged27).toBe(true);
		expect(late.continuity).toBe(true);
	});

	it('keeps the Q2 archive note on the page source only for Q2', () => {
		const q2 = ctx('eleven-years-cold', 2, 'easy', {});
		expect(q2.q2ArchiveNote).toContain('EVD-71C-017');
		expect(ctx('the-assignment', 1).q2ArchiveNote).toBe('');
	});

	it('lists evidence files for the slots that have them', () => {
		expect(ctx('daniel-reyes', 10).evidence?.map((e) => e.kind)).toEqual(['image', 'image']);
		expect(ctx('the-alibi', 22).evidence).toHaveLength(2);
		expect(ctx('the-assignment', 1).evidence).toBeUndefined();
	});
});

/**
 * m1.4 — page size gate. The gate is a ratchet: one grandfathered file may only
 * shrink, and the exception has to be deleted once the file fits the budget.
 */
import { describe, expect, it } from 'vitest';
import { BUDGET_BYTES, classify, listAstroFiles } from '../../scripts/page-size.mjs';

const budget = 1000;

describe('page size gate', () => {
	it('passes when every file is under budget', () => {
		const out = classify([{ file: 'a.astro', bytes: 10 }], budget, {});
		expect(out.violations).toEqual([]);
		expect(out.stale).toEqual([]);
	});

	it('fails a file over budget that is not grandfathered', () => {
		const out = classify([{ file: 'a.astro', bytes: 2000 }], budget, {});
		expect(out.violations).toHaveLength(1);
		expect(out.violations[0].reason).toContain('not grandfathered');
	});

	it('allows a grandfathered file at or below its baseline', () => {
		const out = classify([{ file: 'a.astro', bytes: 2000 }], budget, { 'a.astro': 2000 });
		expect(out.violations).toEqual([]);
		expect(out.grandfathered).toHaveLength(1);
	});

	it('fails a grandfathered file that grew past its baseline', () => {
		const out = classify([{ file: 'a.astro', bytes: 2100 }], budget, { 'a.astro': 2000 });
		expect(out.violations).toHaveLength(1);
		expect(out.violations[0].reason).toContain('2000-byte baseline');
	});

	it('reports a grandfathered file that has come under budget as stale', () => {
		const out = classify([{ file: 'a.astro', bytes: 900 }], budget, { 'a.astro': 2000 });
		expect(out.violations).toEqual([]);
		expect(out.stale).toHaveLength(1);
	});

	it('finds the .astro files in the real tree and keeps the budget at 25 KB', () => {
		const files = listAstroFiles(process.cwd());
		expect(files.length).toBeGreaterThan(0);
		expect(files.every((f) => f.endsWith('.astro'))).toBe(true);
		expect(BUDGET_BYTES).toBe(25_600);
	});
});

import { describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/a11y-walk';
import type { CheckContext } from '../../scripts/lib/readiness/types';

const now = new Date('2026-11-26T00:00:00Z');
const ctx: CheckContext = { root: '.', now, evidencePath: 'ops/readiness/a11y-walk.json' };

function walk(slot: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		slot,
		participant: 'Ada Nwosu',
		assistiveTech: 'NVDA 2026.1',
		method: 'screen-reader',
		date: '2026-11-23',
		findings: 'Morse audio has no text equivalent in the current build.',
		outcome: 'blocked',
		...overrides,
	};
}

function run(walks: unknown[], signedAt = '2026-11-24') {
	return check.evaluate({ signedAt, walks }, ctx);
}

describe('a11y-walk readiness check', () => {
	it('passes one blocked and one passing walk', () => {
		const result = run([walk(18), walk(23, { outcome: 'pass' })]);
		expect(result.level).toBe('pass');
		expect(result.detail).toContain('1 blocked');
		expect(result.problems).toEqual([]);
	});

	it('fails when Q23 is not recorded', () => {
		const result = run([walk(18)]);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('Q23');
	});

	it('fails on an automated method', () => {
		const result = run([walk(18, { method: 'axe' }), walk(23)]);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('automated scanner');
	});

	it('fails on a duplicate Q18', () => {
		const result = run([walk(18), walk(18), walk(23)]);
		expect(result.level).toBe('fail');
	});

	it('fails on a walk for a non-required slot', () => {
		const result = run([walk(7), walk(18), walk(23)]);
		expect(result.level).toBe('fail');
	});

	it('fails on a placeholder participant', () => {
		const result = run([walk(18, { participant: 'TBD' }), walk(23)]);
		expect(result.level).toBe('fail');
	});

	it('fails on findings that are too short', () => {
		const result = run([walk(18, { findings: 'ok' }), walk(23)]);
		expect(result.level).toBe('fail');
	});

	it('fails on a future walk date', () => {
		const result = run([walk(18, { date: '2027-01-01' }), walk(23)]);
		expect(result.level).toBe('fail');
	});
});

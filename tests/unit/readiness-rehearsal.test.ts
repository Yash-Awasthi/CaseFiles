import { describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/rehearsal';
import type { CheckContext } from '../../scripts/lib/readiness/types';

const now = new Date('2026-11-26T00:00:00Z');
const ctx: CheckContext = { root: '.', now, evidencePath: 'ops/readiness/rehearsal.json' };

function participants(count: number): string[] {
	return Array.from({ length: count }, (_, index) => `p${String(index + 1).padStart(2, '0')}`);
}

function fault(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'F1',
		summary: 'Q18 evidence 404 on Safari',
		severity: 'major',
		owner: 'Ada Nwosu',
		status: 'fixed',
		...overrides,
	};
}

function evidence(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		event: 'case-files-2026',
		date: '2026-11-20',
		source: 'real',
		participants: participants(50),
		faults: [fault()],
		...overrides,
	};
}

describe('rehearsal readiness check', () => {
	it('passes 50 unique participants and one fault', () => {
		const result = check.evaluate(evidence(), ctx);
		expect(result.level).toBe('pass');
		expect(result.problems).toEqual([]);
		expect(result.detail).toContain('50 real players and 1 faults recorded');
	});

	it('fails with 49 participants', () => {
		const result = check.evaluate(evidence({ participants: participants(49) }), ctx);
		expect(result.level).toBe('fail');
	});

	it('fails on a duplicate participant', () => {
		const result = check.evaluate(
			evidence({ participants: [...participants(49), 'p01'] }),
			ctx,
		);
		expect(result.level).toBe('fail');
	});

	it('fails on a load:live source as a substitute', () => {
		const result = check.evaluate(evidence({ source: 'load:live' }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('substitute');
	});

	it('fails on a future date', () => {
		const result = check.evaluate(evidence({ date: '2026-12-31' }), ctx);
		expect(result.level).toBe('fail');
	});

	it('fails on a fault without an owner', () => {
		const result = check.evaluate(evidence({ faults: [fault({ owner: '' })] }), ctx);
		expect(result.level).toBe('fail');
	});

	it('fails on an unknown fault severity', () => {
		const result = check.evaluate(evidence({ faults: [fault({ severity: 'blocker' })] }), ctx);
		expect(result.level).toBe('fail');
	});
});

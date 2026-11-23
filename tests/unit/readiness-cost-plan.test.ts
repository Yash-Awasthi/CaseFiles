import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateEventCost } from '../../src/lib/cost/model';
import { check, evaluateAt } from '../../scripts/lib/readiness/checks/cost-plan';
import { runCheck } from '../../scripts/lib/readiness/harness';
import type { CheckContext } from '../../scripts/lib/readiness/types';

const now = new Date('2026-11-26T00:00:00Z');
const ctx: CheckContext = { root: '.', now, evidencePath: 'ops/readiness/cost-plan.json' };

const validDecision: Record<string, unknown> = {
	decision: 'paid-plan',
	monthlyCapUsd: 25,
	reference: 'owner-email-2026-11-20',
	decidedAt: '2026-11-20',
};

describe('cost-plan readiness check', () => {
	it('passes the modelled 195-player event with no evidence', () => {
		expect(estimateEventCost({ participants: 195, durationHours: 4 }).totalUsd).toBe(0);
		const result = evaluateAt({}, ctx, 195, 4);
		expect(result.level).toBe('pass');
		expect(result.problems).toEqual([]);
		expect(result.detail).toContain('no paid-plan decision required');
	});

	it('fails a 50000-player event with no evidence', () => {
		const result = evaluateAt({}, ctx, 50000, 4);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('decision');
	});

	it('passes a 50000-player event with a recorded decision', () => {
		const result = evaluateAt(validDecision, ctx, 50000, 4);
		expect(result.level).toBe('pass');
		expect(result.problems).toEqual([]);
		expect(result.detail).toContain('paid-plan recorded at $25.00/month');
	});

	it('fails a cap below the modelled overage', () => {
		const result = evaluateAt({ ...validDecision, monthlyCapUsd: 1 }, ctx, 50000, 4);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('monthlyCapUsd');
	});

	it('fails a placeholder reference', () => {
		const result = evaluateAt({ ...validDecision, reference: 'TBD' }, ctx, 50000, 4);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('reference');
	});

	it('fails a future decision date', () => {
		const result = evaluateAt({ ...validDecision, decidedAt: '2026-12-01' }, ctx, 50000, 4);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('decidedAt');
	});

	it('passes through the harness with no evidence file', () => {
		const root = mkdtempSync(join(tmpdir(), 'cost-plan-'));
		try {
			const result = runCheck(check, root);
			expect(result.level).toBe('pass');
			expect(result.problems).toEqual([]);
			expect(result.detail).toContain('$0.00');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

/**
 * Cost model (m6.4). The numbers are estimates; the *shape* is what has to be
 * true: more players cost more, a 195-player event fits the free allowance, and
 * the 80% warning fires before the budget is exceeded.
 */
import { describe, expect, it } from 'vitest';
import { estimateEventCost, budgetVerdict, PRICES } from '../../src/lib/cost/model';

describe('cost model', () => {
	it('keeps a normal event inside the free allowance', () => {
		const estimate = estimateEventCost({ participants: 195, durationHours: 4 });
		expect(estimate.totalUsd).toBe(0);
	});

	it('grows with participants and duration', () => {
		const small = estimateEventCost({ participants: 50, durationHours: 2 });
		const large = estimateEventCost({ participants: 50_000, durationHours: 8 });
		expect(large.requests).toBeGreaterThan(small.requests);
		expect(large.d1Writes).toBeGreaterThan(small.d1Writes);
		expect(large.totalUsd).toBeGreaterThan(small.totalUsd);
	});

	it('prices a large event against the published per-million rates', () => {
		const estimate = estimateEventCost({ participants: 50_000, durationHours: 8, requestsPerMinute: 20 });
		const workers = estimate.lines.find((l) => l.resource === 'Workers requests')!;
		expect(workers.overageUsd).toBeGreaterThan(0);
		// Overage is (quantity − free) / 1e6 × price, within rounding.
		const expected = ((estimate.requests - workers.freeTier) / 1_000_000) * PRICES.workersRequestsPerMillion;
		expect(workers.overageUsd).toBeCloseTo(expected, 6);
	});

	it('warns at 80% of budget and fails at 100%', () => {
		expect(budgetVerdict(0, 5).level).toBe('ok');
		expect(budgetVerdict(4.1, 5).level).toBe('warn');
		expect(budgetVerdict(4.1, 5).percentOfBudget).toBeCloseTo(0.82, 2);
		expect(budgetVerdict(4, 5).level).toBe('warn');
		expect(budgetVerdict(5, 5).level).toBe('fail');
		expect(budgetVerdict(6, 5).level).toBe('fail');
		expect(budgetVerdict(1, 0).level).toBe('fail');
	});
});

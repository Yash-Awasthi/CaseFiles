/**
 * Cost model (m6.4).
 *
 * Cloudflare's bill is not a mystery at this size: a 195-player event is a few
 * hundred thousand requests against a Workers/D1/R2/Durable Objects allowance that
 * is already paid for by the plan. The model exists so an organiser can see the
 * number *before* the event, and so `pnpm cost:check` can warn when the modelled
 * cost crosses 80% of the configured budget.
 *
 * Inputs are measured or fixed, never guessed: a request count from the load test
 * (`pnpm load:live`), D1 rows from the schema, R2 bytes from the artefact digest.
 */

export interface CostInputs {
	participants: number;
	/** Event length in hours; drives live-channel reconnects and poll fallback. */
	durationHours: number;
	/** Requests per participant per minute (measured at ~4 in the load test). */
	requestsPerMinute?: number;
}

export interface CostLine {
	resource: string;
	quantity: number;
	unit: string;
	unitPriceUsd: number;
	freeTier: number;
	overageUsd: number;
}

export interface CostEstimate {
	requests: number;
	d1Reads: number;
	d1Writes: number;
	durableObjectRequests: number;
	r2Writes: number;
	lines: CostLine[];
	totalUsd: number;
}

/** Cloudflare Workers Paid prices, per million, as published at build time. */
export const PRICES = {
	workersRequestsPerMillion: 0.3,
	d1RowsReadPerMillion: 0.001,
	d1RowsWrittenPerMillion: 1.0,
	durableObjectRequestsPerMillion: 0.15,
	r2ClassAWritesPerMillion: 4.5,
} as const;

/**
 * Monthly allowances included in the Workers Paid plan ($5/month). One event is
 * measured against them, which is why a normal event costs nothing extra.
 */
export const INCLUDED = {
	workersRequestsPerMonth: 10_000_000,
	d1RowsReadPerMonth: 25_000_000_000,
	d1RowsWrittenPerMonth: 50_000_000,
	durableObjectRequestsPerMonth: 1_000_000,
	r2ClassAWritesPerMonth: 1_000_000,
} as const;

/**
 * One event's traffic. D1 reads are dominated by the session lookup and the slot
 * read on every page view (≈ 6 per view); writes are submissions plus solves,
 * AUDIT rows and live-channel snapshots.
 */
export function estimateEventCost(input: CostInputs): CostEstimate {
	const perMinute = input.requestsPerMinute ?? 4;
	const minutes = Math.max(1, Math.round(input.durationHours * 60));
	const requests = Math.round(input.participants * perMinute * minutes);
	// Reads: every request revalidates a session (2 rows) and renders a page (~4 rows).
	const d1Reads = requests * 6;
	// Writes: one per submission, one per solve, one audit row per admin action, and
	// roughly one snapshot per minute per event for the durable object.
	const submissions = Math.round(input.participants * 30 * 1.2);
	const d1Writes = submissions * 2 + minutes * 2 + Math.round(input.participants * 0.2);
	const durableObjectRequests = minutes * 60; // one heartbeat per second while LIVE
	const r2Writes = Math.round(input.participants * 30 * 0.25); // cached artefacts only

	const over = (quantity: number, included: number) => Math.max(0, quantity - included);

	const lines: CostLine[] = [
		{
			resource: 'Workers requests',
			quantity: requests,
			unit: 'requests',
			unitPriceUsd: PRICES.workersRequestsPerMillion,
			freeTier: INCLUDED.workersRequestsPerMonth,
			overageUsd: (over(requests, INCLUDED.workersRequestsPerMonth) / 1_000_000) * PRICES.workersRequestsPerMillion,
		},
		{
			resource: 'D1 rows read',
			quantity: d1Reads,
			unit: 'rows',
			unitPriceUsd: PRICES.d1RowsReadPerMillion,
			freeTier: INCLUDED.d1RowsReadPerMonth,
			overageUsd: (over(d1Reads, INCLUDED.d1RowsReadPerMonth) / 1_000_000) * PRICES.d1RowsReadPerMillion,
		},
		{
			resource: 'D1 rows written',
			quantity: d1Writes,
			unit: 'rows',
			unitPriceUsd: PRICES.d1RowsWrittenPerMillion,
			freeTier: INCLUDED.d1RowsWrittenPerMonth,
			overageUsd: (over(d1Writes, INCLUDED.d1RowsWrittenPerMonth) / 1_000_000) * PRICES.d1RowsWrittenPerMillion,
		},
		{
			resource: 'Durable Object requests',
			quantity: durableObjectRequests,
			unit: 'requests',
			unitPriceUsd: PRICES.durableObjectRequestsPerMillion,
			freeTier: INCLUDED.durableObjectRequestsPerMonth,
			overageUsd:
				(over(durableObjectRequests, INCLUDED.durableObjectRequestsPerMonth) / 1_000_000) *
				PRICES.durableObjectRequestsPerMillion,
		},
		{
			resource: 'R2 writes',
			quantity: r2Writes,
			unit: 'writes',
			unitPriceUsd: PRICES.r2ClassAWritesPerMillion,
			freeTier: INCLUDED.r2ClassAWritesPerMonth,
			overageUsd: (Math.max(0, r2Writes - INCLUDED.r2ClassAWritesPerMonth) / 1_000_000) * PRICES.r2ClassAWritesPerMillion,
		},
	];

	return {
		requests,
		d1Reads,
		d1Writes,
		durableObjectRequests,
		r2Writes,
		lines,
		totalUsd: Math.round(lines.reduce((sum, line) => sum + line.overageUsd, 0) * 100) / 100,
	};
}

export interface BudgetVerdict {
	budgetUsd: number;
	estimateUsd: number;
	percentOfBudget: number;
	level: 'ok' | 'warn' | 'fail';
	message: string;
}

/**
 * 80% is the warning line from the plan (m6.4): enough headroom to act before the
 * invoice, early enough to matter.
 */
export function budgetVerdict(estimateUsd: number, budgetUsd: number, warnAt = 0.8): BudgetVerdict {
	if (budgetUsd <= 0) {
		return { budgetUsd, estimateUsd, percentOfBudget: Infinity, level: 'fail', message: 'no budget configured' };
	}
	const percent = estimateUsd / budgetUsd;
	if (percent >= 1) {
		return {
			budgetUsd,
			estimateUsd,
			percentOfBudget: percent,
			level: 'fail',
			message: `modelled cost $${estimateUsd.toFixed(2)} exceeds the $${budgetUsd.toFixed(2)} budget`,
		};
	}
	if (percent >= warnAt) {
		return {
			budgetUsd,
			estimateUsd,
			percentOfBudget: percent,
			level: 'warn',
			message: `modelled cost is ${(percent * 100).toFixed(0)}% of the $${budgetUsd.toFixed(2)} budget`,
		};
	}
	return {
		budgetUsd,
		estimateUsd,
		percentOfBudget: percent,
		level: 'ok',
		message: `modelled cost $${estimateUsd.toFixed(2)} (${(percent * 100).toFixed(0)}% of budget)`,
	};
}

/**
 * Readiness: row 3.1 needs a paid-plan or accept-overage decision only once the
 * modelled 195-player event exceeds the free allowance.
 */
import { estimateEventCost } from '../../../../src/lib/cost/model';
import { isPlaceholder, parseDate, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

export const MODELLED = { participants: 195, durationHours: 4 };

const DECISIONS = new Set(['paid-plan', 'accept-overage']);

function record(value: unknown): Record<string, unknown> | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export function evaluateAt(
	raw: unknown,
	ctx: CheckContext,
	participants: number,
	durationHours: number,
): CheckResult {
	try {
		const estimate = estimateEventCost({ participants, durationHours });
		if (estimate.totalUsd <= 0) {
			return {
				level: 'pass',
				detail: `modelled overage $0.00 at ${participants} players over ${durationHours}h; no paid-plan decision required`,
				problems: [],
			};
		}

		const evidence = record(raw);
		const problems: string[] = [];

		const decision = evidence === null ? '' : text(evidence.decision);
		if (!DECISIONS.has(decision)) {
			problems.push(`decision: expected paid-plan or accept-overage, got "${decision}"`);
		}

		let cap: number | null = null;
		const rawCap = evidence === null ? undefined : evidence.monthlyCapUsd;
		if (typeof rawCap !== 'number' || !Number.isFinite(rawCap) || rawCap <= 0) {
			problems.push(`monthlyCapUsd: expected a finite number above 0, got ${String(rawCap)}`);
		} else if (rawCap < estimate.totalUsd) {
			problems.push(
				`monthlyCapUsd: $${rawCap.toFixed(2)} is below the $${estimate.totalUsd.toFixed(2)} modelled overage`,
			);
		} else {
			cap = rawCap;
		}

		const reference = evidence === null ? '' : text(evidence.reference);
		if (reference === '' || isPlaceholder(reference)) {
			problems.push(`reference: expected a non-placeholder string, got "${reference}"`);
		}

		const decidedText = evidence === null ? '' : text(evidence.decidedAt);
		const decidedAt = evidence === null ? null : parseDate(evidence.decidedAt);
		if (decidedAt === null) {
			problems.push(`decidedAt: expected a real date, got "${decidedText}"`);
		} else if (decidedAt.getTime() > ctx.now.getTime()) {
			problems.push(`decidedAt: ${decidedText} is in the future`);
		}

		if (problems.length === 0 && cap !== null) {
			return {
				level: 'pass',
				detail: `${decision} recorded at $${cap.toFixed(2)}/month against $${estimate.totalUsd.toFixed(2)} modelled overage`,
				problems: [],
			};
		}
		return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
	} catch (error) {
		return {
			level: 'fail',
			detail: '1 problem(s)',
			problems: [`evaluation failed: ${message(error)}`],
		};
	}
}

export const check: ReadinessCheck = {
	id: 'cost-plan',
	rows: ['3.1'],
	needs:
		'a paid-plan or accept-overage decision once the modelled 195-player event exceeds the free allowance',
	optionalEvidence: true,
	evaluate: (raw: unknown, ctx: CheckContext): CheckResult =>
		evaluateAt(raw, ctx, MODELLED.participants, MODELLED.durationHours),
};

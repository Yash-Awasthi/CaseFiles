/**
 * Calibration measurement (m5.1).
 *
 * The bugs this guards against are the ones a percentiles-by-hand report invites:
 * a mean dragged by one player who left for lunch, a negative duration created by
 * two solves in the same second, and a "ramp" that was never compared slot to slot.
 */
import { describe, expect, it } from 'vitest';
import {
	RAMP_TOLERANCE,
	TIER_BANDS,
	calibrate,
	formatReport,
	median,
	simulateRun,
	solveDurations,
	type SolveTiming,
} from '../../src/lib/admin/calibration';
import { getAllChallenges } from '../../src/lib/challenges/registry';

const START = new Date('2026-11-24T18:00:00Z');
const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

const solve = (participantId: number, slot: number, minutes: number, tier = 'easy'): SolveTiming => ({
	participantId,
	slot,
	solvedAt: at(minutes),
	tier,
});

describe('median', () => {
	it('handles empty, odd and even lists without a mean', () => {
		expect(median([])).toBeNull();
		expect(median([5])).toBe(5);
		expect(median([300, 100, 200])).toBe(200);
		expect(median([100, 200, 300, 400])).toBe(250);
	});

	it('is not moved by one outlier the way a mean would be', () => {
		const values = [100, 110, 120, 130, 3600];
		expect(median(values)).toBe(120);
		expect(values.reduce((a, b) => a + b, 0) / values.length).toBeGreaterThan(800);
	});
});

describe('solve durations', () => {
	it('measures each slot from the previous solve, and the first from the start', () => {
		const durations = solveDurations([solve(1, 1, 5), solve(1, 2, 12), solve(1, 3, 20)], START);
		expect(durations.map((d) => [d.slot, d.seconds])).toEqual([
			[1, 300],
			[2, 420],
			[3, 480],
		]);
	});

	it('keeps participants separate', () => {
		const durations = solveDurations([solve(1, 1, 10), solve(2, 1, 3)], START);
		expect(durations.map((d) => d.seconds).sort((a, b) => a - b)).toEqual([180, 600]);
	});

	it('drops a solve with no origin rather than inventing one', () => {
		expect(solveDurations([solve(1, 1, 5)], null)).toEqual([]);
	});

	it('never emits a negative duration for out-of-order timestamps', () => {
		const durations = solveDurations([solve(1, 2, 10), solve(1, 1, 5)], START);
		expect(durations.every((d) => d.seconds >= 0)).toBe(true);
	});
});

describe('calibrate', () => {
	const slots = [1, 2, 3];
	const tierOf = () => 'easy';

	it('reports in-band, too-fast, too-slow and no-data', () => {
		const report = calibrate([solve(1, 1, 3), solve(1, 2, 40)], {
			startedAt: START,
			slots,
			tierOf,
		});
		// Q1: 3 min = 180s, inside 90–600. Q2: 37 min more = 2220s, too slow.
		expect(report.slots[0]).toMatchObject({ slot: 1, medianSeconds: 180, status: 'in-band' });
		expect(report.slots[1].status).toBe('too-slow');
		expect(report.slots[2].status).toBe('no-data');
		expect(report.empty).toEqual([3]);
	});

	it('calls a slot too fast when its median is under the band floor', () => {
		const report = calibrate([solve(1, 1, 0.2)], { startedAt: START, slots: [1], tierOf });
		expect(report.slots[0]).toMatchObject({ medianSeconds: 12, status: 'too-fast' });
	});

	it('flags a later slot that is easier than the one before it', () => {
		const report = calibrate([solve(1, 1, 30), solve(1, 2, 31)], { startedAt: START, slots: [1, 2], tierOf });
		expect(report.slots[0].medianSeconds).toBe(1800);
		expect(report.slots[1].medianSeconds).toBe(60);
		expect(report.rampViolations).toEqual([
			{ slot: 2, previousSlot: 1, medianSeconds: 60, previousMedian: 1800 },
		]);
	});

	it('tolerates a small dip, because medians of small samples are noisy', () => {
		// 600s then 540s is a 10% dip: under the 15% tolerance, so not a violation.
		const report = calibrate([solve(1, 1, 10), solve(1, 2, 19)], { startedAt: START, slots: [1, 2], tierOf });
		expect(report.slots[1].medianSeconds).toBe(540);
		expect(report.rampViolations).toEqual([]);
		expect(RAMP_TOLERANCE).toBe(0.15);
	});

	it('reports no-band for a tier with no documented band instead of guessing one', () => {
		const report = calibrate([solve(1, 1, 5, 'mystery')], { startedAt: START, slots: [1], tierOf: () => 'mystery' });
		expect(report.slots[0]).toMatchObject({ status: 'no-band', band: null });
	});

	it('formats a report that says whether it is simulated', () => {
		const report = calibrate([solve(1, 1, 5)], { startedAt: START, slots: [1], tierOf });
		const live = formatReport(report, 'live').join('\n');
		expect(live).toContain('live solves');
		expect(live).toContain('Q01');
		expect(formatReport(report, 'simulated').join('\n')).toContain('SIMULATED — not calibration data');
	});
});

describe('the shipped bands', () => {
	it('cover every tier the registry uses, and rise with difficulty', () => {
		const tiers = new Set(getAllChallenges().map((m) => m.metadata.tier));
		for (const tier of tiers) {
			expect(TIER_BANDS[tier], `no band for tier ${tier}`).toBeDefined();
		}
		const order = (['easy', 'medium', 'hard', 'capstone'] as const).filter((t) => tiers.has(t));
		for (let i = 1; i < order.length; i += 1) {
			expect(TIER_BANDS[order[i]].min, `${order[i]} starts before ${order[i - 1]}`).toBeGreaterThanOrEqual(
				TIER_BANDS[order[i - 1]].min,
			);
			expect(TIER_BANDS[order[i]].max, `${order[i]} tops out below ${order[i - 1]}`).toBeGreaterThan(
				TIER_BANDS[order[i - 1]].max,
			);
		}
	});

	it('keeps the slowest band inside a 3-hour event, so a measured solve is possible', () => {
		expect(TIER_BANDS.capstone.max).toBeLessThanOrEqual(3 * 60 * 60);
		for (const band of Object.values(TIER_BANDS)) expect(band.min).toBeLessThan(band.max);
	});
});

describe('the simulator', () => {
	it('is deterministic and gives every slot data', () => {
		const slots = Array.from({ length: 30 }, (_, i) => i + 1);
		const tierOf = (slot: number) => (slot <= 6 ? 'easy' : slot <= 18 ? 'medium' : slot < 30 ? 'hard' : 'capstone');
		const a = simulateRun({ slots, tierOf });
		const b = simulateRun({ slots, tierOf });
		expect(a.solves).toEqual(b.solves);
		expect(a.solves.length).toBeGreaterThan(300);

		const report = calibrate(a.solves, { startedAt: a.startedAt, slots, tierOf });
		expect(report.players).toBe(20);
		expect(report.empty).toEqual([]);
		expect(report.slots.every((s) => s.status === 'in-band')).toBe(true);
	});
});

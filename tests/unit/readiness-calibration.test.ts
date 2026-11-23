import { describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/calibration';
import type { CheckContext } from '../../scripts/lib/readiness/types';
import { TIER_BANDS } from '../../src/lib/admin/calibration';

const now = new Date('2026-11-26T00:00:00Z');
const ctx: CheckContext = { root: '.', now, evidencePath: 'ops/readiness/calibration.json' };

function tierOf(slot: number): string {
	if (slot <= 6) return 'easy';
	if (slot <= 18) return 'medium';
	if (slot <= 29) return 'hard';
	return 'capstone';
}

function slotEntry(slot: number): Record<string, unknown> {
	const tier = tierOf(slot);
	const band = TIER_BANDS[tier];
	return {
		slot,
		tier,
		solves: 20,
		medianSeconds: 214,
		band: { min: band.min, max: band.max },
		status: 'in-band',
	};
}

function slots(): Array<Record<string, unknown>> {
	return Array.from({ length: 30 }, (_, index) => slotEntry(index + 1));
}

function report(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		slug: 'case-files-rehearsal-2026',
		simulated: false,
		players: 20,
		slots: slots(),
		rampViolations: [],
		empty: [],
		...overrides,
	};
}

describe('calibration readiness check', () => {
	it('passes a non-simulated report with 30 calibrated slots', () => {
		const result = check.evaluate(report(), ctx);
		expect(result.level).toBe('pass');
		expect(result.problems).toEqual([]);
		expect(result.detail).toContain('30 slots');
		expect(result.detail).toContain('0 ramp violations');
	});

	it('fails a simulated run', () => {
		const result = check.evaluate(report({ simulated: true }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('simulated');
		expect(result.detail).toBe('1 problem(s)');
	});

	it('fails fewer than 20 players', () => {
		const result = check.evaluate(report({ players: 19 }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('players');
	});

	it('fails a slot with fewer than 20 real solves', () => {
		const list = slots();
		list[6].solves = 19;
		const result = check.evaluate(report({ slots: list }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('Q07');
		expect(result.problems.join(' ')).toContain('20 required');
	});

	it('fails a slot with no data', () => {
		const list = slots();
		list[6].status = 'no-data';
		const result = check.evaluate(report({ slots: list }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('no-data');
	});

	it('fails when a slot is missing', () => {
		const list = slots();
		list.splice(11, 1);
		const result = check.evaluate(report({ slots: list }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('missing');
	});

	it('fails a duplicate slot number', () => {
		const list = slots();
		list[1].slot = 1;
		const result = check.evaluate(report({ slots: list }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('duplicate');
	});

	it('fails a report that lists empty slots', () => {
		const result = check.evaluate(report({ empty: [3] }), ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('empty');
		expect(result.problems.join(' ')).toContain('3');
	});

	it('fails a non-object report without throwing', () => {
		expect(() => check.evaluate('nonsense', ctx)).not.toThrow();
		const result = check.evaluate('nonsense', ctx);
		expect(result.level).toBe('fail');
		expect(result.problems.join(' ')).toContain('not an object');
	});
});

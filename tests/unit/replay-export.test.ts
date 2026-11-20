/**
 * Replay export rules (item 4 of the wrap): an arbitrary finished event, never a
 * live one, and a ranking that is the SQL order rather than a re-sort.
 */
import { describe, expect, it } from 'vitest';
import {
	FINISHED_STATES,
	NotFinishedError,
	assertFinished,
	assertSlug,
	standingsFromRows,
} from '../../src/lib/replay/export';

describe('replay export', () => {
	it('accepts only published or archived events', () => {
		for (const state of FINISHED_STATES) {
			expect(() => assertFinished('case-files-2026', state)).not.toThrow();
		}
		for (const state of ['READY', 'LIVE', 'FROZEN', 'REVIEW', 'DRAFT']) {
			expect(() => assertFinished('case-files-2026', state)).toThrow(NotFinishedError);
		}
	});

	it('names the event and the state in the refusal', () => {
		try {
			assertFinished('case-files-2026', 'LIVE');
			throw new Error('should have thrown');
		} catch (e) {
			expect(e).toBeInstanceOf(NotFinishedError);
			expect(String(e)).toContain('case-files-2026');
			expect(String(e)).toContain('LIVE');
			expect(String(e)).toContain('RESULTS_PUBLISHED');
		}
	});

	it('ranks by row order and converts milli-points once', () => {
		const standings = standingsFromRows([
			{ rollNumber: 25_115_003, scoreMilli: 812_500, solveCount: 30 },
			{ rollNumber: 25_115_000, scoreMilli: 400_000, solveCount: 12 },
		]);
		expect(standings).toEqual([
			{ rank: 1, rollNumber: 25_115_003, scoreMilli: 812_500, score: 812.5, solveCount: 30 },
			{ rank: 2, rollNumber: 25_115_000, scoreMilli: 400_000, score: 400, solveCount: 12 },
		]);
	});

	it('rejects a slug that could break out of the SQL string', () => {
		expect(() => assertSlug('case-files-2026')).not.toThrow();
		for (const bad of ["x'; DROP TABLE events; --", 'Case-Files', '', 'a/b', '-lead']) {
			expect(() => assertSlug(bad), bad).toThrow();
		}
	});
});

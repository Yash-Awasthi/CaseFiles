import { describe, expect, it } from 'vitest';
import type { EventRow } from '../../src/lib/auth/types';
import { attributionCoverage, checkOwnershipMap } from '../../src/lib/challenges/preflight';
import { REAL_CHALLENGES } from '../../src/lib/challenges/real-challenges';

const ENV = { EVENT_SECRET: 'phase5-test-secret-DO-NOT-USE-00000000' };
const EVENT = {
	id: 1,
	name: 'Case Files',
	slug: 'case-files-dev-2026',
	state: 'READY',
	startedAt: null,
	durationSeconds: 3600,
	secretVersion: 'v1',
	createdAt: new Date('2026-06-01T00:00:00Z'),
	keepData: false,
	endedAt: null,
	purgedAt: null,
} as unknown as EventRow;

const ATTRIBUTION_SLOTS = REAL_CHALLENGES.filter((m) => m.metadata.attributionEnabled).map(
	(m) => m.metadata.slot,
);

describe('ownership map structure', () => {
	it('accepts a map that covers every roll exactly once with normalized keys', () => {
		const map = new Map([
			['alpha', 1],
			['beta', 2],
		]);
		expect(checkOwnershipMap(7, map, [1, 2])).toEqual([]);
	});

	it('reports the size mismatch before anything else', () => {
		const problems = checkOwnershipMap(7, new Map([['alpha', 1]]), [1, 2]);
		expect(problems[0]).toEqual({ slot: 7, problem: 'map has 1 answers for 2 players' });
	});

	it('rejects a key that is not normalized', () => {
		const problems = checkOwnershipMap(7, new Map([[' Alpha ', 1]]), [1]);
		expect(problems).toContainEqual({ slot: 7, problem: 'key " Alpha " is not normalized' });
	});

	it('rejects an empty key', () => {
		const problems = checkOwnershipMap(7, new Map([['', 1]]), [1]);
		expect(problems).toContainEqual({ slot: 7, problem: 'key "" is not normalized' });
	});

	it('reports a roll that owns no answer', () => {
		const problems = checkOwnershipMap(7, new Map([['alpha', 1]]), [1, 2]);
		expect(problems).toContainEqual({ slot: 7, problem: 'roll 2 owns no answer' });
	});

	it('reports a roll that owns more than one answer', () => {
		const problems = checkOwnershipMap(
			7,
			new Map([
				['alpha', 1],
				['beta', 1],
			]),
			[1],
		);
		expect(problems).toContainEqual({ slot: 7, problem: 'roll 1 owns 2 answers' });
	});

	it('reports a roll that is not on the roster', () => {
		const problems = checkOwnershipMap(7, new Map([['alpha', 9]]), [1]);
		expect(problems).toContainEqual({ slot: 7, problem: 'roll 9 is not on the roster' });
		expect(problems).toContainEqual({ slot: 7, problem: 'roll 1 owns no answer' });
	});
});

describe('start-time attribution coverage', () => {
	it('refuses an event with no participants', async () => {
		expect(await attributionCoverage(ENV, EVENT, [])).toEqual([
			{ slot: 0, problem: 'the event has no participants' },
		]);
	});

	it('builds a complete map for every attribution slot of a real roster', async () => {
		expect(ATTRIBUTION_SLOTS.length).toBeGreaterThan(0);
		expect(await attributionCoverage(ENV, EVENT, [25_115_000, 25_115_001])).toEqual([]);
	});
});

/**
 * Roster beyond 195 (m5.5): the codename pool is 1,000 unique names, the mapping
 * is a bijection across that range, and the capacity the event creator enforces
 * matches the pool.
 */
import { describe, expect, it } from 'vitest';
import {
	CODENAME_CAPACITY,
	CODENAME_POOL,
	EXTENDED_CODENAMES,
	getAllCodenames,
	getCodename,
} from '../../challenges/shared/codenames';

describe('codename pool', () => {
	it('is exactly 1,000 names', () => {
		expect(CODENAME_CAPACITY).toBe(1000);
		expect(EXTENDED_CODENAMES).toHaveLength(1000);
	});

	it('is collision-free', () => {
		expect(new Set(EXTENDED_CODENAMES).size).toBe(EXTENDED_CODENAMES.length);
	});

	it('keeps the 195 curated names first, unchanged', () => {
		expect(CODENAME_POOL).toHaveLength(195);
		expect(EXTENDED_CODENAMES.slice(0, 195)).toEqual([...CODENAME_POOL]);
	});

	it('gives 1,000 consecutive rolls 1,000 different names', () => {
		const seen = new Set<string>();
		for (let roll = 1; roll <= 1000; roll++) seen.add(getCodename(roll));
		expect(seen.size).toBe(1000);
	});

	it('stays unique at the dev roll range and is stable per roll', () => {
		for (let i = 0; i < 116; i++) {
			const roll = 25_115_000 + i;
			expect(getCodename(roll)).toBe(getCodename(roll));
		}
		const dev = new Set(Array.from({ length: 116 }, (_, i) => getCodename(25_115_000 + i)));
		expect(dev.size).toBe(116);
	});

	it('getAllCodenames returns the full pool as a fresh array', () => {
		const all = getAllCodenames();
		expect(all).toHaveLength(1000);
		all.pop();
		expect(getAllCodenames()).toHaveLength(1000);
	});
});

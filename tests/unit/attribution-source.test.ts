/**
 * One attribution source of truth.
 *
 * Three places could state which slots are attribution-enabled: the real
 * challenge modules (`challenges/*​/index.ts`), the dev seed
 * (`scripts/seed-dev.sql`) and the shared test constant
 * (`tests/helpers/attribution.ts`, which the deleted dev fixtures used to own).
 * They drifted once — the fixtures said `[8, 16]` while production had seven
 * slots. This test fails whenever any of them disagrees with the modules.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ATTRIBUTION_SLOTS } from '../helpers/attribution';
import { REAL_CHALLENGES } from '../../src/lib/challenges/real-challenges';

/** Slots whose real module sets `attributionEnabled: true`, in slot order. */
const FROM_MODULES = REAL_CHALLENGES.filter(
	(m) => m.metadata.attributionEnabled,
).map((m) => m.metadata.slot);

/**
 * Read the attribution list out of the dev seed's challenge insert, i.e. the
 * `CASE WHEN n IN (…) THEN 1 ELSE 0 END` that fills `attribution_enabled`.
 */
function seedAttributionSlots(): number[] {
	const sql = readFileSync('scripts/seed-dev.sql', 'utf8');
	const insert = sql.indexOf('INSERT INTO challenges');
	expect(insert, 'seed-dev.sql must seed the challenges table').toBeGreaterThan(-1);
	const match = /attribution_enabled[\s\S]*?CASE WHEN n IN \(([\d,\s]+)\)/.exec(
		sql.slice(insert),
	);
	expect(match, 'seed must express attribution_enabled as `n IN (…)`').not.toBeNull();
	return match![1]
		.split(',')
		.map((s) => Number(s.trim()))
		.sort((a, b) => a - b);
}

describe('attribution slots have one source of truth', () => {
	it('the real modules enable attribution on exactly seven slots', () => {
		expect(FROM_MODULES).toEqual([8, 15, 16, 17, 27, 28, 29]);
	});

	it('the dev seed lists the same slots as the modules', () => {
		expect(seedAttributionSlots()).toEqual(FROM_MODULES);
	});

	it('the placeholder fixtures derive their flag from the modules', () => {
		expect([...ATTRIBUTION_SLOTS]).toEqual(FROM_MODULES);
	});
});

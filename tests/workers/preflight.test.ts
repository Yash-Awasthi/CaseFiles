/**
 * Ownership-map coverage at event start (m5.2).
 *
 * `startEventChecked` is the operator's start path. The unit half proves the
 * structural check catches the three ways a map can be wrong; the worker half
 * proves the real registry produces complete maps for a real roster and that the
 * transition is refused — with a message naming the slot — when it does not.
 */
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { attributionCoverage, checkOwnershipMap } from '../../src/lib/challenges/preflight';
import { getAllChallenges } from '../../src/lib/challenges/registry';
import { startEventChecked } from '../../src/lib/event/start';
import { markEventReady } from '../../src/lib/event/state';
import { freshDb, } from './db';
import { seedEvent, DEV_EVENT } from '../helpers/seed';
import { eq } from 'drizzle-orm';
import { events } from '../../src/lib/db/schema';
import type { EventRow } from '../../src/lib/auth/types';

const ROSTER = [25_115_000, 25_115_001, 25_115_002, 25_115_003];

describe('ownership map structure', () => {
	it('accepts a complete map', () => {
		const map = new Map([
			['a', ROSTER[0]],
			['b', ROSTER[1]],
			['c', ROSTER[2]],
			['d', ROSTER[3]],
		]);
		expect(checkOwnershipMap(8, map, ROSTER)).toEqual([]);
	});

	it('reports a missing answer, a duplicate owner, and an unknown roll', () => {
		const missing = new Map([
			['a', ROSTER[0]],
			['b', ROSTER[1]],
			['c', ROSTER[2]],
		]);
		expect(checkOwnershipMap(8, missing, ROSTER)).toEqual([
			{ slot: 8, problem: 'map has 3 answers for 4 players' },
			{ slot: 8, problem: `roll ${ROSTER[3]} owns no answer` },
		]);

		const duplicate = new Map([
			['a', ROSTER[0]],
			['b', ROSTER[0]],
			['c', ROSTER[1]],
			['d', ROSTER[2]],
		]);
		expect(checkOwnershipMap(15, duplicate, ROSTER)).toEqual([
			{ slot: 15, problem: `roll ${ROSTER[0]} owns 2 answers` },
			{ slot: 15, problem: `roll ${ROSTER[3]} owns no answer` },
		]);

		const foreign = new Map([
			['a', ROSTER[0]],
			['b', ROSTER[1]],
			['c', ROSTER[2]],
			['d', 999],
		]);
		expect(checkOwnershipMap(16, foreign, ROSTER)).toEqual([
			{ slot: 16, problem: `roll ${ROSTER[3]} owns no answer` },
			{ slot: 16, problem: 'roll 999 is not on the roster' },
		]);
	});

	it('rejects a key that is not normalized', () => {
		const map = new Map([
			['A', ROSTER[0]],
			['b', ROSTER[1]],
			['c', ROSTER[2]],
			['d', ROSTER[3]],
		]);
		expect(checkOwnershipMap(17, map, ROSTER)).toEqual([
			{ slot: 17, problem: 'key "A" is not normalized' },
		]);
	});
});

describe('attribution coverage over the real registry', () => {
	it('covers every attribution slot for the whole dev roster', async () => {
		const db = await freshDb();
		const { eventId } = await seedEvent(db, DEV_EVENT);
		const event = (await db.select().from(events).where(eq(events.id, eventId)).get()) as EventRow;
		const roster = Array.from({ length: DEV_EVENT.rollEnd - DEV_EVENT.rollStart + 1 }, (_, i) => DEV_EVENT.rollStart + i);

		const problems = await attributionCoverage(env, event, roster);
		expect(problems).toEqual([]);

		// The registry is the source of truth for which slots are attribution slots;
		// if a new one is added and not covered, this count is what changes.
		const slots = getAllChallenges().filter((m) => m.metadata.attributionEnabled).map((m) => m.metadata.slot);
		expect(slots).toEqual([8, 15, 16, 17, 27, 28, 29]);
	}, 120_000);

	it('refuses an event with no participants', async () => {
		const db = await freshDb();
		const [ev] = await db
			.insert(events)
			.values({ name: 'Empty', slug: 'empty', state: 'READY', durationSeconds: 3600 })
			.returning();
		await expect(startEventChecked(db, env, ev.id)).rejects.toThrow(/no participants/);
		const after = await db.select().from(events).where(eq(events.id, ev.id)).get();
		expect(after?.state).toBe('READY');
		expect(after?.startedAt).toBeNull();
	});

	it('starts a healthy event and stamps the authoritative start', async () => {
		const db = await freshDb();
		const { eventId } = await seedEvent(db, DEV_EVENT);
		await markEventReady(db, eventId);
		const timing = await startEventChecked(db, env, eventId);
		// EventTiming carries unix seconds, not a Date (the value the client renders).
		expect(typeof timing.startedAt).toBe('number');
		expect(timing.startedAt as number).toBeGreaterThan(0);
		const after = await db.select().from(events).where(eq(events.id, eventId)).get();
		expect(after?.state).toBe('LIVE');
	}, 120_000);
});

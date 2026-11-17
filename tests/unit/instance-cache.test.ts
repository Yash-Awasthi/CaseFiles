/**
 * The per-isolate generation cache (m3.3).
 *
 * Two things must hold forever: a hit returns the *same* instance the engine
 * would have produced (the cache is transparent), and a changed roster or secret
 * version can never be served from a stale entry (a stale attribution answer
 * would be a wrong answer, not just an old page).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { cachedChallenge, resetChallengeCaches } from '../../src/lib/challenges/instance-cache';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';

const ENV = { EVENT_SECRET: 'test-secret-DO-NOT-USE-00000000000' } as unknown as Env;
const EVENT = { id: 7, slug: 'case-71c-cache', secretVersion: 'v1' } as never;
const ROLLS = Array.from({ length: 20 }, (_, i) => 25_115_000 + i);
const SLOT = 26;

const context = (rollNumber: number, roster = ROLLS) => ({
	env: ENV,
	event: EVENT,
	rollNumber,
	roster,
});

describe('challenge instance cache', () => {
	beforeEach(() => resetChallengeCaches());

	it('returns the same bytes as an uncached generation', async () => {
		const direct = await generateChallengeForParticipant(context(ROLLS[0]) as never, SLOT);
		const cached = await cachedChallenge(context(ROLLS[0]), SLOT);
		expect(cached.cached).toBe(false);
		expect(cached.instance.publicData).toEqual(direct.instance.publicData);
		expect(cached.instance.privateData).toEqual(direct.instance.privateData);
	});

	it('serves a second call from the cache without regenerating', async () => {
		const first = await cachedChallenge(context(ROLLS[1]), SLOT);
		const second = await cachedChallenge(context(ROLLS[1]), SLOT);
		expect(first.cached).toBe(false);
		expect(second.cached).toBe(true);
		// Identity, not equality: a regenerated instance would be a new object with
		// the same values, and would mean the cache is doing nothing for Q26's 400 files.
		expect(second.instance).toBe(first.instance);
	});

	it('is much cheaper on a hit', async () => {
		await cachedChallenge(context(ROLLS[2]), SLOT);
		const start = performance.now();
		for (let i = 0; i < 200; i++) await cachedChallenge(context(ROLLS[2]), SLOT);
		const hit = (performance.now() - start) / 200;

		const coldStart = performance.now();
		await generateChallengeForParticipant(context(ROLLS[3]) as never, SLOT);
		const cold = performance.now() - coldStart;

		expect(cold).toBeGreaterThan(0);
		expect(hit).toBeLessThan(cold);
	});

	it('keeps participants apart', async () => {
		const a = await cachedChallenge(context(ROLLS[4]), SLOT);
		const b = await cachedChallenge(context(ROLLS[5]), SLOT);
		expect(b.cached).toBe(false);
		expect(a.instance.privateData).not.toEqual(b.instance.privateData);
	});

	it('cannot be fooled by a changed roster', async () => {
		// A changed roster must miss the cache, whether or not this particular slot'''s
		// answer happens to move; the key is what is under test here.
		await cachedChallenge(context(ROLLS[6]), SLOT);
		const after = await cachedChallenge(context(ROLLS[6], ROLLS.slice(0, 19)), SLOT);
		expect(after.cached).toBe(false);
	expect(after.instance.privateData).toEqual((await generateChallengeForParticipant(context(ROLLS[6], ROLLS.slice(0, 19)) as never, SLOT)).instance.privateData);
	});

	it('keeps events apart', async () => {
		await cachedChallenge(context(ROLLS[7]), SLOT);
		const otherEvent = { ...context(ROLLS[7]), event: { ...(EVENT as object), id: 8 } as never };
		const other = await cachedChallenge(otherEvent, SLOT);
		expect(other.cached).toBe(false);
	});
});

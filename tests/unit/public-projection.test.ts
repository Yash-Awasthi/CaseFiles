/**
 * The public/private boundary, asserted instead of assumed (m2.1.3).
 *
 * `getPublicChallengeData` is the only path a route uses to serialise a challenge
 * to the browser. Everything below generates all 30 slots for several participants
 * and then searches the *serialised* public payload for two separate failures:
 *
 *   1. a forbidden key anywhere in the tree (privateData, answer, ownership, …),
 *      which means the projection started copying rather than constructing; and
 *   2. the participant's actual private answer as a substring, which catches the
 *      same leak arriving through a challenge module's own publicData — the case
 *      the key check cannot see, because a module is free to name its fields.
 *
 * Both checks run over the JSON text, not the object, so a value buried in a
 * nested array or stringified blob is found too.
 */
import { describe, expect, it } from 'vitest';
import { generateChallengeForParticipant, getPublicChallengeData } from '../../src/lib/challenges/engine';
import { TOTAL_SLOTS } from '../../src/lib/challenges/registry';
import { REAL_CHALLENGES } from '../../src/lib/challenges/real-challenges';

const env = { EVENT_SECRET: 'public-projection-test-secret'.padEnd(64, '0') };
const roster = Array.from({ length: 116 }, (_, i) => i + 1);
const event = { slug: 'case-files-dev-2026', secretVersion: 'v1' };

/** Keys that must never appear in a browser payload, at any depth. */
const FORBIDDEN_KEYS = [
	'privateData',
	'answer',
	'ownership',
	'ownershipMap',
	'attributionAnswer',
	'seed',
	'challengeSeed',
	'eventKey',
	'participantSeed',
];

function keysOf(value: unknown, into = new Set<string>()): Set<string> {
	if (Array.isArray(value)) {
		for (const item of value) keysOf(item, into);
	} else if (value && typeof value === 'object') {
		for (const [key, child] of Object.entries(value)) {
			into.add(key);
			keysOf(child, into);
		}
	}
	return into;
}

describe('public challenge projection', () => {
	// Three rolls, chosen so that the attribution slots are exercised with three
	// different assigned answers rather than one repeated value.
	const rolls = [1, 58, 116];

	it('exposes no private key for any slot and any participant', async () => {
		const offenders: string[] = [];
		for (const rollNumber of rolls) {
			for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
				const publicData = await getPublicChallengeData({ env, event, rollNumber, roster }, slot);
				for (const key of keysOf(publicData)) {
					if (FORBIDDEN_KEYS.includes(key)) offenders.push(`slot ${slot} roll ${rollNumber}: key ${key}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	/**
	 * The threat this page model has to survive is a player reading someone ELSE's
	 * answer out of their own payload — not their own. A fixed-answer slot may
	 * legitimately contain its answer (slot 4's registry index is a five-row lookup
	 * whose point is finding the right row; slot 1 prints the player's codename),
	 * so "the answer must not appear" is not an invariant this casebook has.
	 * "Another player's personalised answer must not appear" is.
	 */
	it('never contains another participant’s personalised answer', async () => {
		const offenders: string[] = [];
		for (const slot of Array.from({ length: TOTAL_SLOTS }, (_, i) => i + 1)) {
			const mine = { env, event, rollNumber: rolls[0], roster };
			const answers = new Map<number, string>();
			for (const rollNumber of rolls) {
				const { instance } = await generateChallengeForParticipant({ env, event, rollNumber, roster }, slot);
				const answer = (instance.privateData as { answer?: unknown }).answer;
				if (typeof answer === 'string' && answer.length >= 4) answers.set(rollNumber, answer);
			}
			const serialised = JSON.stringify(await getPublicChallengeData(mine, slot)).toLowerCase();
			for (const [rollNumber, answer] of answers) {
				if (rollNumber === rolls[0]) continue;
				// A fixed-answer slot gives every player the same string; that is the
				// sharing decision recorded in docs/ANSWER-MODEL.md, not a projection leak.
				if (answers.get(rolls[0]) === answer) continue;
				if (serialised.includes(answer.toLowerCase())) {
					offenders.push(`slot ${slot}: roll ${rolls[0]}'s payload contains roll ${rollNumber}'s answer ${JSON.stringify(answer)}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	it('never contains the assigned attribution answer on an attribution slot', async () => {
		const offenders: string[] = [];
		for (const module of REAL_CHALLENGES) {
			if (!module.metadata.attributionEnabled) continue;
			const slot = module.metadata.slot;
			for (const rollNumber of rolls) {
				const ctx = { env, event, rollNumber, roster };
				const { instance } = await generateChallengeForParticipant(ctx, slot);
				const answer = (instance.privateData as { answer?: unknown }).answer;
				expect(typeof answer).toBe('string');
				const serialised = JSON.stringify(await getPublicChallengeData(ctx, slot)).toLowerCase();
				if (serialised.includes(String(answer).toLowerCase())) offenders.push(`slot ${slot} roll ${rollNumber}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('is deterministic: the same inputs serialize to identical bytes', async () => {
		// Determinism is what makes the per-participant artefacts cacheable (m3.4)
		// and what makes "the page changed for no reason" a real defect.
		for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
			const ctx = { env, event, rollNumber: 7, roster };
			const first = JSON.stringify(await getPublicChallengeData(ctx, slot));
			const second = JSON.stringify(await getPublicChallengeData(ctx, slot));
			expect(second, `slot ${slot}`).toBe(first);
		}
	});
});

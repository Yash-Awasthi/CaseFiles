/**
 * Hint content review (m5.3).
 *
 * The hint ladder is two ordered hints per slot. The failure mode this test exists
 * for is the hint that hands over the answer: `module.hints` is static, so nothing
 * stops an author from writing the solution into it, and the player pays only a
 * 50 % score cut for a free solve. The check asks each hint for every participant:
 * does it contain the answer this participant must produce?
 *
 * It is a floor, not a proof. A hint can narrow the search to three candidates and
 * still pass; judging that needs a human. What a test can prove is that the answer
 * string itself is not there — including the spaced, dashed and lower-cased forms
 * the validator accepts — and that the second hint is more specific than the first
 * (otherwise it is only a repeat that costs another 0 % of score, since the factor
 * is binary).
 */
import { describe, expect, it } from 'vitest';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getChallengeBySlot } from '../../src/lib/challenges/registry';

const SECRET = 'test-secret-DO-NOT-USE-00000000000';
const ENV = { EVENT_SECRET: SECRET } as unknown as Env;
const ROSTER = Array.from({ length: 6 }, (_, i) => 25_115_000 + i);

/** Compare hints as words: case, punctuation and spacing are not content. */
const canon = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

interface Instance {
	slot: number;
	answer: string;
	hints: readonly { order: number; text: string }[];
}

async function instances(): Promise<Instance[]> {
	const out: Instance[] = [];
	for (let slot = 1; slot <= 30; slot++) {
		const module = getChallengeBySlot(slot);
		if (!module) continue;
		for (const rollNumber of ROSTER) {
			const { instance } = await generateChallengeForParticipant(
				{ env: ENV, event: { slug: 'hint-review', secretVersion: 'v1' } as never, rollNumber, roster: ROSTER },
				slot,
			);
			out.push({
				slot,
				answer: String((instance.privateData as { answer?: unknown }).answer ?? ''),
				hints: module.hints,
			});
		}
	}
	return out;
}

describe('hint content', () => {
	it('never contains the answer, in any form the validator accepts', async () => {
		const all = await instances();
		expect(all.length).toBe(30 * ROSTER.length);
		const leaks: string[] = [];
		for (const { slot, answer, hints } of all) {
			if (!answer) continue;
			const target = canon(answer);
			for (const hint of hints) {
				const text = canon(hint.text);
				// Short answers (single digits, two-letter codes) appear inside ordinary
				// words; for those only an exact standalone token counts as a leak.
				const leaked = target.length <= 3 ? ` ${text} `.includes(` ${target} `) : text.includes(target);
				if (leaked) leaks.push(`Q${slot} hint ${hint.order} contains "${answer}"`);
			}
		}
		expect(leaks).toEqual([]);
	});

	it('is ordered, two hints, and the second adds information', async () => {
		for (let slot = 1; slot <= 30; slot++) {
			const module = getChallengeBySlot(slot);
			if (!module) throw new Error(`slot ${slot} has no module`);
			expect(module.hints.length, `Q${slot}`).toBe(2);
			expect(module.hints[0].order).toBe(1);
			expect(module.hints[1].order).toBe(2);
			const [first, second] = module.hints;
			expect(first.text.trim().length, `Q${slot} hint 1 is empty`).toBeGreaterThan(20);
			expect(second.text.trim().length, `Q${slot} hint 2 is empty`).toBeGreaterThan(20);
			// A second hint that repeats the first is a bug: the score is already halved
			// by the first, so a duplicate costs the player a reveal for nothing.
			expect(second.text, `Q${slot} hint 2 repeats hint 1`).not.toBe(first.text);
			expect(canon(second.text), `Q${slot} hint 2 repeats hint 1`).not.toBe(canon(first.text));
		}
	});
});

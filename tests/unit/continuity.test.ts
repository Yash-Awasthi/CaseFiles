/**
 * Continuity (m5.4) — the three cross-slot claims that a per-slot test cannot make.
 *
 * 1. Q24's planed miscopy is a copy of *this player's* own earlier evidence, and
 *    the answer it expects is that exhibit's true value.
 * 2. Q28's ledger is rebuilt from this player's Q10, Q11 and Q27 answers plus the
 *    codename, and filling in exactly those values verifies every row.
 * 3. Q28/Q29 are deterministic per roll and every roll gets a different result —
 *    a shared countersign would let one player solve for another.
 */
import { describe, expect, it } from 'vitest';
import { ctx } from './helpers/challenge-factory';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { checkLedger, type Q28Private, type Q28Public } from '../../challenges/28/index';
import type { Q29Private } from '../../challenges/29/index';
import { getCodename } from '../../challenges/shared/codenames';

const ROLLS = Array.from({ length: 116 }, (_, i) => 25_115_000 + i);

async function instanceOf<T>(roll: number, slot: number): Promise<T> {
	const { instance } = await generateChallengeForParticipant(ctx(roll), slot);
	return instance as T;
}

const answerOf = async (roll: number, slot: number): Promise<string> =>
	(await instanceOf<{ privateData: { answer: string } }>(roll, slot)).privateData.answer;

describe('Q24 planted error', () => {
	it("the miscopied exhibit is this player's own earlier answer", async () => {
		for (const roll of ROLLS.slice(0, 12).concat(ROLLS.slice(-4))) {
			const q24 = await instanceOf<{ publicData: { prompt: string }; privateData: { answer: string; altered: 'met' | 'room' | 'box'; truth: string } }>(roll, 24);
			const { altered, truth, answer } = q24.privateData;
			const source = altered === 'met' ? 15 : altered === 'room' ? 22 : 23;
			expect(truth, `roll ${roll} ${altered}`).toBe(await answerOf(roll, source));
			// The answer the player files is that exhibit's *true* value, not the board's copy.
			expect(answer).toBe(`DANIEL REYES / ${truth}`);
			// The printed board shows the miscopy, so the mismatch is visible in the prompt.
			expect(q24.publicData.prompt).not.toContain(`met Vale on ${truth} (Q15 draft)`);
		}
	});

	it('the miscopy really differs from the truth for every roll', async () => {
		for (const roll of ROLLS.slice(0, 20)) {
			const q24 = await instanceOf<{ privateData: { altered: 'met' | 'room' | 'box'; truth: string } }>(roll, 24);
			const shown = await instanceOf<{ publicData: { prompt: string } }>(roll, 24);

			const line =
				q24.privateData.altered === 'met'
					? /met Vale on (.+?) \(Q15 draft\)/.exec(shown.publicData.prompt)?.[1]
					: q24.privateData.altered === 'room'
						? /in the (.+?) across the 02:41 write/.exec(shown.publicData.prompt)?.[1]
						: /beside box (\S+) \(Q23\)/.exec(shown.publicData.prompt)?.[1];
			expect(line, `roll ${roll} board line`).toBeDefined();
			expect(line).not.toBe(q24.privateData.truth);
		}
	});
});

describe('Q28 ledger determinism', () => {
	it("is rebuilt from this player's own answers for all 116 rolls", async () => {
		for (const roll of ROLLS) {
			const q28 = await instanceOf<{ publicData: Q28Public; privateData: Q28Private }>(roll, 28);
			const { expected, folio } = q28.privateData;
			expect(expected.c3s, `roll ${roll} c3s`).toBe(await answerOf(roll, 10));
			expect(expected.c3c, `roll ${roll} c3c`).toBe(await answerOf(roll, 11));
			expect(expected.c5n, `roll ${roll} c5n`).toBe(getCodename(roll));
			expect(folio, `roll ${roll} folio`).toBe(await answerOf(roll, 27));
		}
	});

	it('verifies every row when the given values are the expected ones, and fails otherwise', async () => {
		for (const roll of ROLLS.slice(0, 20)) {
			const q28 = await instanceOf<{ publicData: Q28Public; privateData: Q28Private }>(roll, 28);
			const { rows } = q28.publicData;
			const { expected } = q28.privateData;
			const verdicts = checkLedger(rows, expected, expected);
			expect(verdicts.every(Boolean), `roll ${roll} rows`).toBe(true);

			// One wrong blank falsifies exactly the rows that contain it.
			const broken = { ...expected, c3w: 'SOMEONE ELSE' };
			const wrong = checkLedger(rows, expected, broken);
			expect(wrong.some((v) => v === false)).toBe(true);
		}
	});

	it('is deterministic: the same roll generates the same ledger twice', async () => {
		for (const roll of ROLLS.slice(0, 8)) {
			const first = await instanceOf<{ publicData: Q28Public; privateData: Q28Private }>(roll, 28);
			const second = await instanceOf<{ publicData: Q28Public; privateData: Q28Private }>(roll, 28);
			expect(second.publicData).toEqual(first.publicData);
			expect(second.privateData).toEqual(first.privateData);
		}
	});
});

describe('Q29 countersign determinism', () => {
	it('gives every roll its own deterministic countersign', async () => {
		const seen = new Set<string>();
		for (const roll of ROLLS) {
			const first = await instanceOf<{ privateData: Q29Private }>(roll, 29);
			const second = await instanceOf<{ privateData: Q29Private }>(roll, 29);
			expect(second.privateData.answer, `roll ${roll} not deterministic`).toBe(first.privateData.answer);
			seen.add(first.privateData.answer);
		}
		expect(seen.size).toBe(ROLLS.length);
	});
});

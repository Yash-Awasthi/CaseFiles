import { describe, expect, it } from 'vitest';
import { generateChallengeForParticipant } from '../../src/lib/challenges';
import type { EventRow } from '../../src/lib/auth/types';
import {
	NotPracticeSlotError,
	PRACTICE_ROLL,
	PRACTICE_SLOTS,
	checkPracticeAnswer,
	isPracticeSlot,
	practiceChallenge,
	practiceContext,
	practiceEvidence,
	practiceIndex,
	practiceOpen,
} from '../../src/lib/practice';

const ENV = { EVENT_SECRET: 'phase5-test-secret-DO-NOT-USE-00000000' };
const EVENT = { slug: 'case-files-dev-2026', secretVersion: 'v1' };

describe('practice slots', () => {
	it('covers slots 1-10 only', () => {
		expect(PRACTICE_SLOTS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(isPracticeSlot(1)).toBe(true);
		expect(isPracticeSlot(10)).toBe(true);
		expect(isPracticeSlot(0)).toBe(false);
		expect(isPracticeSlot(11)).toBe(false);
	});

	it('builds a fixed single-player context', () => {
		const ctx = practiceContext(ENV, EVENT, 4);
		expect(ctx.rollNumber).toBe(PRACTICE_ROLL);
		expect(ctx.roster).toEqual([PRACTICE_ROLL]);
		expect(ctx.env).toBe(ENV);
		expect(ctx.event).toEqual({ slug: EVENT.slug, secretVersion: EVENT.secretVersion });
	});

	it('refuses a slot outside practice with a named error', () => {
		expect(() => practiceContext(ENV, EVENT, 11)).toThrow(NotPracticeSlotError);
		expect(() => practiceContext(ENV, EVENT, 11)).toThrow(/slot 11 is not in practice mode/);
	});

	it('lists every slot with the registry facts', () => {
		const rows = practiceIndex();
		expect(rows.map((row) => row.slot)).toEqual([...PRACTICE_SLOTS]);
		for (const row of rows) {
			expect(row.title.length).toBeGreaterThan(0);
			expect(row.tier.length).toBeGreaterThan(0);
			expect(row.basePoints).toBeGreaterThan(0);
		}
	});

	it('is open until the event is archived', () => {
		const open = (state: string) => practiceOpen({ state } as Pick<EventRow, 'state'>);
		expect(open('DRAFT')).toBe(true);
		expect(open('LIVE')).toBe(true);
		expect(open('RESULTS_PUBLISHED')).toBe(true);
		expect(open('ARCHIVED')).toBe(false);
	});
});

describe('practice evidence sheet', () => {
	it('turns camelCase and snake_case keys into sentence labels', () => {
		expect(
			practiceEvidence({ accessCode: 'K7PD-XQ3M', snake_key: 42, v2Value: true }),
		).toEqual([
			{ label: 'Access code', value: 'K7PD-XQ3M' },
			{ label: 'Snake key', value: '42' },
			{ label: 'V2 value', value: 'true' },
		]);
	});

	it('skips nulls, undefined values, arrays and objects', () => {
		expect(
			practiceEvidence({
				keep: 'yes',
				skipNull: null,
				skipUndefined: undefined,
				skipArray: [1, 2],
				skipObject: { a: 1 },
			}),
		).toEqual([{ label: 'Keep', value: 'yes' }]);
	});

	it('returns an empty sheet for an empty payload', () => {
		expect(practiceEvidence({})).toEqual([]);
	});
});

describe('practice generation and checking', () => {
	it('generates the same public data on every visit', async () => {
		const first = await practiceChallenge(ENV, EVENT, 2);
		const second = await practiceChallenge(ENV, EVENT, 2);
		expect(first).toEqual(second);
	});

	it('accepts the correct answer for the fixed seed', async () => {
		const slot = 2;
		const { instance } = await generateChallengeForParticipant(practiceContext(ENV, EVENT, slot), slot);
		const answer = (instance.privateData as { answer: string }).answer;
		expect(await checkPracticeAnswer(ENV, EVENT, slot, answer)).toEqual({ correct: true, slot });
	});

	it('rejects a wrong answer without persisting anything', async () => {
		expect(await checkPracticeAnswer(ENV, EVENT, 2, 'definitely-not-the-answer')).toEqual({
			correct: false,
			slot: 2,
		});
	});
});

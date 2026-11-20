/**
 * Answer fixtures for all 30 slots (m5.1).
 *
 * The shared rule is `normalizeAnswer`: trim, lower-case, Devanagari digits to
 * ASCII, and nothing else. Each module then owns its own `validate`. That split is
 * where format bugs live: a slot that rejects " 1969-04-13 " because it compares the
 * raw string, or accepts an answer with a character stuck on the end because it
 * uses `includes`. This test drives every slot through the same accept/reject
 * matrix, per participant, so a slot cannot drift from the rule on its own.
 *
 * It is also the fixture the plan asked for: accept (canonical, case, spacing,
 * Hindi digits) and reject (empty, appended character, date without dashes).
 */
import { describe, expect, it } from 'vitest';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import { getChallengeBySlot } from '../../src/lib/challenges/registry';
import { normalizeAnswer } from '../../src/lib/validation/answer';

const SECRET = 'test-secret-DO-NOT-USE-00000000000';
const ENV = { EVENT_SECRET: SECRET } as unknown as Env;
const ROSTER = Array.from({ length: 4 }, (_, i) => 25_115_000 + i);

const DEVANAGARI: Record<string, string> = { 0: '०', 1: '१', 2: '२', 3: '३', 4: '४', 5: '५', 6: '६', 7: '७', 8: '८', 9: '९' };
const hindiDigits = (answer: string) => answer.replace(/\d/g, (d) => DEVANAGARI[d]);
const isDate = (answer: string) => /^\d{4}-\d{2}-\d{2}$/.test(answer);

async function slotAnswer(slot: number, rollNumber: number) {
	const module = getChallengeBySlot(slot)!;
	const { instance } = await generateChallengeForParticipant(
		{ env: ENV, event: { slug: 'answer-fixtures', secretVersion: 'v1' } as never, rollNumber, roster: ROSTER },
		slot,
	);
	const answer = String((instance.privateData as { answer?: unknown }).answer ?? '');
	return { module, instance, answer };
}

describe('answer normalisation fixtures', () => {
	it('accepts the same answer with case, padding and Hindi digits; rejects additions and empties', async () => {
		const failures: string[] = [];
		const checked: number[] = [];

		for (let slot = 1; slot <= 30; slot++) {
			const module = getChallengeBySlot(slot);
			if (!module) {
				failures.push(`slot ${slot}: no module`);
				continue;
			}
			for (const rollNumber of ROSTER) {
				const { instance, answer } = await slotAnswer(slot, rollNumber);
				if (!answer) {
					failures.push(`Q${slot}: no private answer to build fixtures from`);
					continue;
				}
				const accepts = (raw: string) => module.validate(instance, normalizeAnswer(raw)).correct;
				const check = (raw: string, shouldAccept: boolean, label: string) => {
					if (accepts(raw) !== shouldAccept) {
						failures.push(`Q${slot} roll ${rollNumber}: ${label} (${JSON.stringify(raw)})`);
					}
				};

				// Accept: canonical, case, padding, tabs at both ends.
				check(answer, true, 'canonical answer rejected');
				check(answer.toUpperCase(), true, 'upper-case rejected');
				check(answer.toLowerCase(), true, 'lower-case rejected');
				check(`  ${answer}\t`, true, 'padded answer rejected');

				// Accept: Devanagari digits, which is the one script-specific rule.
				if (/\d/.test(answer)) {
					check(hindiDigits(answer), true, 'Devanagari digits rejected');
				}

				// Reject: empty, appended character, appended word.
				check('', false, 'empty answer accepted');
				check(`${answer}x`, false, 'answer with an appended character accepted');
				check(`${answer} extra`, false, 'answer with an appended word accepted');

				// Reject: a date with its dashes removed. The dash is format, not noise:
				// normalisation must not silently collapse it (that would also make
				// 1969-04-13 and 19690413 the same attribution answer).
				if (isDate(answer)) {
					check(answer.replace(/-/g, ''), false, 'date without dashes accepted');
				}

				checked.push(slot);
			}
		}

		expect(failures).toEqual([]);
		// 30 slots × 4 participants: a loop that silently ran zero iterations would
		// otherwise "pass" with no fixtures at all.
		expect(checked.length).toBe(30 * ROSTER.length);
	}, 60_000);

	it('maps Hindi digits but leaves separators and case alone', () => {
		expect(normalizeAnswer('  १९६९-०४-१३ ')).toBe('1969-04-13');
		expect(normalizeAnswer('Josiah  MARROW')).toBe('josiah  marrow');
		expect(normalizeAnswer('1969-04-13')).not.toBe(normalizeAnswer('19690413'));
	});
});

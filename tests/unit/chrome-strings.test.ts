/**
 * Chrome strings (language task): the words pages share live in one module, the
 * result codes map to a player-readable sentence, and the templates reference the
 * module rather than repeating the literals.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chrome, resultMessage } from '../../src/lib/i18n/chrome';

const ROOT = join(__dirname, '..', '..');

describe('chrome strings', () => {
	it('every string is a complete, non-empty phrase', () => {
		for (const [key, value] of Object.entries(chrome)) {
			if (typeof value === 'string') {
				expect(value.trim(), key).not.toBe('');
				expect(value, key).not.toMatch(/^\s|\s$/);
			}
		}
		for (const [code, message] of Object.entries(chrome.result)) {
			expect(message.trim(), code).not.toBe('');
			// Result messages are sentences: a fragment would break translations.
			expect(message.length, code).toBeGreaterThan(20);
		}
	});

	it('maps every submit outcome to a message, and nothing else', () => {
		const outcomes = [
			'correct',
			'already_solved',
			'incorrect',
			'locked',
			'expired',
			'rate_limited',
			'invalid_input',
		];
		for (const outcome of outcomes) expect(resultMessage(outcome), outcome).toBeTruthy();
		expect(resultMessage(null)).toBeNull();
		expect(resultMessage('')).toBeNull();
		expect(resultMessage('not_a_code')).toBeNull();
		expect(resultMessage('constructor')).toBeNull();
	});

	it('is what the player pages and the submit component render', () => {
		const pages = [
			'src/pages/[event]/home.astro',
			'src/pages/[event]/login.astro',
			'src/components/challenges/Dossier.astro',
			'src/pages/[event]/challenge/[slot].astro',
		];
		for (const page of pages) {
			expect(readFileSync(join(ROOT, page), 'utf8'), page).toContain('i18n/chrome');
		}
		// The literals moved out of the templates: a page that hardcodes one again is
		// drifting from the module.
		const home = readFileSync(join(ROOT, 'src/pages/[event]/home.astro'), 'utf8');
		expect(home).not.toContain('>Log out<');
		expect(home).not.toContain('>Waiting room<');
	});
});

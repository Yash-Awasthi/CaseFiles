/**
 * m1.5.1 — access codes may only be re-issued while the event is READY.
 *
 * The CSV in `events/<slug>/` is the only copy of the codes (the database keeps
 * a SHA-256 hash), so re-issuing mid-event would lock every logged-in player out.
 * Both the script guard and the generated SQL carry that rule.
 */
import { describe, expect, it } from 'vitest';
import { assertReissuable, REISSUABLE_STATES, ReissueBlocked, reissueSql } from '../../src/lib/event/reissue';
import { EVENT_STATES } from '../../src/lib/db/schema';

describe('access-code re-issue', () => {
	it('allows exactly one state: READY', () => {
		expect([...REISSUABLE_STATES]).toEqual(['READY']);
		expect(() => assertReissuable('READY')).not.toThrow();
	});

	it('refuses every other state, with LIVE called out by name', () => {
		const others = (EVENT_STATES as readonly string[]).filter((s) => s !== 'READY');
		expect(others.length).toBeGreaterThanOrEqual(4);
		for (const state of others) {
			expect(() => assertReissuable(state), state).toThrow(ReissueBlocked);
		}
		expect(() => assertReissuable('LIVE')).toThrow(/reissue_refused:LIVE — players are already logged in/);
	});

	it('refuses an unknown state rather than guessing', () => {
		expect(() => assertReissuable('')).toThrow(ReissueBlocked);
		expect(() => assertReissuable('ready')).toThrow(ReissueBlocked); // case matters
	});

	it('generates one guarded UPDATE per participant plus a verification query', () => {
		const text = reissueSql('spring-2026', [
			{ roll: 25_115_000, hash: 'aa11' },
			{ roll: 25_115_001, hash: 'bb22' },
		]);
		const updates = text.split('\n').filter((l) => l.startsWith('UPDATE participants'));
		expect(updates).toHaveLength(2);
		for (const line of updates) {
			// The same rule as the guard, inside the SQL: a no-op unless READY.
			expect(line).toContain("(SELECT state FROM events WHERE slug = 'spring-2026') IN ('READY')");
			expect(line).toContain("event_id = (SELECT id FROM events WHERE slug = 'spring-2026')");
		}
		expect(text).toContain("access_code_hash = 'aa11'");
		expect(text).toContain('AND roll_number = 25115001');
		expect(text).toMatch(/SELECT COUNT\(\*\) AS total, SUM\(CASE WHEN access_code_hash IS NULL/);
	});

	it('escapes a quote in the slug instead of breaking the SQL', () => {
		const text = reissueSql("o'brien", [{ roll: 1, hash: 'cc33' }]);
		expect(text).toContain("WHERE slug = 'o''brien'");
		expect(text).not.toMatch(/slug = 'o'brien'/);
	});
});

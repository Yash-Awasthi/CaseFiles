import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/oncall';
import type { CheckContext } from '../../scripts/lib/readiness/types';

const now = new Date('2026-11-26T00:00:00Z');
const EVIDENCE = 'ops/readiness/oncall.json';

interface Person {
	name: string;
	contact: string;
}

function person(overrides: Partial<Person> = {}): Person {
	return { name: 'Ada Nwosu', contact: '+44 7700 900123', ...overrides };
}

function escalation(overrides: Partial<Person> = {}): Person {
	return { name: 'Sam Okafor', contact: 'sam.okafor@example.org', ...overrides };
}

function window(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		start: '2026-12-05T17:00:00Z',
		end: '2026-12-05T21:00:00Z',
		primary: person(),
		escalation: escalation(),
		commsTemplate: 'docs/comms/event-window.md',
		...overrides,
	};
}

function evidence(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return { event: 'case-files-2026', windows: [window()], ...overrides };
}

function withRoot(run: (ctx: CheckContext) => void): void {
	const root = mkdtempSync(join(tmpdir(), 'readiness-oncall-'));
	try {
		const template = join(root, 'docs/comms/event-window.md');
		mkdirSync(dirname(template), { recursive: true });
		writeFileSync(template, '# Event window\n\nComms copy for the window.\n');
		run({ root, now, evidencePath: EVIDENCE });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function problemsText(result: { problems: string[] }): string {
	return result.problems.join(' ');
}

describe('oncall readiness check', () => {
	it('passes a complete event window', () => {
		withRoot((ctx) => {
			const result = check.evaluate(evidence(), ctx);
			expect(result.level).toBe('pass');
			expect(result.detail).toBe(
				'1 event window with a named primary, escalation and comms template',
			);
			expect(result.problems).toEqual([]);
		});
	});

	it('pluralises the detail for several windows', () => {
		withRoot((ctx) => {
			const result = check.evaluate(evidence({ windows: [window(), window()] }), ctx);
			expect(result.level).toBe('pass');
			expect(result.detail).toBe(
				'2 event windows with a named primary, escalation and comms template',
			);
		});
	});

	it('fails when a window has no escalation', () => {
		withRoot((ctx) => {
			const bare = window();
			delete bare.escalation;
			const result = check.evaluate(evidence({ windows: [bare] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('escalation');
		});
	});

	it('fails when the escalation is the primary', () => {
		withRoot((ctx) => {
			const same = window({ escalation: person() });
			const result = check.evaluate(evidence({ windows: [same] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('must differ');
		});
	});

	it('fails on a contact that is not an email or phone', () => {
		withRoot((ctx) => {
			const short = check.evaluate(evidence({ windows: [window({ primary: person({ contact: '+1' }) })] }), ctx);
			expect(short.level).toBe('fail');
			expect(problemsText(short)).toContain('window 1');
			expect(problemsText(short)).toContain('contact');

			const blank = check.evaluate(
				evidence({ windows: [window({ escalation: escalation({ contact: 'n/a' }) })] }),
				ctx,
			);
			expect(blank.level).toBe('fail');
			expect(problemsText(blank)).toContain('window 1');
			expect(problemsText(blank)).toContain('contact');
		});
	});

	it('fails when the window ends before it starts', () => {
		withRoot((ctx) => {
			const reversed = window({
				start: '2026-12-05T21:00:00Z',
				end: '2026-12-05T17:00:00Z',
			});
			const result = check.evaluate(evidence({ windows: [reversed] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('after start');
		});
	});

	it('fails on a window shorter than one hour', () => {
		withRoot((ctx) => {
			const short = window({
				start: '2026-12-05T17:00:00Z',
				end: '2026-12-05T17:30:00Z',
			});
			const result = check.evaluate(evidence({ windows: [short] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('1 hour');
		});
	});

	it('fails when the comms template is missing', () => {
		withRoot((ctx) => {
			const missing = window({ commsTemplate: 'docs/comms/absent.md' });
			const result = check.evaluate(evidence({ windows: [missing] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('commsTemplate');
		});
	});

	it('fails on a placeholder primary name', () => {
		withRoot((ctx) => {
			const tbd = window({ primary: person({ name: 'TBD' }) });
			const result = check.evaluate(evidence({ windows: [tbd] }), ctx);
			expect(result.level).toBe('fail');
			expect(problemsText(result)).toContain('window 1');
			expect(problemsText(result)).toContain('primary');
		});
	});

	it('never throws on garbage input', () => {
		withRoot((ctx) => {
			for (const raw of [null, [], {}, { windows: 'soon' }, { event: 'x', windows: [null] }]) {
				expect(() => check.evaluate(raw, ctx)).not.toThrow();
				const result = check.evaluate(raw, ctx);
				expect(result.level).toBe('fail');
				expect(result.problems.length).toBeGreaterThan(0);
			}
		});
	});
});

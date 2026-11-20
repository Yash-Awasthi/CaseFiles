/**
 * The developer loop (m3.5): `pnpm verify`, the justfile, and the reset guard.
 *
 * A task runner and a "one command" are only useful while they name commands that
 * exist. They rot silently: a renamed script leaves a justfile that errors when
 * someone finally uses it, and a `verify` chain that lost a step still exits 0.
 * These tests read the two files as data, so a rename breaks here first.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
const justfile = readFileSync('justfile', 'utf8');

describe('pnpm verify', () => {
	it('runs the seven steps in cheap-failure-first order', () => {
		const chain = pkg.scripts.verify;
		expect(chain).toBeDefined();
		const steps = ['assets:check', 'generate-types', 'typecheck', 'astro check', 'test', 'build', 'check:bundle'];
		let at = -1;
		for (const step of steps) {
			const next = chain.indexOf(step, at + 1);
			expect(next, `verify lost or reordered ${step}`).toBeGreaterThan(at);
			at = next;
		}
		// Joining with && matters: a failed typecheck must stop the chain, not be
		// overwritten by a later green step.
		expect(chain.split('&&').filter((part) => part.trim().length > 0).length).toBe(steps.length);
	});

	it('is documented where a new contributor will look', () => {
		expect(readFileSync('docs/ONBOARDING.md', 'utf8')).toContain('pnpm verify');
		expect(readFileSync('README.md', 'utf8')).toMatch(/pnpm (verify|test)/);
	});
});

describe('justfile', () => {
	it('only names pnpm scripts that exist', () => {
		const commands = justfile
			.split('\n')
			.filter((line) => /^\s{4,}pnpm\s/.test(line))
			.flatMap((line) => {
				// `pnpm lint:ratchet && pnpm check:pages` → both scripts.
				return [...line.matchAll(/pnpm (?:exec )?([\w:.-]+)/g)].map((m) => m[1]);
			});
		expect(commands.length).toBeGreaterThan(5);
		// `exec` targets are binaries (astro, wrangler, playwright), not scripts.
		const scripts = commands.filter((name) => !name.includes(' '));
		for (const name of scripts) {
			expect(pkg.scripts[name], `justfile calls missing script "${name}"`).toBeDefined();
		}
	});

	it('has the recipes the plan promised', () => {
		for (const recipe of ['dev:', 'reset:', 'test', 'e2e:', 'rehearse:', 'verify:']) {
			expect(justfile, `justfile has no ${recipe}`).toContain(`\n${recipe}`);
		}
	});
});

describe('db:reset:local', () => {
	it('guards the locked database instead of failing with EBUSY', () => {
		expect(pkg.scripts['db:reset:local']).toContain('scripts/db-reset.mjs');
		const script = readFileSync('scripts/db-reset.mjs', 'utf8');
		expect(script).toContain('4321');
		expect(script).toContain('8787');
		// The three state directories the old rm -rf named must still be the ones
		// cleared, or a reset leaves live/rate-limit rows behind.
		for (const path of ['.wrangler/state/v3/d1', '.wrangler/state/v3/do', '.wrangler/state/v3/ratelimit']) {
			expect(script).toContain(path);
		}
	});
});

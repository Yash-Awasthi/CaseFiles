/**
 * The controls a self pentest relies on must stay *wired in*, not just implemented
 * (m6.2 / m7). A function that works but is not called is the failure mode this
 * file exists to catch — it is cheap and it runs in the pure unit project.
 *
 * The runtime behaviour (session rotation, CSRF rejection, IDOR, IP keying) is in
 * `tests/workers/security-selfpentest.test.ts`; this file checks the plumbing that
 * the runtime tests cannot see.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFakeCookies } from '../helpers/cookies';
import { setSessionCookie } from '../../src/lib/auth/cookies';
import { isSameOrigin } from '../../src/lib/admin/auth';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

describe('the bundle scrub is a build gate', () => {
	it('is wired into verify, so a leaked answer fails the build rather than a review', () => {
		const verify = pkg.scripts.verify ?? '';
		expect(verify).toContain('check:bundle');
		expect(pkg.scripts['check:bundle']).toContain('scrub-bundle');
	});

	it('scans the client bundle, not the server script — the server is meant to derive answers', () => {
		const source = readFileSync('scripts/scrub-bundle.ts', 'utf8');
		// The scan root is the client bundle; `dist/server` appears only in the comment
		// that explains why it is exempt.
		expect(source).toMatch(/const CLIENT = 'dist\/client'/);
		const scanLines = source
			.split('\n')
			.filter((line) => !line.trimStart().startsWith('//') && /walk\(|readdirSync\(|join\(/.test(line));
		expect(scanLines.length).toBeGreaterThan(0);
		expect(scanLines.join('\n')).not.toContain('dist/server');
	});
});

describe('admin CSRF is required on every mutation route', () => {
	const dir = 'src/pages/api/admin';
	const routes = readdirSync(dir).filter((f) => f.endsWith('.ts'));

	it('finds the mutation routes it is meant to check', () => {
		expect(routes.length).toBeGreaterThan(5);
	});

	it('passes { mutation: true } from every route that exports POST, PUT, PATCH or DELETE', () => {
		for (const file of routes) {
			const source = readFileSync(`${dir}/${file}`, 'utf8');
			// login/logout set and clear the admin cookie itself; CSRF on them is not the
			// vector (a login CSRF cannot fixate a session — see target 2 in the runtime test).
			if (/^(login|logout).ts$/.test(file)) continue;
			const mutates = /export const (POST|PUT|PATCH|DELETE)/.test(source);
			if (!mutates) continue;
			expect(source, `${file} must mark its mutation guard`).toContain('mutation: true');
		}
	});
});

describe('the session cookie carries flags and nothing else', () => {
	it('is HttpOnly, SameSite=Lax, path-wide, and holds only the opaque token', () => {
		const cookies = createFakeCookies();
		setSessionCookie(cookies as never, 'opaque-token-value', true);
		const options = cookies.options.cf_session ?? {};
		expect(options.httpOnly).toBe(true);
		expect(options.sameSite).toBe('lax');
		expect(options.path).toBe('/');
		expect(options.secure).toBe(true);
		// The value is the token verbatim: no roll number, id or score alongside it.
		expect(cookies.values.cf_session).toBe('opaque-token-value');
	});
});

describe('origin checks fail closed', () => {
	it('treats an unparseable origin as cross-origin', () => {
		const request = new Request('http://localhost/api/admin/announce', {
			method: 'POST',
			headers: { host: 'localhost', origin: 'not-a-url' },
		});
		expect(isSameOrigin(request)).toBe(false);
	});

	it('compares hosts, so a sibling port on another host is still rejected', () => {
		const request = new Request('http://localhost/api/admin/announce', {
			method: 'POST',
			headers: { host: 'localhost', origin: 'https://localhost.evil.example' },
		});
		expect(isSameOrigin(request)).toBe(false);
	});
});

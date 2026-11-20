import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSecurityHeaders } from '../../src/lib/security/headers';

describe('security headers', () => {
	it('sets the headers every response depends on', () => {
		const headers = getSecurityHeaders();
		expect(headers['X-Content-Type-Options']).toBe('nosniff');
		expect(headers['X-Frame-Options']).toBe('DENY');
		expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
		expect(headers['Permissions-Policy']).toContain('camera=()');
		expect(headers['Strict-Transport-Security']).toContain('max-age=');
	});

	it('leaves CSP to Astro, which hash-pins the inline bootstrap', () => {
		// A second policy here would be the weaker one (m6.2 decision).
		expect(getSecurityHeaders()['Content-Security-Policy']).toBeUndefined();
		const astroConfig = readFileSync(new URL('../../astro.config.mjs', import.meta.url), 'utf8');
		expect(astroConfig).toContain('csp:');
		expect(astroConfig).toContain("object-src 'none'");
		expect(astroConfig).toContain("frame-ancestors 'none'");
		expect(astroConfig).toContain('scriptDirective');
		expect(astroConfig).not.toMatch(/scriptDirective:[sS]{0,120}unsafe-inline/);
	});

	it('still offers a self-contained policy when explicitly enabled', () => {
		const csp = getSecurityHeaders({ csp: true })['Content-Security-Policy'];
		expect(csp).toBeDefined();
		expect(csp).not.toMatch(/https?:\/\//);
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("connect-src 'self'");
		expect(csp).toContain("object-src 'none'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toContain("form-action 'self'");
	});

	it('omits the obsolete X-XSS-Protection header', () => {
		expect(getSecurityHeaders()['X-XSS-Protection']).toBeUndefined();
	});

	it('omits the policy when CSP is switched off', () => {
		expect(getSecurityHeaders({ csp: false })['Content-Security-Policy']).toBeUndefined();
	});
});

/**
 * GET /api/admin/preflight?event=<slug> — is this event safe to start? (m4.3)
 *
 * Admin-only, read-only. Returns the checks from `src/lib/admin/preflight.ts`.
 * Never returns a secret value, only whether one is set.
 */
import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { getEnv } from '../../../lib/runtime';
import { preflight } from '../../../lib/admin/preflight';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;
	const report = await preflight(g.db, getEnv(), g.event);
	return adminJson(report, 200);
};

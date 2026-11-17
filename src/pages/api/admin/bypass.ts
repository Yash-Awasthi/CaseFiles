import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { bypassSchema } from '../../../lib/validation/admin';
import { bypassChallenge, BypassError } from '../../../lib/admin';
import { logError, logEvent } from '../../../lib/observability/log';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	let body: unknown;
	try { body = await request.json(); } catch { return adminJson({ error: 'invalid_input' }, 400); }
	const parsed = bypassSchema.safeParse(body);
	if (!parsed.success) return adminJson({ error: 'invalid_input' }, 400);
	const g = await guardAdmin(request, cookies, parsed.data.eventSlug, { mutation: true });
	if (g instanceof Response) return g;
	try {
		const res = await bypassChallenge(g.db, { eventId: g.event.id, slot: parsed.data.slot, reason: parsed.data.reason });
		logEvent({ event_slug: g.event.slug, actor: 'admin', action: 'admin.bypass', result: 'ok', detail: { slot: parsed.data.slot, advanced: res.advanced } });
		return adminJson({ ok: true, ...res }, 200);
	} catch (e) {
		if (e instanceof BypassError) {
			logError({ event_slug: g.event.slug, actor: 'admin', action: 'admin.bypass', status: 400, detail: { slot: parsed.data.slot } }, e);
			return adminJson({ error: e.message }, 400);
		}
		throw e;
	}
};

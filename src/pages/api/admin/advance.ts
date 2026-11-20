import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { advanceSchema } from '../../../lib/validation/admin';
import { markEventReady, beginEventReview, publishEventResults, archiveEvent } from '../../../lib/event/state';
import { startEventChecked } from '../../../lib/event/start';
import { getEnv } from '../../../lib/runtime';
import { syncLive } from '../../../lib/live';
import { logError, logEvent } from '../../../lib/observability/log';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
	let body: unknown;
	try { body = await request.json(); } catch { return adminJson({ error: 'invalid_input' }, 400); }
	const parsed = advanceSchema.safeParse(body);
	if (!parsed.success) return adminJson({ error: 'invalid_input' }, 400);
	const g = await guardAdmin(request, cookies, parsed.data.eventSlug, { mutation: true });
	if (g instanceof Response) return g;
	const id = g.event.id;
	try {
		switch (parsed.data.action) {
			case 'ready': await markEventReady(g.db, id); break;
			case 'start': await startEventChecked(g.db, getEnv(), id); break;
			case 'review': await beginEventReview(g.db, id); break;
			case 'publish': await publishEventResults(g.db, id); break;
			case 'archive': await archiveEvent(g.db, id); break;
		}
		await syncLive(getEnv(), id);
		logEvent({ event_slug: g.event.slug, actor: 'admin', action: `admin.advance.${parsed.data.action}`, result: 'ok' });
		return adminJson({ ok: true }, 200);
	} catch (e) {
		logError({ event_slug: g.event.slug, actor: 'admin', action: `admin.advance.${parsed.data.action}`, status: 409 }, e);
		return adminJson({ error: (e as Error).message }, 409);
	}
};

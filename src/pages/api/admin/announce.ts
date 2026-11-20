/**
 * Announcements (m4.3): preview, send, undo.
 *
 *   GET    ?event=<slug>          → preview: audience size and the last announcement
 *   POST   { eventSlug, message } → send (audited, pushed live)
 *   DELETE ?event=<slug>&id=<id>  → undo, only inside ANNOUNCEMENT_UNDO_SECONDS
 *
 * The undo window is enforced server-side. A client that hides the button after a
 * minute is convenience; this route is the rule.
 */
import type { APIRoute } from 'astro';
import { and, eq, isNull } from 'drizzle-orm';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { announceSchema } from '../../../lib/validation/admin';
import { createAnnouncement, deleteAnnouncement, listAnnouncements } from '../../../lib/admin';
import { sessions } from '../../../lib/db/schema';
import { getEnv } from '../../../lib/runtime';
import { syncLive } from '../../../lib/live';
import { logEvent } from '../../../lib/observability/log';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;

	// The audience is the number of players who will see it, not the roster: a
	// player with no live session reads it on the next page load, but the number an
	// operator wants before pressing send is "who is looking right now".
	const audience = await g.db
		.select({ id: sessions.id })
		.from(sessions)
		.where(and(eq(sessions.eventId, g.event.id), isNull(sessions.revokedAt)));
	const recent = await listAnnouncements(g.db, g.event.id);

	return adminJson({ audience: audience.length, recent: recent.slice(0, 3) }, 200);
};

export const POST: APIRoute = async ({ request, cookies }) => {
	let body: unknown;
	try { body = await request.json(); } catch { return adminJson({ error: 'invalid_input' }, 400); }
	const parsed = announceSchema.safeParse(body);
	if (!parsed.success) return adminJson({ error: 'invalid_input' }, 400);
	const g = await guardAdmin(request, cookies, parsed.data.eventSlug, { mutation: true });
	if (g instanceof Response) return g;
	const res = await createAnnouncement(g.db, { eventId: g.event.id, message: parsed.data.message });
	await syncLive(getEnv(), g.event.id);
	logEvent({ event_slug: g.event.slug, actor: 'admin', action: 'admin.announce', result: 'ok', detail: { id: res.id } });

	return adminJson({ ok: true, id: res.id }, 200);
};

export const DELETE: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: true });
	if (g instanceof Response) return g;
	const id = Number(url.searchParams.get('id'));
	if (!Number.isInteger(id) || id <= 0) return adminJson({ error: 'invalid_input' }, 400);

	const outcome = await deleteAnnouncement(g.db, { eventId: g.event.id, id });
	if (outcome.result === 'deleted') {
		await syncLive(getEnv(), g.event.id);
		logEvent({ event_slug: g.event.slug, actor: 'admin', action: 'admin.announce.undo', result: 'ok', detail: { id } });
		return adminJson({ ok: true }, 200);
	}
	return adminJson({ error: outcome.result }, outcome.result === 'not_found' ? 404 : 409);
};

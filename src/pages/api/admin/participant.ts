/**
 * GDPR/DPDP data-access and erasure path (m6.3): one participant, by roll number.
 *
 *   GET    ?event=<slug>&roll=<n>  → everything held about that participant (JSON)
 *   DELETE ?event=<slug>&roll=<n>  → delete it, audited
 *
 * Admin-only. The export is the same shape as the retention preview, so the
 * organiser can answer "what do you hold about me" and "please delete me" from
 * one screen without a SQL console.
 */
import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { exportParticipant, eraseParticipant } from '../../../lib/privacy/retention';
import { ADMIN_ACTIONS } from '../../../lib/admin';
import { adminActions } from '../../../lib/db/schema';
import { logEvent } from '../../../lib/observability/log';

export const prerender = false;

function roll(url: URL): number | null {
	const n = Number(url.searchParams.get('roll'));
	return Number.isInteger(n) && n > 0 ? n : null;
}

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;
	const rollNumber = roll(url);
	if (rollNumber === null) return adminJson({ error: 'invalid_input' }, 400);

	const data = await exportParticipant(g.db, { eventId: g.event.id, rollNumber });
	if (!data) return adminJson({ error: 'participant_not_found' }, 404);
	return adminJson(data, 200);
};

export const DELETE: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: true });
	if (g instanceof Response) return g;
	const rollNumber = roll(url);
	if (rollNumber === null) return adminJson({ error: 'invalid_input' }, 400);

	const deleted = await eraseParticipant(g.db, { eventId: g.event.id, rollNumber });
	if (!deleted) return adminJson({ error: 'participant_not_found' }, 404);

	await g.db.insert(adminActions).values({
		eventId: g.event.id,
		actionType: ADMIN_ACTIONS.participantErased,
		actor: 'admin',
		payload: JSON.stringify({ rollNumber }),
	});
	logEvent({
		event_slug: g.event.slug,
		actor: 'admin',
		action: 'admin.erase_participant',
		result: 'ok',
		detail: { rollNumber },
	});
	return adminJson({ ok: true }, 200);
};

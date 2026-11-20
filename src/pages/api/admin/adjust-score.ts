/**
 * POST /api/admin/adjust-score — the manual correction step of the wrap (m4.5).
 *
 * Only in FROZEN or REVIEW: after publication the standings are the public record
 * and are no longer editable. Every call is audited with the previous score, so
 * the change can be undone from the log even though there is no undo button.
 */
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { adjustStanding, StandingError } from '../../../lib/admin';
import { logEvent } from '../../../lib/observability/log';
import { syncLive } from '../../../lib/live';
import { getEnv } from '../../../lib/runtime';

export const prerender = false;

const bodySchema = z.object({
	eventSlug: z.string().min(1),
	participantId: z.number().int().positive(),
	score: z.number().int().min(0).max(10_000_000),
	reason: z.string().trim().min(3).max(200),
});

export const POST: APIRoute = async ({ request, cookies }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return adminJson({ error: 'invalid_input' }, 400);
	}
	const parsed = bodySchema.safeParse(body);
	if (!parsed.success) return adminJson({ error: 'invalid_input' }, 400);

	const g = await guardAdmin(request, cookies, parsed.data.eventSlug, { mutation: true });
	if (g instanceof Response) return g;

	try {
		const result = await adjustStanding(g.db, {
			event: g.event,
			participantId: parsed.data.participantId,
			score: parsed.data.score,
			reason: parsed.data.reason,
		});
		await syncLive(getEnv(), g.event.id);
		logEvent({
			event_slug: g.event.slug,
			actor: 'admin',
			action: 'admin.adjust_score',
			result: 'ok',
			detail: { participantId: parsed.data.participantId, from: result.previousScore, to: result.score },
		});
		return adminJson({ ok: true, ...result }, 200);
	} catch (error) {
		if (error instanceof StandingError) {
			const status = error.code === 'participant_not_found' ? 404 : 409;
			return adminJson({ error: error.code }, status);
		}
		throw error;
	}
};

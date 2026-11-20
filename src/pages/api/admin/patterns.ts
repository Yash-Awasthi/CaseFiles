/**
 * Post-event review exports (m5.2).
 *
 * Two reports, both read-only and admin-only, both available as JSON (for the
 * admin page) and CSV (for a reviewer's spreadsheet):
 *
 *   GET /api/admin/patterns?event=<slug>            → { collusion: [...], sharedAnswers: [...], flags: [...] }
 *   GET /api/admin/patterns?event=<slug>&format=csv → text/csv attachment
 *
 * The CSV is generated on demand and never written into the repo — the rows are
 * player data. Route names and shapes are pinned by `docs/TESTING.md` and the
 * e2e suite, so this is a deliberate contract, not an internal helper.
 */
import type { APIRoute } from 'astro';
import { and, eq } from 'drizzle-orm';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { submissionFlags } from '../../../lib/db/schema';
import { collusionCsv, collusionPairs, sharedAnswerClusters, sharedAnswersCsv } from '../../../lib/anti-cheat/patterns';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;

	const [collusion, sharedAnswers] = await Promise.all([
		collusionPairs(g.db, g.event.id),
		sharedAnswerClusters(g.db, g.event.id),
	]);
	const flags = await g.db
		.select()
		.from(submissionFlags)
		.where(and(eq(submissionFlags.eventId, g.event.id), eq(submissionFlags.kind, 'fast_solve')));

	if (url.searchParams.get('format') === 'csv') {
		// Two sections in one file, each with its own header, separated by a blank line.
		const body = [
			'# collusion pairs',
			collusionCsv(collusion).trimEnd(),
			'',
			'# shared answers',
			sharedAnswersCsv(sharedAnswers).trimEnd(),
			'',
		].join('\n');
		return new Response(body, {
			status: 200,
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${g.event.slug}-review.csv"`,
				'X-Content-Type-Options': 'nosniff',
				'cache-control': 'no-store',
			},
		});
	}

	return adminJson({ collusion, sharedAnswers, flags }, 200);
};

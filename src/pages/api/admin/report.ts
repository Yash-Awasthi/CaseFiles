/**
 * GET /api/admin/report?event=<slug>[&format=csv] — the post-event wrap (m4.3).
 *
 * Available in every state, because the questions ("what was hardest?", "who was
 * disqualified?") get asked during review, not only after publishing. CSV is
 * generated on demand; nothing is written to the repo.
 */
import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { eventReport, reportCsv } from '../../../lib/admin/report';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;
	const report = await eventReport(g.db, g.event);

	if (url.searchParams.get('format') === 'csv') {
		return new Response(reportCsv(report), {
			status: 200,
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${g.event.slug}-report.csv"`,
				'X-Content-Type-Options': 'nosniff',
				'cache-control': 'no-store',
			},
		});
	}
	return adminJson(report, 200);
};

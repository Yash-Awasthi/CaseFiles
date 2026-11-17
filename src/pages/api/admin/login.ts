import type { APIRoute } from 'astro';
import { createDb } from '../../../lib/db/client';
import { getEnv } from '../../../lib/runtime';
import {
	createAdminSession, setAdminCookie, verifyAdminPassword, isSameOrigin,
	hashIp, recordAdminFailure,
} from '../../../lib/admin';
import { allowAttempt } from '../../../lib/auth/rate-limit';
import { RATE_LIMIT_PERIOD_SECONDS } from '../../../lib/auth/constants';
import { logEvent } from '../../../lib/observability/log';

export const prerender = false;

function json(b: unknown, s: number, h?: Record<string, string>) {
	return new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...h } });
}
function clientIp(request: Request): string | null {
	return request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/** POST /api/admin/login {password} — password == ADMIN_SECRET (constant-time). */
export const POST: APIRoute = async ({ request, cookies }) => {
	if (!isSameOrigin(request)) return json({ error: 'bad_origin' }, 403);
	const env = getEnv();
	const db = createDb(env.DB);

	const ip = clientIp(request);
	const ipHash = ip ? await hashIp(ip, env.RATE_LIMIT_SECRET) : null;
	if (ipHash && !(await allowAttempt(env.ADMIN_LOGIN_LIMITER, ipHash))) {
		logEvent({ actor: 'anonymous', action: 'admin.login', result: 'error', status: 429 });
		return json({ error: 'rate_limited', retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS }, 429, { 'retry-after': String(RATE_LIMIT_PERIOD_SECONDS) });
	}

	let body: unknown;
	try { body = await request.json(); } catch { return json({ error: 'invalid_input' }, 400); }
	const password = (body as { password?: unknown })?.password;
	if (typeof password !== 'string') return json({ error: 'invalid_input' }, 400);

	if (!verifyAdminPassword(env, password)) {
		if (ipHash) await recordAdminFailure(db, ipHash);
		// No identity in the line: a failed admin login is exactly when an attacker
		// probes, and the log is the alert source for that (m2.5).
		logEvent({ actor: 'anonymous', action: 'admin.login', result: 'error', status: 401 });
		return json({ error: 'invalid_credentials' }, 401);
	}

	const { rawToken } = await createAdminSession(db);
	setAdminCookie(cookies, rawToken);
	logEvent({ actor: 'admin', action: 'admin.login', result: 'ok' });
	return json({ ok: true }, 200);
};

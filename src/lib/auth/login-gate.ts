/**
 * The login throttle (m3.6.2).
 *
 * Two jobs, and they must not be confused:
 *
 * - **The decision** is the Workers `ratelimits` binding (`LOGIN_ROLL_LIMITER`,
 *   `LOGIN_IP_LIMITER` in `wrangler.jsonc`). It is in-memory, per-location and
 *   cheap, so the hot path never writes a row to decide whether to answer.
 * - **The audit trail** is D1 (`login_rate_limit`). It records what happened —
 *   wrong credentials, and now refusals — so an operator can reconstruct a burst
 *   after the fact. Nothing reads it to make a decision; if it were authoritative
 *   it would be both a hot-path write and a way to bypass the binding by failing
 *   to write.
 *
 * Extracted from `src/pages/api/auth/login.ts` so the refusal path can be tested
 * against the real binding and a real D1: the previous test proved `allowAttempt`
 * spends attempts, not that a blocked attempt is audited, and nothing asserted
 * that a successful login leaves the audit alone.
 */
import type { DB } from '../db/client';
import { RATE_LIMIT_PERIOD_SECONDS } from './constants';
import { allowAttempt, recordBlocked, type ScopeKey } from './rate-limit';

export interface LoginLimitCheck {
	db: DB;
	rollLimiter: RateLimit;
	ipLimiter: RateLimit;
	/** Event + scope + subject; also what the refusal is audited under. */
	rollKey: ScopeKey;
	/** Null when the request has no client IP (local dev, a proxy that strips it). */
	ipKey: ScopeKey | null;
}

export interface LoginLimitResult {
	allowed: boolean;
	retryAfterSeconds: number;
}

/** Spend one attempt from both limiters; audit any refusal. */
export async function checkLoginLimits(check: LoginLimitCheck): Promise<LoginLimitResult> {
	const rollOk = await allowAttempt(check.rollLimiter, `${check.rollKey.eventId}:${check.rollKey.subject}`);
	const ipOk = check.ipKey
		? await allowAttempt(check.ipLimiter, `${check.ipKey.eventId}:${check.ipKey.subject}`)
		: true;
	if (rollOk && ipOk) return { allowed: true, retryAfterSeconds: 0 };

	// Audited after the decision, never before: the binding is what refuses, and a
	// failed audit write only loses a row — it cannot let a request through.
	if (check.ipKey && !ipOk) await recordBlocked(check.db, check.ipKey);
	if (!rollOk) await recordBlocked(check.db, check.rollKey);
	return { allowed: false, retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS };
}

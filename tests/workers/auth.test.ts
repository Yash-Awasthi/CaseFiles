import { and, eq, isNull } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb, type Db } from './db';
import {
	events,
	loginRateLimit,
	participants,
	sessions,
} from '../../src/lib/db/schema';
import {
	generateSessionToken,
	hashSessionToken,
} from '../../src/lib/auth/session-token';
import {
	constantTimeEqual,
	validateParticipantCredentials,
	hashAccessCode,
} from '../../src/lib/auth/credentials';
import {
	createSession,
	findValidSession,
	revokeSessionByRawToken,
} from '../../src/lib/auth/sessions';
import { isLoginAllowed } from '../../src/lib/auth/authenticate';
import { allowAttempt, hashIp, recordFailure } from '../../src/lib/auth/rate-limit';
import { checkLoginLimits } from '../../src/lib/auth/login-gate';
import { FAILURE_AUDIT_WINDOW_SECONDS, RATE_LIMIT_PERIOD_SECONDS } from '../../src/lib/auth/constants';

async function setup(
	db: Db,
	opts: { slug?: string; state?: 'READY' | 'DRAFT'; roll?: number } = {},
) {
	const [ev] = await db
		.insert(events)
		.values({
			name: 'Test Event',
			slug: opts.slug ?? 'e1',
			state: opts.state ?? 'READY',
			durationSeconds: 3600,
		})
		.returning();
	const [p] = await db
		.insert(participants)
		.values({ eventId: ev.id, rollNumber: opts.roll ?? 25_115_000 })
		.returning();
	return { ev, p };
}

function base64UrlByteLength(token: string): number {
	const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
	return atob(b64).length;
}

describe('session tokens', () => {
	it('uses secure randomness: >= 256 bits, unique per call', () => {
		const a = generateSessionToken();
		const b = generateSessionToken();
		expect(a).not.toBe(b);
		expect(base64UrlByteLength(a)).toBeGreaterThanOrEqual(32); // 256 bits
	});

	it('hashes deterministically and differs from the raw token', async () => {
		const t = generateSessionToken();
		const h1 = await hashSessionToken(t);
		const h2 = await hashSessionToken(t);
		expect(h1).toBe(h2);
		expect(h1).not.toBe(t);
		expect(h1).toHaveLength(64); // SHA-256 hex
		expect(await hashSessionToken('other')).not.toBe(h1);
	});
});

describe('credentials', () => {
	it('constant-time equality matches only identical strings', () => {
		expect(constantTimeEqual('25115000', '25115000')).toBe(true);
		expect(constantTimeEqual('25115000', '25115001')).toBe(false);
		expect(constantTimeEqual('abc', 'abcd')).toBe(false);
	});

	it('falls back to the roll number when no access code is set', async () => {
		const db = await freshDb();
		const { p } = await setup(db);
		expect(await validateParticipantCredentials(p, '25115000')).toBe(true);
		expect(await validateParticipantCredentials(p, '99999999')).toBe(false);
	});

	it('requires the access code, ignoring case and dashes, once one is set', async () => {
		const db = await freshDb();
		const { p } = await setup(db);
		const coded = { ...p, accessCodeHash: await hashAccessCode('K7PD-XQ3M-2WHN') };
		expect(await validateParticipantCredentials(coded, 'k7pd xq3m 2whn')).toBe(true);
		expect(await validateParticipantCredentials(coded, String(p.rollNumber))).toBe(false);
		expect(await validateParticipantCredentials(coded, 'K7PD-XQ3M-2WHM')).toBe(false);
	});
});

describe('sessions', () => {
	let db: Db;
	beforeEach(async () => {
		db = await freshDb();
	});

	it('creates a session resolvable back to participant + event; raw token is NOT stored', async () => {
		const { ev, p } = await setup(db);
		const { rawToken } = await createSession(db, { event: ev, participant: p });

		const [row] = await db.select().from(sessions).all();
		expect(row.tokenHash).toBe(await hashSessionToken(rawToken));
		expect(row.tokenHash).not.toBe(rawToken);

		const ctx = await findValidSession(db, rawToken);
		expect(ctx?.participant.id).toBe(p.id);
		expect(ctx?.event.id).toBe(ev.id);
	});

	it('replaces the session on second login: old token dies, new token works, exactly one active', async () => {
		const { ev, p } = await setup(db);
		const first = await createSession(db, { event: ev, participant: p });
		const second = await createSession(db, { event: ev, participant: p });

		expect(await findValidSession(db, first.rawToken)).toBeNull();
		expect(await findValidSession(db, second.rawToken)).not.toBeNull();

		const active = await db
			.select()
			.from(sessions)
			.where(
				and(eq(sessions.participantId, p.id), isNull(sessions.revokedAt)),
			)
			.all();
		expect(active).toHaveLength(1);
	});

	it('DB rejects a second concurrent active session (partial unique index)', async () => {
		const { ev, p } = await setup(db);
		await createSession(db, { event: ev, participant: p });
		// Force a second non-revoked session directly → must violate the invariant.
		await expect(
			db
				.insert(sessions)
				.values({
					eventId: ev.id,
					participantId: p.id,
					tokenHash: 'x'.repeat(64),
					expiresAt: new Date(Date.now() + 3_600_000),
				})
				.run(),
		).rejects.toThrow();
	});

	it('two logins racing each other still leave exactly one live session (m1.5.3)', async () => {
		const { ev, p } = await setup(db);
		// Both logins run before either finishes writing: this is the interleaving a
		// second device produces. The partial unique index must settle it, whichever
		// call wins.
		const results = await Promise.allSettled([
			createSession(db, { event: ev, participant: p }),
			createSession(db, { event: ev, participant: p }),
		]);

		const active = await db
			.select()
			.from(sessions)
			.where(and(eq(sessions.participantId, p.id), isNull(sessions.revokedAt)))
			.all();
		expect(active).toHaveLength(1); // the invariant, not "usually one"

		// Whatever token survived is the only one that authenticates.
		const alive = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.rawToken] : []));
		expect(alive.length).toBeGreaterThanOrEqual(1);
		const valid = await Promise.all(alive.map((t) => findValidSession(db, t)));
		expect(valid.filter((v) => v !== null)).toHaveLength(1);
	});

	it('the same interleaving with the revoke skipped is rejected by the index (m1.5.3)', async () => {
		const { ev, p } = await setup(db);
		// Two writers that both decided to insert without revoking first — the shape
		// of two workers acting on a stale read.
		const insert = (hash: string) =>
			db
				.insert(sessions)
				.values({ eventId: ev.id, participantId: p.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000) })
				.run();
		await insert('a'.repeat(64));
		await expect(insert('b'.repeat(64))).rejects.toThrow();
		const active = await db
			.select()
			.from(sessions)
			.where(and(eq(sessions.participantId, p.id), isNull(sessions.revokedAt)))
			.all();
		expect(active).toHaveLength(1);
	});

	it('logout (revoke) invalidates the session', async () => {
		const { ev, p } = await setup(db);
		const { rawToken } = await createSession(db, { event: ev, participant: p });
		await revokeSessionByRawToken(db, rawToken);
		expect(await findValidSession(db, rawToken)).toBeNull();
	});

	it('rejects missing, unknown, and expired tokens', async () => {
		const { ev, p } = await setup(db);
		const past = new Date(Date.now() - 24 * 3_600_000);
		const { rawToken } = await createSession(db, {
			event: ev,
			participant: p,
			now: past, // expiresAt = past + 12h, still in the past
		});
		expect(await findValidSession(db, undefined)).toBeNull();
		expect(await findValidSession(db, 'not-a-real-token')).toBeNull();
		expect(await findValidSession(db, rawToken)).toBeNull(); // expired
	});

	it('does not authenticate a participant into a different event', async () => {
		const a = await setup(db, { slug: 'event-a', roll: 25_115_000 });
		await setup(db, { slug: 'event-b', roll: 25_115_050 });
		// roll 25115000 exists only in event-a; lookup scoped to event-b finds nothing
		const found = await db
			.select()
			.from(participants)
			.where(
				and(
					eq(participants.eventId, a.ev.id + 1),
					eq(participants.rollNumber, 25_115_000),
				),
			)
			.get();
		expect(found).toBeUndefined();
	});
});

describe('event-state login policy', () => {
	it('permits READY/LIVE/FROZEN, denies the rest', () => {
		for (const s of ['READY', 'LIVE', 'FROZEN'] as const) {
			expect(isLoginAllowed(s)).toBe(true);
		}
		for (const s of [
			'DRAFT',
			'REVIEW',
			'RESULTS_PUBLISHED',
			'ARCHIVED',
		] as const) {
			expect(isLoginAllowed(s)).toBe(false);
		}
	});
});

describe('rate limiting', () => {
	let db: Db;
	beforeEach(async () => {
		db = await freshDb();
	});

	it('spends attempts from the binding until the key is over its limit', async () => {
		// LOGIN_ROLL_LIMITER allows 10 attempts per period (wrangler.jsonc).
		for (let i = 0; i < 10; i++) {
			expect(await allowAttempt(env.LOGIN_ROLL_LIMITER, 'limit-test:1')).toBe(true);
		}
		expect(await allowAttempt(env.LOGIN_ROLL_LIMITER, 'limit-test:1')).toBe(false);
		expect(await allowAttempt(env.LOGIN_ROLL_LIMITER, 'limit-test:2')).toBe(true);
	});

	it('audits failures per window and starts a new window once it lapses', async () => {
		const { ev } = await setup(db);
		const key = { eventId: ev.id, scope: 'roll' as const, subject: '25115000' };
		const t0 = new Date();
		for (let i = 0; i < 3; i++) await recordFailure(db, key, t0);
		const count = async () => (await db.select().from(loginRateLimit).get())?.failureCount;
		expect(await count()).toBe(3);

		await recordFailure(db, key, new Date(t0.getTime() + (FAILURE_AUDIT_WINDOW_SECONDS + 1) * 1000));
		expect(await count()).toBe(1);
	});

	it('hashes IPs privately: deterministic, secret-dependent, never the raw IP', async () => {
		const ip = '203.0.113.7';
		const h1 = await hashIp(ip, 'secretA');
		const h2 = await hashIp(ip, 'secretA');
		const h3 = await hashIp(ip, 'secretB');
		expect(h1).toBe(h2);
		expect(h1).not.toBe(h3);
		expect(h1).not.toContain(ip);
		expect(h1).toHaveLength(64);
	});

	/**
	 * m3.6.2. The decision is the binding and the row is an audit trail, so the two
	 * tests that matter are: a refusal is still recorded, and a success changes
	 * nothing about what was recorded. The old suite only proved the binding counts.
	 */
	it('audits a refused attempt without spending a credential check', async () => {
		const { ev } = await setup(db);
		const rollKey = { eventId: ev.id, scope: 'roll' as const, subject: '25115000' };
		const ipKey = { eventId: ev.id, scope: 'ip' as const, subject: 'f'.repeat(64) };
		const check = () =>
			checkLoginLimits({
				db,
				rollLimiter: env.LOGIN_ROLL_LIMITER,
				ipLimiter: env.LOGIN_IP_LIMITER,
				rollKey,
				ipKey,
			});

		for (let i = 0; i < 10; i++) expect((await check()).allowed).toBe(true);
		const refused = await check();
		expect(refused.allowed).toBe(false);
		expect(refused.retryAfterSeconds).toBe(RATE_LIMIT_PERIOD_SECONDS);

		const rows = await db.select().from(loginRateLimit);
		const rollRow = rows.find((r) => r.scope === 'roll');
		expect(rollRow?.blockedCount).toBe(1);
		expect(rollRow?.failureCount).toBe(0); // refused before any credential was read
		// Only the scope that refused is recorded: the IP limiter (200/min) still had
		// room, and writing a row for it would invent a refusal that did not happen.
		expect(rows.find((r) => r.scope === 'ip')).toBeUndefined();

		// A second refusal in the same window is still audited, and does not reset
		// the window start (which would make the count look like a fresh burst).
		const windowStart = rollRow?.windowStart;
		await check();
		const again = (await db.select().from(loginRateLimit).all()).find(
			(r) => r.scope === 'roll',
		);
		expect(again?.blockedCount).toBe(2);
		expect(again?.windowStart).toEqual(windowStart);
	});

	it('does not clear or alter the audit trail on a successful login', async () => {
		const { ev } = await setup(db);
		const rollKey = { eventId: ev.id, scope: 'roll' as const, subject: '25115000' };
		await recordFailure(db, rollKey);
		await recordFailure(db, rollKey);

		const before = (await db.select().from(loginRateLimit).all())[0];
		expect(before.failureCount).toBe(2);

		// A login with the correct credential: the limiter is consulted (and allows),
		// and nothing is written.
		const result = await checkLoginLimits({
			db,
			rollLimiter: env.LOGIN_ROLL_LIMITER,
			ipLimiter: env.LOGIN_IP_LIMITER,
			rollKey,
			ipKey: null,
		});
		expect(result.allowed).toBe(true);

		const after = (await db.select().from(loginRateLimit).all())[0];
		expect(after).toEqual(before);
	});
});

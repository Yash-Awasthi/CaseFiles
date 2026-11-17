import { and, eq, isNull } from 'drizzle-orm';
import type { DB } from '../db/client';
import { events, participants, sessions } from '../db/schema';
import { SESSION_TTL_SECONDS } from './constants';
import { generateSessionToken, hashSessionToken } from './session-token';
import type { AuthContext, EventRow, ParticipantRow } from './types';

/**
 * Create a session for a participant, enforcing one active session: any
 * existing non-revoked sessions are revoked first, then a fresh token is
 * inserted. The DB partial-unique index (`sessions_one_active_per_participant`)
 * backstops this so concurrent logins cannot leave two live sessions.
 * Returns the RAW token (only hash is persisted).
 */
export async function createSession(
	db: DB,
	args: { event: EventRow; participant: ParticipantRow; now?: Date },
): Promise<{ rawToken: string; expiresAt: Date }> {
	const now = args.now ?? new Date();
	const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
	const rawToken = generateSessionToken();
	const tokenHash = await hashSessionToken(rawToken);

	await db
		.update(sessions)
		.set({ revokedAt: now })
		.where(
			and(
				eq(sessions.participantId, args.participant.id),
				isNull(sessions.revokedAt),
			),
		);

	await db.insert(sessions).values({
		eventId: args.event.id,
		participantId: args.participant.id,
		tokenHash,
		expiresAt,
	});

	return { rawToken, expiresAt };
}

/** Revoke the session identified by a raw token (idempotent). */
export async function revokeSessionByRawToken(
	db: DB,
	rawToken: string,
	now: Date = new Date(),
): Promise<void> {
	const tokenHash = await hashSessionToken(rawToken);
	await db
		.update(sessions)
		.set({ revokedAt: now })
		.where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
}

/**
 * Resolve a raw token → full auth context, or null if the token is missing,
 * unknown, revoked, or expired. Server-side lookup by token HASH.
 *
 * One join, not three sequential reads (m3.3). This runs on *every* authenticated
 * request — 400 evidence files are 400 of them for a single Q26 sweep — and the
 * old session → participant → event chain paid three round trips to D1 for it.
 * The joins are on primary keys, and a missing participant or event now yields no
 * row instead of a null check, which is the same answer with less code.
 */
export async function findValidSession(
	db: DB,
	rawToken: string | undefined,
	now: Date = new Date(),
): Promise<AuthContext | null> {
	if (!rawToken) return null;
	const tokenHash = await hashSessionToken(rawToken);

	const row = await db
		.select({ session: sessions, participant: participants, event: events })
		.from(sessions)
		.innerJoin(participants, eq(participants.id, sessions.participantId))
		.innerJoin(events, eq(events.id, sessions.eventId))
		.where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
		.get();
	if (!row) return null;
	if (row.session.expiresAt.getTime() <= now.getTime()) return null;

	return { session: row.session, participant: row.participant, event: row.event };
}

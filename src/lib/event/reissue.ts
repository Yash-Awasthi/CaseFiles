/**
 * Access-code re-issue (m1.5.1).
 *
 * `events/<slug>/access-codes.csv` is the only copy of a participant's code: the
 * database keeps a SHA-256 hash, so a lost CSV can only be replaced, never
 * recovered. Replacing it while players are mid-event would lock every one of
 * them out, so re-issuing is allowed in exactly one state: READY, before the
 * clock starts.
 *
 * The SQL carries the same rule as the guard below, so a re-issue script applied
 * to a live event changes nothing even if it is run by hand.
 */
import type { EventState } from './constants';

/** States in which a fresh set of access codes may be issued. */
export const REISSUABLE_STATES: readonly EventState[] = ['READY'];

export class ReissueBlocked extends Error {
	constructor(readonly state: EventState | string) {
		super(
			state === 'LIVE'
				? 'reissue_refused:LIVE — players are already logged in; their codes cannot be replaced without locking them out'
				: `reissue_refused:${state} — codes may only be re-issued while the event is READY`,
		);
		this.name = 'ReissueBlocked';
	}
}

/** Throws unless the event is in a state where codes can still be replaced. */
export function assertReissuable(state: string): void {
	if (!(REISSUABLE_STATES as readonly string[]).includes(state)) throw new ReissueBlocked(state);
}

/**
 * SQL that replaces the access-code hashes for one event, guarded on state.
 *
 * @param slug event slug
 * @param codes roll number → already-hashed access code (hex SHA-256)
 */
export function reissueSql(slug: string, codes: { roll: number; hash: string }[]): string {
	const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
	const eventId = `(SELECT id FROM events WHERE slug = ${q(slug)})`;
	const updates = codes.map(
		(c) =>
			`UPDATE participants SET access_code_hash = ${q(c.hash)} WHERE event_id = ${eventId} AND roll_number = ${c.roll} AND (SELECT state FROM events WHERE slug = ${q(slug)}) IN ('READY');`,
	);
	return `${[
		`-- Re-issued access codes for ${q(slug)}: ${codes.length} participant(s).`,
		`-- Each UPDATE is a no-op unless the event is still READY.`,
		...updates,
		`-- Verification: every code must now be present, and none should remain NULL.`,
		`SELECT COUNT(*) AS total, SUM(CASE WHEN access_code_hash IS NULL THEN 1 ELSE 0 END) AS no_code FROM participants WHERE event_id = ${eventId};`,
	].join('\n')}\n`;
}

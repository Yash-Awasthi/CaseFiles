/**
 * Structured operational logs (m2.5).
 *
 * One JSON object per line on stdout. Workers Logpush / `wrangler tail` parse
 * that without a regex, and `observability.enabled` in wrangler.jsonc already
 * ships the output, so there is no agent to install.
 *
 * Why these four fields and nothing more: an alert needs to answer "which event,
 * who did it, what did they do, did it work" in one line, because events are 3
 * hours long and the operator reading the log at 21:40 is not going to join two
 * records. `event_slug` is the join key for D1 (`events.slug`), `actor` is
 * `admin` or `system` (never a participant's identity — rolls are personal data),
 * `action` is a stable dot-separated name, `result` is `ok` or `error`.
 *
 * Never log a submitted answer, an access code, a secret or a roll number. The
 * fields are typed to make that hard: `detail` is free-form but the call sites
 * pass counts and ids, never credential material.
 */

/** Where the action came from. Matches ACTOR_ADMIN / ACTOR_SYSTEM in event/constants. */
export type Actor = 'admin' | 'system' | 'player' | 'anonymous';

export type LogResult = 'ok' | 'error';

export interface LogFields {
	/** `events.slug` — the join key for everything else. */
	event_slug?: string;
	actor: Actor;
	/** Stable name, e.g. `event.start`, `admin.reset_session`, `submit`, `login`. */
	action: string;
	result: LogResult;
	/** HTTP status when the action came from a route. */
	status?: number;
	/** Counts and ids only — never an answer, code, secret or roll number. */
	detail?: Record<string, string | number | boolean>;
}

/**
 * Emit one structured line. Never throws: a logging failure must not fail the
 * request that already succeeded.
 */
export function logEvent(fields: LogFields): void {
	const line = {
		ts: new Date().toISOString(),
		level: fields.result === 'ok' ? 'info' : 'error',
		...fields,
	};
	try {
		console.log(JSON.stringify(line));
	} catch {
		// JSON.stringify cannot fail on the shapes above; this guards a future field.
	}
}

/** Log an error path with its message, keeping the same field names. */
export function logError(fields: Omit<LogFields, 'result'>, error: unknown): void {
	logEvent({
		...fields,
		result: 'error',
		detail: { ...fields.detail, error: (error as Error)?.message?.slice(0, 200) ?? 'unknown' },
	});
}

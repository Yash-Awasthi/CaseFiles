/**
 * D1 query counters (m3.2).
 *
 * The live-update cost is a *queries per client per minute* number, and the only
 * way to know it is to count. Guessing from the code is how the original
 * "~49 queries/s at 195 players" estimate was made, and it was wrong in both
 * directions: the WebSocket path costs nothing per client, while the polling
 * fallback costs a query every tick.
 *
 * Scope and honesty: the counters live in module state, so they are per isolate.
 * A measurement is only valid against a single-isolate target — `wrangler dev`
 * (which is what `scripts/load-live.ts` drives) or one production isolate. The
 * number is a *lower bound* in production, where requests spread over isolates.
 * That is stated in docs/PERF.md rather than hidden here.
 */
const counters = { queries: 0, batches: 0 };

/** Wrap a D1 binding so every statement is counted. Cheap: two increments. */
export function countedD1(d1: D1Database): D1Database {
	const counted = {
		prepare(query: string) {
			counters.queries += 1;
			return d1.prepare(query);
		},
		batch(statements: D1PreparedStatement[]) {
			counters.queries += statements.length;
			counters.batches += 1;
			return d1.batch(statements);
		},
		exec(query: string) {
			counters.queries += 1;
			return d1.exec(query);
		},
		dump: () => d1.dump(),
		withSession: (constraint?: D1SessionConstraint) => d1.withSession(constraint),
	};
	// The cast is the boundary between our 6-method facade and the platform's
	// interface; every member above is the binding's own function, so no call can
	// silently fall through to a different implementation.
	return counted as unknown as D1Database;
}

export function dbStats(): { queries: number; batches: number } {
	return { ...counters };
}

export function resetDbStats(): void {
	counters.queries = 0;
	counters.batches = 0;
}

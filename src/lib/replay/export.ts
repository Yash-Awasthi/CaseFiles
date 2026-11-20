/**
 * Replay export (m4.5 / item 4 of the wrap).
 *
 * Pure pieces of `scripts/export-leaderboard.ts`: the state gate and the row
 * mapping. Kept here so the rules are testable without a database or wrangler —
 * the script itself only fetches and writes bytes.
 */

/** States whose standings are final. Anything else is still being played. */
export const FINISHED_STATES = ['RESULTS_PUBLISHED', 'ARCHIVED'] as const;

export type FinishedState = (typeof FINISHED_STATES)[number];

export interface StandingRow {
	rollNumber: number;
	scoreMilli: number;
	solveCount: number;
}

export interface Standing {
	rank: number;
	rollNumber: number;
	scoreMilli: number;
	score: number;
	solveCount: number;
}

export class NotFinishedError extends Error {
	constructor(
		readonly slug: string,
		readonly state: string,
	) {
		super(
			`event ${slug} is ${state}; standings are published only after RESULTS_PUBLISHED ` +
				'(advance the event first — a live event has no final standings to archive)',
		);
		this.name = 'NotFinishedError';
	}
}

/** Refuse to archive an event that has not published standings. */
export function assertFinished(slug: string, state: string): asserts state is FinishedState {
	if (!(FINISHED_STATES as readonly string[]).includes(state)) {
		throw new NotFinishedError(slug, state);
	}
}

/** Rows come out of SQL already ordered; the rank is the row position. */
export function standingsFromRows(rows: StandingRow[]): Standing[] {
	return rows.map((row, i) => ({
		rank: i + 1,
		rollNumber: row.rollNumber,
		scoreMilli: row.scoreMilli,
		score: row.scoreMilli / 1000,
		solveCount: row.solveCount,
	}));
}

/** Slugs are lowercase alphanumeric + hyphen by construction (create-event.ts). */
export function assertSlug(slug: string): void {
	if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) {
		throw new Error(`invalid event slug: ${JSON.stringify(slug)}`);
	}
}

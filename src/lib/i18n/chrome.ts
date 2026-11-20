/**
 * Player-facing chrome strings, in one place (m4.4 language task).
 *
 * Scope: the words that repeat around the puzzles — navigation, submit labels,
 * status and result messages, the login form — not the puzzle content itself. The
 * casebook, the evidence and the hints are the story and stay where they are; a
 * future locale translates chrome first, because that is the part a page shares
 * with every other page.
 *
 * Rules for adding a key:
 *   1. It must appear on more than one player page, or be part of the login /
 *      submit flow.
 *   2. It must be a complete phrase, not a fragment glued together at runtime —
 *      word order differs between languages.
 *   3. No `{placeholder}` templating: interpolate at the call site.
 */
export const chrome = {
	/** Navigation and account */
	logout: 'Log out',
	investigator: 'Investigator',
	state: 'State',
	duration: 'Duration',
	archive: 'Archive',
	leaderboard: 'Leaderboard',

	/** Event states, as the player sees them */
	waitingRoom: 'Waiting room',
	waitingRoomBody: 'The competition has not started yet. This page updates on refresh.',
	liveHeading: 'The investigation is open.',
	closedHeading: 'Case 71-C is closed.',
	endedHeading: 'The event has ended.',
	reviewHeading: 'Results are being reviewed.',
	resultsHeading: 'Results are published.',

	/** Submission flow */
	submitFinding: 'Submit Finding',
	submit: 'Submit',
	answerLabel: 'Your answer',
	solvedNotice: 'Finding submitted. This challenge can no longer be scored.',
	remaining: 'remaining',
	serverTimeNote: 'server time is authoritative',

	/** Login flow */
	loginHeading: 'Sign in',
	rollLabel: 'Roll number',
	codeLabel: 'Access code',
	signIn: 'Sign in',

	/** Result messages (also used by the no-JS redirect) */
	result: {
		correct: 'Finding accepted. The case file advances.',
		already_solved: 'This challenge was already solved; it cannot be scored twice.',
		incorrect: 'Finding rejected. Check the evidence and try again.',
		locked: 'This challenge is locked until the previous one is solved.',
		expired: 'The event is not live, so submissions are closed.',
		rate_limited: 'Too many attempts. Wait a minute and try again.',
		invalid_input: 'That answer could not be submitted. Try again.',
	},
} as const;

/** The message for a `?result=` code, or null when the code is unknown. */
export function resultMessage(code: string | null): string | null {
	if (!code) return null;
	// Own-property check: a crafted `?result=constructor` must not reach the prototype.
	if (!Object.hasOwn(chrome.result, code)) return null;
	return (chrome.result as Record<string, string>)[code] ?? null;
}

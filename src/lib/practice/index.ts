/**
 * Practice mode (slots 1–10, fixed seed, no scoring, no leaderboard).
 *
 * The point is a player who has never seen the app can try the first ten slots
 * without an event, without a score, and without touching a single table. That
 * constraint is the design: everything here is read-only against the case data and
 * the validation path is the *same* engine the real submit uses — a practice
 * answer proves the puzzle, not a parallel implementation.
 *
 * Fixed seed: the dev roster's first roll. The same inputs therefore give the same
 * artefacts on every visit, which is what makes the hints and the answers stable
 * enough to practise with.
 */
import {
	generateChallengeForParticipant,
	validateChallengeAnswer,
	type EngineContext,
} from '../challenges';
import { getChallengeBySlot } from '../challenges';
import type { EventRow } from '../auth/types';

export const PRACTICE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type PracticeSlot = (typeof PRACTICE_SLOTS)[number];

/** One fixed roll for everyone: practice must be the same puzzle every time. */
export const PRACTICE_ROLL = 25_115_000;

/** The single-player roster practice runs against (codename answers stay stable). */
export const PRACTICE_ROSTER = [PRACTICE_ROLL] as const;

export function isPracticeSlot(slot: number): slot is PracticeSlot {
	return (PRACTICE_SLOTS as readonly number[]).includes(slot);
}

export class NotPracticeSlotError extends Error {
	constructor(slot: number) {
		super(`slot ${slot} is not in practice mode (${PRACTICE_SLOTS[0]}–${PRACTICE_SLOTS.at(-1)})`);
		this.name = 'NotPracticeSlotError';
	}
}

export interface PracticeEnv {
	EVENT_SECRET: string;
}

export interface PracticeEvent {
	slug: string;
	secretVersion: string;
}

export function practiceContext(env: PracticeEnv, event: PracticeEvent, slot: number): EngineContext {
	if (!isPracticeSlot(slot)) throw new NotPracticeSlotError(slot);
	return {
		env,
		event: { slug: event.slug, secretVersion: event.secretVersion },
		rollNumber: PRACTICE_ROLL,
		roster: [...PRACTICE_ROSTER],
	};
}

/** The slots practice lists, with the facts a player needs to choose one. */
export function practiceIndex(): Array<{ slot: PracticeSlot; title: string; tier: string; basePoints: number }> {
	return PRACTICE_SLOTS.map((slot) => {
		const module = getChallengeBySlot(slot);
		if (!module) throw new Error(`no module for practice slot ${slot}`);
		return {
			slot,
			title: module.metadata.title,
			tier: module.metadata.tier,
			basePoints: module.metadata.basePoints,
		};
	});
}

/** Public data for one practice slot — no hints revealed, no solves consulted. */
export async function practiceChallenge(env: PracticeEnv, event: PracticeEvent, slot: number) {
	const ctx = practiceContext(env, event, slot);
	const { instance } = await generateChallengeForParticipant(ctx, slot);
	return instance.publicData;
}

export interface EvidenceRow {
	label: string;
	value: string;
}

/**
 * Practice shows the generated evidence as a plain data sheet rather than through
 * the themed slot component: practice is a warm-up, and the themed rendering is the
 * reward for the real run. The values are the same ones the real page ships.
 */
export function practiceEvidence(data: Record<string, unknown>): EvidenceRow[] {
	const rows: EvidenceRow[] = [];
	for (const [key, value] of Object.entries(data)) {
		if (value === null || value === undefined) continue;
		if (Array.isArray(value) || typeof value === 'object') continue;
		const label = key
			.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
			.replace(/[_-]+/g, ' ')
			.trim()
			.toLowerCase()
			.replace(/^./, (c) => c.toUpperCase());
		rows.push({ label, value: String(value) });
	}
	return rows;
}

export interface PracticeResult {
	correct: boolean;
	slot: number;
}

/**
 * Validate an answer against the fixed seed. Nothing is persisted: no submission
 * row, no solve, no score, no flag.
 */
export async function checkPracticeAnswer(
	env: PracticeEnv,
	event: PracticeEvent,
	slot: number,
	rawAnswer: string,
): Promise<PracticeResult> {
	const ctx = practiceContext(env, event, slot);
	const result = await validateChallengeAnswer(ctx, slot, rawAnswer);
	return { correct: result.correct, slot };
}

/** Practice is available while the event is not live, and during it if enabled. */
export function practiceOpen(event: Pick<EventRow, 'state'>): boolean {
	return event.state !== 'ARCHIVED';
}

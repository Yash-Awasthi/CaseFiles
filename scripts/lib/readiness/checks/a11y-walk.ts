import { isPlaceholder, parseDate, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

const REQUIRED_SLOTS = [18, 23];
const AUTOMATED = /(axe|lighthouse|automat|scanner)/i;
const OUTCOMES = new Set(['pass', 'blocked']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function slotNumber(value: unknown): number | null {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	const raw = text(value);
	if (!/^\d+$/.test(raw)) return null;
	return Number(raw);
}

function labelFor(slot: number | null, index: number): string {
	return slot === null ? `walk ${index + 1}` : `Q${slot}`;
}

function automated(walk: Record<string, unknown>): boolean {
	return [walk.method, walk.assistiveTech, walk.participant].some(
		(value) => typeof value === 'string' && AUTOMATED.test(value.trim()),
	);
}

function walkProblems(walk: Record<string, unknown>, label: string, now: Date, problems: string[]): void {
	if (text(walk.method) !== 'screen-reader') {
		problems.push(`${label}: method must be screen-reader`);
	}
	if (automated(walk)) {
		problems.push(`${label}: an automated scanner is not a screen-reader walk`);
	}
	if (text(walk.assistiveTech) === '' || isPlaceholder(walk.assistiveTech)) {
		problems.push(`${label}: assistiveTech missing`);
	}
	if (text(walk.participant) === '' || isPlaceholder(walk.participant)) {
		problems.push(`${label}: participant missing`);
	}
	const date = parseDate(walk.date);
	if (date === null) {
		problems.push(`${label}: date is not a valid date`);
	} else if (date.getTime() > now.getTime()) {
		problems.push(`${label}: date is in the future`);
	}
	if (text(walk.findings).length < 20) {
		problems.push(`${label}: findings missing or too short`);
	}
	if (!OUTCOMES.has(text(walk.outcome))) {
		problems.push(`${label}: outcome must be pass or blocked`);
	}
}

function evaluate(raw: unknown, ctx: CheckContext): CheckResult {
	const problems: string[] = [];
	try {
		if (!isRecord(raw)) {
			return { level: 'fail', detail: '1 problem(s)', problems: ['evidence is not an object'] };
		}
		const signedAt = parseDate(raw.signedAt);
		if (signedAt === null) {
			problems.push('signedAt is not a valid date');
		} else if (signedAt.getTime() > ctx.now.getTime()) {
			problems.push('signedAt is in the future');
		}
		if (!Array.isArray(raw.walks)) {
			problems.push('walks is not an array');
			return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
		}

		const walks = raw.walks;
		const labels = walks.map((entry, index) => labelFor(slotNumber(isRecord(entry) ? entry.slot : null), index));
		const slots = walks.map((entry) => (isRecord(entry) ? slotNumber(entry.slot) : null));

		for (const slot of REQUIRED_SLOTS) {
			const count = slots.filter((value) => value === slot).length;
			if (count === 0) problems.push(`Q${slot}: no walk recorded`);
			else if (count > 1) problems.push(`Q${slot}: more than one walk`);
		}
		for (const slot of slots) {
			if (slot !== null && !REQUIRED_SLOTS.includes(slot)) {
				problems.push(`Q${slot}: not a required slot`);
			}
		}

		let blocked = 0;
		walks.forEach((entry, index) => {
			const label = labels[index];
			if (!isRecord(entry)) {
				problems.push(`${label} is not an object`);
				return;
			}
			if (text(entry.outcome) === 'blocked') blocked += 1;
			walkProblems(entry, label, ctx.now, problems);
		});

		if (problems.length > 0) {
			return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
		}
		// A blocked outcome is a completed walk, not a gate failure.
		return { level: 'pass', detail: `2 walks recorded (${blocked} blocked)`, problems };
	} catch (error) {
		return { level: 'fail', detail: '1 problem(s)', problems: [`evaluation failed: ${message(error)}`] };
	}
}

export const check: ReadinessCheck = {
	id: 'a11y-walk',
	rows: ['4.2'],
	needs:
		'a screen-reader user walk of Q18 and Q23, one record per slot, naming the person and the assistive technology',
	evaluate,
};

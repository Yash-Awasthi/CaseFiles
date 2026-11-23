import { duplicates, isPlaceholder, parseDate, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

const SEVERITIES = new Set(['minor', 'major', 'critical']);
const STATUSES = new Set(['fixed', 'open', 'accepted']);
const SUBSTITUTE = /(simulat|load[: -]?live|rehears|automat|synthetic)/i;
const MIN_PARTICIPANTS = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function evaluateParticipants(raw: unknown, problems: string[]): unknown[] | null {
	if (!Array.isArray(raw)) {
		problems.push('participants must be an array');
		return null;
	}
	const values = raw.map((entry) => text(entry));
	if (raw.some((entry) => text(entry) === '')) {
		problems.push('every participant must be a non-empty string');
	}
	const repeated = duplicates(values);
	if (repeated.length > 0) {
		problems.push(`duplicate participants: ${repeated.join(', ')}`);
	}
	if (raw.length < MIN_PARTICIPANTS) {
		problems.push(`at least ${MIN_PARTICIPANTS} participants required; found ${raw.length}`);
	}
	return raw;
}

function evaluateFaults(raw: unknown, problems: string[]): unknown[] | null {
	if (!Array.isArray(raw)) {
		problems.push('faults must be an array');
		return null;
	}
	const ids: string[] = [];
	raw.forEach((fault, index) => {
		const label = `fault ${index + 1}`;
		if (!isRecord(fault)) {
			problems.push(`${label} is not an object`);
			return;
		}
		const id = text(fault.id);
		if (id === '' || isPlaceholder(id)) {
			problems.push(`${label} needs a non-placeholder id`);
		} else {
			ids.push(id);
		}
		const summary = text(fault.summary);
		if (summary === '' || isPlaceholder(summary)) {
			problems.push(`${label} needs a non-placeholder summary`);
		}
		const owner = text(fault.owner);
		if (owner === '' || isPlaceholder(owner)) {
			problems.push(`${label} needs a non-placeholder owner`);
		}
		if (!SEVERITIES.has(text(fault.severity))) {
			problems.push(`${label} severity must be minor, major or critical`);
		}
		if (!STATUSES.has(text(fault.status))) {
			problems.push(`${label} status must be fixed, open or accepted`);
		}
	});
	const repeated = duplicates(ids);
	if (repeated.length > 0) {
		problems.push(`duplicate fault ids: ${repeated.join(', ')}`);
	}
	return raw;
}

function evaluate(raw: unknown, ctx: CheckContext): CheckResult {
	const problems: string[] = [];
	if (!isRecord(raw)) {
		return { level: 'fail', detail: '1 problem(s)', problems: ['evidence is not an object'] };
	}
	if (text(raw.event) === '' || isPlaceholder(raw.event)) {
		problems.push('event must be a non-placeholder string');
	}
	const date = parseDate(raw.date);
	if (date === null) {
		problems.push('date must be a real date');
	} else if (date.getTime() > ctx.now.getTime()) {
		problems.push(`date ${text(raw.date)} is in the future`);
	}
	if (raw.source !== 'real') {
		if (typeof raw.source === 'string' && SUBSTITUTE.test(raw.source)) {
			problems.push(`${raw.source} is a substitute, not a human rehearsal`);
		} else {
			problems.push("source must be 'real'");
		}
	}
	const participants = evaluateParticipants(raw.participants, problems);
	const faults = evaluateFaults(raw.faults, problems);
	if (problems.length > 0 || participants === null || faults === null) {
		return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
	}
	return {
		level: 'pass',
		detail: `${participants.length} real players and ${faults.length} faults recorded`,
		problems,
	};
}

export const check: ReadinessCheck = {
	id: 'rehearsal',
	rows: ['2.2'],
	needs: 'a game-day rehearsal with 50 real players, its date, and every fault with an owner',
	evaluate,
};

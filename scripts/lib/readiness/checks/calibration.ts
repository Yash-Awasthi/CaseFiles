import { isPlaceholder, text } from '../helpers';
import type { CheckResult, ReadinessCheck } from '../types';

const SLOT_COUNT = 30;
const MIN_PLAYERS = 20;
const MIN_SOLVES = 20;
const STATUSES = new Set(['in-band', 'too-fast', 'too-slow']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function show(value: unknown): string {
	if (typeof value === 'string') return value === '' ? '(empty)' : value;
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	return typeof value;
}

function render(value: unknown): string {
	if (typeof value === 'number' || typeof value === 'string') return String(value);
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	return typeof value;
}

function labelFor(slot: unknown, index: number): string {
	if (typeof slot === 'number' && Number.isInteger(slot)) {
		return `Q${String(slot).padStart(2, '0')}`;
	}
	return `slot entry ${index + 1}`;
}

function evaluate(raw: unknown): CheckResult {
	const problems: string[] = [];
	if (!isRecord(raw)) {
		return { level: 'fail', detail: '1 problem(s)', problems: ['report is not an object'] };
	}

	const slug = text(raw.slug);
	if (slug === '' || isPlaceholder(slug)) {
		problems.push('slug must be a non-placeholder string');
	}

	if (raw.simulated === true) {
		problems.push('simulated run is a tool check, not calibration data');
	} else if (raw.simulated !== false) {
		problems.push('simulated flag missing');
	}

	if (
		typeof raw.players !== 'number' ||
		!Number.isInteger(raw.players) ||
		raw.players < MIN_PLAYERS
	) {
		problems.push(`players must be an integer of at least ${MIN_PLAYERS}`);
	}

	let minimumSolves = Number.POSITIVE_INFINITY;
	const slots = raw.slots;
	if (!Array.isArray(slots)) {
		problems.push('slots must be an array');
	} else {
		if (slots.length !== SLOT_COUNT) {
			problems.push(`slots must have exactly ${SLOT_COUNT} entries; found ${slots.length}`);
		}
		const numbers: number[] = [];
		slots.forEach((entry, index) => {
			if (!isRecord(entry)) {
				problems.push(`slot entry ${index + 1} is not an object`);
				return;
			}
			const name = labelFor(entry.slot, index);
			if (typeof entry.slot === 'number' && Number.isInteger(entry.slot)) {
				numbers.push(entry.slot);
			} else {
				problems.push(`${name}: slot number must be an integer`);
			}

			const solves = entry.solves;
			if (typeof solves !== 'number' || !Number.isInteger(solves)) {
				problems.push(`${name}: solves must be a whole number`);
			} else if (solves < MIN_SOLVES) {
				problems.push(`${name}: ${solves} real solves, ${MIN_SOLVES} required`);
			} else {
				minimumSolves = Math.min(minimumSolves, solves);
			}

			const medianSeconds = entry.medianSeconds;
			if (
				typeof medianSeconds !== 'number' ||
				!Number.isFinite(medianSeconds) ||
				medianSeconds <= 0
			) {
				problems.push(`${name}: medianSeconds must be a positive number`);
			}

			if (!STATUSES.has(text(entry.status))) {
				problems.push(
					`${name}: status ${show(entry.status)} is not in-band, too-fast or too-slow`,
				);
			}
		});

		const counts = new Map<number, number>();
		for (const number of numbers) {
			counts.set(number, (counts.get(number) ?? 0) + 1);
		}
		const outOfRange: number[] = [];
		for (const number of counts.keys()) {
			if (number < 1 || number > SLOT_COUNT) outOfRange.push(number);
		}
		if (outOfRange.length > 0) {
			problems.push(`slot numbers out of range: ${outOfRange.join(', ')}`);
		}
		const missing: number[] = [];
		for (let number = 1; number <= SLOT_COUNT; number += 1) {
			if (!counts.has(number)) missing.push(number);
		}
		if (missing.length > 0) {
			problems.push(`missing slots: ${missing.join(', ')}`);
		}
		const repeated: number[] = [];
		for (const [number, count] of counts) {
			if (count > 1) repeated.push(number);
		}
		if (repeated.length > 0) {
			problems.push(`duplicate slot numbers: ${repeated.sort((a, b) => a - b).join(', ')}`);
		}
	}

	if (!Array.isArray(raw.empty)) {
		problems.push('empty must be an array of slot numbers');
	} else if (raw.empty.length > 0) {
		problems.push(
			`empty lists slots with no real solves: ${raw.empty.map(render).join(', ')}`,
		);
	}

	if (!Array.isArray(raw.rampViolations)) {
		problems.push('rampViolations must be an array');
	}

	if (problems.length > 0) {
		return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
	}

	const violations = Array.isArray(raw.rampViolations) ? raw.rampViolations.length : 0;
	return {
		level: 'pass',
		detail: `${SLOT_COUNT} slots, minimum ${minimumSolves} real solves, ${violations} ramp violations`,
		problems,
	};
}

export const check: ReadinessCheck = {
	id: 'calibration',
	rows: ['4.1'],
	needs:
		'a non-simulated calibration report with at least 20 real solves for every one of the 30 slots',
	evaluate,
};

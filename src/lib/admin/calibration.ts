/**
 * Difficulty calibration (m5.1): is the 30-slot ramp actually a ramp?
 *
 * The plan asks for "median solve time per slot from a seeded 20-player run; assert
 * the ramp is monotonic within the documented bands". Two halves, and only the first
 * is code:
 *
 *  - **Measurement** is here, and it is deterministic: solve time for a slot is the
 *    gap from the previous solve (or the event start) to this one, per participant.
 *    Median, not mean, because one player who walks away for an hour must not move
 *    the number.
 *  - **Bands** are a design statement, recorded per tier and reviewed by a human.
 *    They live in this file so they are diffable, and `pnpm calibrate` reports
 *    out-of-band slots instead of failing a build on a design opinion.
 *
 * The honest caveat: no synthetic run can substitute for twenty real players. The
 * simulator exists to prove the measurement and give the report a shape; a run made
 * of generated timings is labelled as such and never treated as calibration data.
 */

/** Documented band per tier, in seconds of *solve time for that slot*. */
export const TIER_BANDS: Readonly<Record<string, { min: number; max: number }>> = {
	// Q1–Q6: the player is learning the interface as much as the puzzle, so a fast
	// solve is not suspicious and a slow one is expected.
	easy: { min: 90, max: 600 },
	// Q7–Q18: evidence chains start crossing slots. Under 2.5 minutes means the
	// answer was guessable; over 15 minutes means the material is not enough.
	medium: { min: 150, max: 900 },
	// Q19–Q29: multi-artefact synthesis.
	hard: { min: 240, max: 1200 },
	// Q30 closes the case and is deliberately the longest single slot.
	capstone: { min: 300, max: 1800 },
};

/** A solve as the calibration reads it: who, which slot, when. */
export interface SolveTiming {
	participantId: number;
	slot: number;
	solvedAt: Date;
	tier: string;
}

export interface SlotCalibration {
	slot: number;
	tier: string;
	solves: number;
	/** Median seconds for this slot across the players who reached it. */
	medianSeconds: number | null;
	band: { min: number; max: number } | null;
	status: 'in-band' | 'too-fast' | 'too-slow' | 'no-data' | 'no-band';
}

export interface CalibrationReport {
	players: number;
	slots: SlotCalibration[];
	/** Slots whose median rises less than the previous slot's by more than `RAMP_TOLERANCE`. */
	rampViolations: Array<{ slot: number; previousSlot: number; medianSeconds: number; previousMedian: number }>;
	/** Slots with no solves at all — the report names them rather than hiding them. */
	empty: number[];
}

/** A later slot may not be *easier* than an earlier one by more than this. */
export const RAMP_TOLERANCE = 0.15;

/** Median of a list of numbers; null for an empty list. */
export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Seconds each participant spent on each slot: the gap from their previous solve,
 * or from the event start for their first. Solves with no start time are dropped —
 * a time with no origin is not a duration.
 */
export function solveDurations(
	solves: SolveTiming[],
	startedAt: Date | null,
): Array<SolveTiming & { seconds: number }> {
	if (!startedAt) return [];
	const byParticipant = new Map<number, SolveTiming[]>();
	for (const solve of solves) {
		const list = byParticipant.get(solve.participantId) ?? [];
		list.push(solve);
		byParticipant.set(solve.participantId, list);
	}

	const out: Array<SolveTiming & { seconds: number }> = [];
	for (const list of byParticipant.values()) {
		list.sort((a, b) => a.solvedAt.getTime() - b.solvedAt.getTime());
		let previous = startedAt.getTime();
		for (const solve of list) {
			const at = solve.solvedAt.getTime();
			// Out-of-order or duplicate timestamps contribute nothing rather than a
			// negative duration that would drag a median down.
			if (at < previous) {
				previous = Math.max(previous, at);
				continue;
			}
			out.push({ ...solve, seconds: Math.round((at - previous) / 1000) });
			previous = at;
		}
	}
	return out;
}

/** The full report: per-slot medians, band verdicts, ramp violations, empty slots. */
export function calibrate(
	solves: SolveTiming[],
	options: { startedAt: Date | null; slots: number[]; tierOf: (slot: number) => string },
): CalibrationReport {
	const durations = solveDurations(solves, options.startedAt);
	const slots: SlotCalibration[] = options.slots.map((slot) => {
		const tier = options.tierOf(slot);
		const band = TIER_BANDS[tier] ?? null;
		const seconds = durations.filter((d) => d.slot === slot).map((d) => d.seconds);
		const medianSeconds = median(seconds);
		let status: SlotCalibration['status'] = 'no-band';
		if (medianSeconds === null) status = 'no-data';
		else if (band) status = medianSeconds < band.min ? 'too-fast' : medianSeconds > band.max ? 'too-slow' : 'in-band';
		return { slot, tier, solves: seconds.length, medianSeconds, band, status };
	});

	const rampViolations: CalibrationReport['rampViolations'] = [];
	for (let i = 1; i < slots.length; i += 1) {
		const previous = slots[i - 1];
		const current = slots[i];
		if (previous.medianSeconds === null || current.medianSeconds === null) continue;
		const floor = previous.medianSeconds * (1 - RAMP_TOLERANCE);
		if (current.medianSeconds < floor) {
			rampViolations.push({
				slot: current.slot,
				previousSlot: previous.slot,
				medianSeconds: current.medianSeconds,
				previousMedian: previous.medianSeconds,
			});
		}
	}

	const players = new Set(solves.map((s) => s.participantId)).size;
	return {
		players,
		slots,
		rampViolations,
		empty: slots.filter((s) => s.status === 'no-data').map((s) => s.slot),
	};
}

/** Human-readable report — the shape used by `pnpm calibrate` and by the wrap doc. */
export function formatReport(report: CalibrationReport, source: 'live' | 'simulated'): string[] {
	const lines = [
		`calibration (${source === 'live' ? 'live solves' : 'SIMULATED — not calibration data'}): ${report.players} players`,
		'',
		'  slot  tier   solves  median   band            verdict',
	];
	for (const slot of report.slots) {
		const median = slot.medianSeconds === null ? '     —' : `${String(slot.medianSeconds).padStart(6)}s`;
		const band = slot.band ? `${slot.band.min}–${slot.band.max}s`.padEnd(14) : '—'.padEnd(14);
		lines.push(
			`  Q${String(slot.slot).padStart(2, '0')}    ${slot.tier.padEnd(6)} ${String(slot.solves).padStart(6)}  ${median}  ${band} ${slot.status}`,
		);
	}
	if (report.empty.length > 0) lines.push('', `no data: ${report.empty.map((s) => `Q${s}`).join(', ')}`);
	if (report.rampViolations.length > 0) {
		lines.push('', 'ramp violations (a later slot was easier by more than 15%):');
		for (const v of report.rampViolations) {
			lines.push(`  Q${v.previousSlot} ${v.previousMedian}s → Q${v.slot} ${v.medianSeconds}s`);
		}
	}
	return lines;
}

/**
 * A deterministic 20-player simulated run.
 *
 * Used only to prove the measurement end to end (`pnpm calibrate --simulate`) and to
 * keep the report shape exercised in CI. The timings are generated from the tier
 * bands with a fixed seed, so a passing simulation means "the tool works", never
 * "the event is calibrated".
 */
export function simulateRun(input: {
	slots: number[];
	tierOf: (slot: number) => string;
	players?: number;
	startedAt?: Date;
}): { solves: SolveTiming[]; startedAt: Date } {
	const players = input.players ?? 20;
	const startedAt = input.startedAt ?? new Date('2026-11-24T18:00:00Z');
	let seed = 0x2f6e2b1;
	const random = () => {
		// mulberry32: same sequence everywhere, which is what makes this a test fixture.
		seed = (seed + 0x6d2b79f5) >>> 0;
		let t = seed;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};

	const solves: SolveTiming[] = [];
	for (let p = 0; p < players; p += 1) {
		const participantId = 900_000 + p;
		let at = startedAt.getTime();
		let skip = 20 + Math.floor(random() * 10); // most players stall somewhere
		// ...but a few reach the end, so the last slots have data too.
		if (p < 3) skip = 30;
		for (const slot of input.slots) {
			const tier = input.tierOf(slot);
			const band = TIER_BANDS[tier] ?? { min: 120, max: 600 };
			// Bias towards the middle of the band, then add per-player speed.
			const centre = (band.min + band.max) / 2;
			const spread = (band.max - band.min) / 2;
			const factor = 0.75 + random() * 0.6 + p * 0.01 + slot / 60;
			at += Math.round(centre * factor + (random() - 0.5) * spread * 0.4) * 1000;
			if (slot > skip) break;
			solves.push({ participantId, slot, solvedAt: new Date(at), tier });
		}
	}
	return { solves, startedAt };
}

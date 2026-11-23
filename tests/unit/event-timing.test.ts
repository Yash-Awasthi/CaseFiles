import { describe, expect, it } from 'vitest';
import type { EventRow } from '../../src/lib/auth/types';
import {
	canAccessCompetition,
	canAccessWaitingRoom,
	canParticipantLogin,
	canSubmit,
	canViewFinalResults,
} from '../../src/lib/event/access';
import { getEventTiming } from '../../src/lib/event/timer';

const START = new Date('2026-06-01T10:00:00Z');
const START_SECONDS = Math.floor(START.getTime() / 1000);

function event(over: Partial<EventRow> = {}): EventRow {
	return {
		id: 1,
		name: 'Case Files',
		slug: 'case-files-dev-2026',
		state: 'LIVE',
		startedAt: START,
		durationSeconds: 600,
		secretVersion: 'v1',
		createdAt: START,
		keepData: false,
		endedAt: null,
		purgedAt: null,
		...over,
	} as unknown as EventRow;
}

const at = (secondsAfterStart: number) => new Date(START.getTime() + secondsAfterStart * 1000);

describe('event timing', () => {
	it('reports no countdown before the event starts', () => {
		const timing = getEventTiming(event({ state: 'READY', startedAt: null }), at(0));
		expect(timing).toMatchObject({
			state: 'READY',
			startedAt: null,
			endsAt: null,
			hasStarted: false,
			hasEnded: false,
			isLive: false,
			elapsedSeconds: 0,
			remainingSeconds: 600,
		});
	});

	it('derives endsAt from startedAt plus the configured duration', () => {
		const timing = getEventTiming(event(), at(100));
		expect(timing.startedAt).toBe(START_SECONDS);
		expect(timing.endsAt).toBe(START_SECONDS + 600);
		expect(timing.elapsedSeconds).toBe(100);
		expect(timing.remainingSeconds).toBe(500);
		expect(timing.isLive).toBe(true);
		expect(timing.hasEnded).toBe(false);
	});

	it('floors fractional milliseconds instead of rounding up', () => {
		const timing = getEventTiming(event(), new Date(START.getTime() + 1500));
		expect(timing.serverNow).toBe(START_SECONDS + 1);
		expect(timing.elapsedSeconds).toBe(1);
	});

	it('treats the exact end instant as expired, with both counters at zero', () => {
		const timing = getEventTiming(event(), at(600));
		expect(timing.remainingSeconds).toBe(0);
		expect(timing.isLive).toBe(false);
		expect(timing.hasEnded).toBe(true);
	});

	it('never reports negative elapsed time from a clock that went backwards', () => {
		const timing = getEventTiming(event(), at(-30));
		expect(timing.elapsedSeconds).toBe(0);
		expect(timing.remainingSeconds).toBe(630);
		expect(timing.isLive).toBe(true);
	});

	it('treats every ended state as ended even without a start timestamp', () => {
		for (const state of ['FROZEN', 'REVIEW', 'RESULTS_PUBLISHED', 'ARCHIVED'] as const) {
			const timing = getEventTiming(event({ state, startedAt: null }), at(0));
			expect(timing.hasEnded, state).toBe(true);
			expect(timing.isLive, state).toBe(false);
		}
	});

	it('keeps READY and DRAFT as not ended, and does not call them live', () => {
		for (const state of ['DRAFT', 'READY'] as const) {
			const timing = getEventTiming(event({ state, startedAt: null }), at(0));
			expect(timing.hasEnded, state).toBe(false);
			expect(timing.isLive, state).toBe(false);
		}
	});
});

describe('event access policies', () => {
	it('allows login in exactly READY, LIVE and FROZEN', () => {
		const allowed = (['DRAFT', 'READY', 'LIVE', 'FROZEN', 'REVIEW', 'RESULTS_PUBLISHED', 'ARCHIVED'] as const).filter(
			canParticipantLogin,
		);
		expect(allowed).toEqual(['READY', 'LIVE', 'FROZEN']);
	});

	it('opens the waiting room only while READY', () => {
		expect(canAccessWaitingRoom('READY')).toBe(true);
		expect(canAccessWaitingRoom('LIVE')).toBe(false);
		expect(canAccessWaitingRoom('DRAFT')).toBe(false);
	});

	it('follows the clock for the competition and for submissions', () => {
		expect(canAccessCompetition(event(), at(10))).toBe(true);
		expect(canAccessCompetition(event(), at(700))).toBe(false);
		expect(canSubmit(event(), at(10))).toBe(true);
		expect(canSubmit(event(), at(700))).toBe(false);
		expect(canSubmit(event({ state: 'FROZEN' }), at(10))).toBe(false);
		expect(canSubmit(event({ startedAt: null, state: 'READY' }), at(10))).toBe(false);
	});

	it('shows final results only once they are published', () => {
		expect(canViewFinalResults('RESULTS_PUBLISHED')).toBe(true);
		expect(canViewFinalResults('ARCHIVED')).toBe(false);
		expect(canViewFinalResults('REVIEW')).toBe(false);
	});
});

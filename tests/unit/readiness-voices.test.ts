import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/voices';
import type { CheckResult } from '../../scripts/lib/readiness/types';

const NOW = new Date('2026-11-26T00:00:00Z');
const Q18 = 'assets/audio/voicemail-q18.wav';
const Q23 = 'assets/audio/tape-q23.wav';

interface RecordedVoice {
	character: string;
	performer: string;
	releaseRef: string;
}

interface TtsSettings {
	vendor: string;
	licenceId: string;
	commercialUse: boolean;
}

interface TtsVoice {
	character: string;
	tts: TtsSettings;
}

type Voice = RecordedVoice | TtsVoice;

interface Evidence {
	q18: { path: string; voices: Voice[] };
	q23: { path: string };
}

function caller(): RecordedVoice {
	return { character: 'caller', performer: 'Ada Nwosu', releaseRef: 'release-2026-11-03-ada' };
}

function mira(overrides: Partial<TtsSettings> = {}): TtsVoice {
	return {
		character: 'mira',
		tts: { vendor: 'Example Voice', licenceId: 'commercial-2026-114', commercialUse: true, ...overrides },
	};
}

function evidence(voices: Voice[] = [caller(), mira()]): Evidence {
	return {
		q18: { path: Q18, voices },
		q23: { path: Q23 },
	};
}

function entry(slot: number, source: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: `audio-q${slot}`,
		kind: 'audio',
		slot,
		source,
		derivation: 'none',
		alt: `Audio recording for slot ${slot}.`,
		rights: { holder: 'CaseFiles', licence: 'CC0-1.0', reference: 'release-2026-11-03-ada' },
		...overrides,
	};
}

let root = '';

function writeManifest(entries: Record<string, unknown>[]): void {
	writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify({ version: 1, assets: entries }));
}

function run(body: Evidence): CheckResult {
	return check.evaluate(body, { root, now: NOW, evidencePath: 'ops/readiness/voices.json' });
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'readiness-voices-'));
	mkdirSync(join(root, 'assets/audio'), { recursive: true });
	for (const file of [Q18, Q23]) writeFileSync(join(root, file), 'RIFF');
	writeManifest([entry(18, Q18), entry(23, Q23)]);
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

describe('readiness voices check', () => {
	it('passes a recorded caller, a commercial TTS voice and the tape', () => {
		const result = run(evidence());
		expect(result.level).toBe('pass');
		expect(result.problems).toEqual([]);
		expect(result.detail).toBe('2 voices for Q18 and the Q23 tape present with releases');
	});

	it('fails when only one voice is declared', () => {
		const result = run(evidence([caller()]));
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes('at least 2'))).toBe(true);
	});

	it('fails a TTS voice whose licence is not commercial', () => {
		const result = run(evidence([caller(), mira({ commercialUse: false })]));
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes('commercialUse'))).toBe(true);
	});

	it('fails a demo TTS licence', () => {
		const result = run(evidence([caller(), mira({ licenceId: 'demo-123' })]));
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes('licenceId'))).toBe(true);
	});

	it('fails a placeholder performer release', () => {
		const result = run(
			evidence([{ character: 'caller', performer: 'Ada Nwosu', releaseRef: 'TBD' }, mira()]),
		);
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes('releaseRef'))).toBe(true);
	});

	it('fails when the Q23 tape file is absent', () => {
		rmSync(join(root, Q23));
		const result = run(evidence());
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes(Q23))).toBe(true);
	});

	it('fails when an audio file is missing from the manifest', () => {
		writeManifest([entry(18, Q18)]);
		const result = run(evidence());
		expect(result.level).toBe('fail');
		expect(result.problems.some((problem) => problem.includes(Q23) && problem.includes('manifest'))).toBe(
			true,
		);
	});
});

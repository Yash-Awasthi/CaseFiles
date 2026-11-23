/**
 * Readiness: Q18 needs two voiced lines and Q23 a tape loop.
 *
 * The check proves the recordings are declared and that a rights record sits
 * behind each one; it cannot hear the audio. A performer line needs a release
 * reference, a TTS line needs a commercial licence, and both files need a
 * manifest entry with rights and alt text before they can be published.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	type AssetManifest,
	parseManifest,
	rightsProblems,
} from '../../../../src/lib/assets/pipeline';
import { duplicates, isPlaceholder, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

const Q18_PATH = 'assets/audio/voicemail-q18.wav';
const Q23_PATH = 'assets/audio/tape-q23.wav';
const MANIFEST_PATH = 'assets/manifest.json';
const NON_COMMERCIAL = /(demo|trial|non[- ]?commercial|cc[- ]?by[- ]?nc|personal[- ]?use|watermark)/i;

function object(value: unknown): Record<string, unknown> | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function placeholderProblem(field: string, value: string): string | null {
	if (value === '') return `${field} is missing`;
	if (isPlaceholder(value)) return `${field} "${value}" is a placeholder`;
	return null;
}

function loadManifest(root: string, problems: string[]): AssetManifest | null {
	const file = join(root, MANIFEST_PATH);
	if (!existsSync(file)) {
		problems.push(`${MANIFEST_PATH} is missing`);
		return null;
	}
	try {
		return parseManifest(JSON.parse(readFileSync(file, 'utf8')) as unknown);
	} catch (error) {
		problems.push(`${MANIFEST_PATH}: ${message(error)}`);
		return null;
	}
}

function assetProblems(
	manifest: AssetManifest,
	source: string,
	slot: number,
	now: Date,
	problems: string[],
): void {
	const entry = manifest.assets.find((asset) => asset.source === source);
	if (entry === undefined) {
		problems.push(`${source} is not declared in ${MANIFEST_PATH}`);
		return;
	}
	if (entry.kind !== 'audio') problems.push(`${entry.id}: kind ${entry.kind} is not audio`);
	if (entry.slot !== slot) problems.push(`${entry.id}: slot ${entry.slot} is not ${slot}`);
	for (const problem of rightsProblems(entry, now)) problems.push(problem);
	if (text(entry.alt) === '') problems.push(`${entry.id}: no alt text`);
	for (const field of ['holder', 'licence', 'reference'] as const) {
		const problem = placeholderProblem(field, text(entry.rights[field]));
		if (problem !== null) problems.push(`${entry.id}: ${problem}`);
	}
}

function voiceProblems(value: unknown, problems: string[]): void {
	if (!Array.isArray(value)) {
		problems.push('q18.voices is not an array');
		return;
	}
	if (value.length < 2) {
		problems.push(`q18.voices has ${value.length} entries; at least 2 are required`);
	}
	const characters: string[] = [];
	for (const [index, raw] of value.entries()) {
		const voice = object(raw);
		const at = `q18.voices[${index}]`;
		if (voice === null) {
			problems.push(`${at} is not an object`);
			continue;
		}
		const character = text(voice.character);
		const characterProblem = placeholderProblem('character', character);
		if (characterProblem !== null) problems.push(`${at}: ${characterProblem}`);
		else characters.push(character.toLowerCase());

		const performer = text(voice.performer);
		const releaseRef = text(voice.releaseRef);
		const performerProblem = placeholderProblem('performer', performer);
		const releaseProblem = placeholderProblem('releaseRef', releaseRef);
		if (performerProblem === null && releaseProblem === null) continue;
		if (voice.tts === undefined) {
			if (performerProblem !== null) problems.push(`${at}: ${performerProblem}`);
			if (releaseProblem !== null) problems.push(`${at}: ${releaseProblem}`);
			continue;
		}

		const tts = object(voice.tts);
		if (tts === null) {
			problems.push(`${at}: tts is not an object`);
			continue;
		}
		const vendor = text(tts.vendor);
		const licenceId = text(tts.licenceId);
		const vendorProblem = placeholderProblem('tts vendor', vendor);
		const licenceProblem = placeholderProblem('tts licenceId', licenceId);
		if (vendorProblem !== null) problems.push(`${at}: ${vendorProblem}`);
		if (licenceProblem !== null) problems.push(`${at}: ${licenceProblem}`);
		if (tts.commercialUse !== true) problems.push(`${at}: tts commercialUse is not true`);
		if (vendor !== '' && NON_COMMERCIAL.test(vendor)) {
			problems.push(`${at}: tts vendor "${vendor}" is not a commercial licence`);
		}
		if (licenceId !== '' && NON_COMMERCIAL.test(licenceId)) {
			problems.push(`${at}: tts licenceId "${licenceId}" is not a commercial licence`);
		}
	}
	for (const repeated of duplicates(characters)) {
		problems.push(`q18.voices: character "${repeated}" appears more than once`);
	}
}

export const check: ReadinessCheck = {
	id: 'voices',
	rows: ['1.1', '1.4'],
	needs:
		'two recorded voices or a licensed commercial TTS render for Q18, and a recorded Q23 tape loop, with performer releases or licence ids',
	evaluate(raw: unknown, ctx: CheckContext): CheckResult {
		const problems: string[] = [];
		try {
			const evidence = object(raw);
			if (evidence === null) {
				problems.push('evidence is not an object');
			} else {
				const declared: Array<{ source: string; slot: number }> = [];
				const q18 = object(evidence.q18);
				const q23 = object(evidence.q23);
				if (q18 === null) problems.push('q18 is not an object');
				if (q23 === null) problems.push('q23 is not an object');

				if (q18 !== null) {
					if (text(q18.path) !== Q18_PATH) {
						problems.push(`q18.path must be ${Q18_PATH}`);
					} else {
						if (!existsSync(join(ctx.root, Q18_PATH))) problems.push(`${Q18_PATH} is missing`);
						declared.push({ source: Q18_PATH, slot: 18 });
					}
					voiceProblems(q18.voices, problems);
				}

				if (q23 !== null) {
					if (text(q23.path) !== Q23_PATH) {
						problems.push(`q23.path must be ${Q23_PATH}`);
					} else {
						if (!existsSync(join(ctx.root, Q23_PATH))) problems.push(`${Q23_PATH} is missing`);
						declared.push({ source: Q23_PATH, slot: 23 });
					}
				}

				if (declared.length > 0) {
					const manifest = loadManifest(ctx.root, problems);
					if (manifest !== null) {
						for (const asset of declared) {
							assetProblems(manifest, asset.source, asset.slot, ctx.now, problems);
						}
					}
				}
			}
		} catch (error) {
			return {
				level: 'fail',
				detail: '1 problem(s)',
				problems: [`evaluation failed: ${message(error)}`],
			};
		}
		if (problems.length > 0) return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
		return {
			level: 'pass',
			detail: '2 voices for Q18 and the Q23 tape present with releases',
			problems: [],
		};
	},
};

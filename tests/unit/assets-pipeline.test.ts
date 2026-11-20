/**
 * The source-asset pipeline: identity, rights and the publish gate.
 *
 * These are the two failure modes that matter and are easy to get wrong: a
 * derivative that quietly survives a replaced source, and an asset whose licence ran
 * out being published anyway. Both are asserted here rather than trusted to review.
 */
import { describe, expect, it } from 'vitest';
import {
	AssetError,
	assertPublishable,
	derivativeKey,
	parseManifest,
	requiredSources,
	rightsProblems,
	uploadPlan,
	type AssetManifest,
} from '../../src/lib/assets/pipeline';

const GOOD = {
	id: 'q07-plate',
	kind: 'photo',
	slot: 7,
	source: 'assets/photos/q07-plate.jpg',
	derivation: 'downscale',
	alt: 'Seven figures on the Vale Estate steps, 1968.',
	rights: { holder: 'Vale Estate Archive', licence: 'CC BY 4.0', reference: 'VA-1968-114' },
};

const manifest = (assets: unknown[]): AssetManifest => parseManifest({ version: 1, assets });
const NOW = new Date('2026-06-01T00:00:00Z');

describe('manifest validation', () => {
	it('accepts a well-formed entry', () => {
		const parsed = manifest([GOOD]);
		expect(parsed.assets[0]).toMatchObject({ id: 'q07-plate', slot: 7, derivation: 'downscale' });
	});

	it('rejects duplicates, bad ids, unknown kinds and out-of-range slots', () => {
		expect(() => manifest([GOOD, GOOD])).toThrow(AssetError);
		expect(() => manifest([{ ...GOOD, id: 'Q07 Plate' }])).toThrow(/kebab-case/);
		expect(() => manifest([{ ...GOOD, kind: 'video' }])).toThrow(/unknown kind/);
		expect(() => manifest([{ ...GOOD, slot: 31 }])).toThrow(/outside 1–30/);
		expect(() => manifest([{ ...GOOD, derivation: 'upscale' }])).toThrow(/unknown derivation/);
	});

	it('requires alt text — an image without it is invisible to a screen reader', () => {
		expect(() => manifest([{ ...GOOD, alt: '   ' }])).toThrow(/alt text/);
	});

	it('rejects a manifest that is not version 1 or has no assets array', () => {
		expect(() => parseManifest({ version: 2, assets: [] })).toThrow(/version must be 1/);
		expect(() => parseManifest({ version: 1 })).toThrow(/assets must be an array/);
		expect(() => parseManifest(null)).toThrow(/not an object/);
	});
});

describe('rights', () => {
	it('names every missing field, not just the first', () => {
		const [entry] = manifest([{ ...GOOD, rights: { holder: '', licence: '', reference: '' } }]).assets;
		expect(rightsProblems(entry, NOW)).toEqual([
			'q07-plate: no rights holder',
			'q07-plate: no licence',
			'q07-plate: no rights reference',
		]);
	});

	it('blocks an expired licence and allows one that expires later', () => {
		const [expired] = manifest([
			{ ...GOOD, rights: { ...GOOD.rights, expiresAt: '2026-05-31T00:00:00Z' } },
		]).assets;
		expect(rightsProblems(expired, NOW)).toEqual(['q07-plate: licence expired on 2026-05-31T00:00:00Z — cannot publish']);

		const [live] = manifest([{ ...GOOD, rights: { ...GOOD.rights, expiresAt: '2027-01-01' } }]).assets;
		expect(rightsProblems(live, NOW)).toEqual([]);
	});

	it('treats an unparseable expiry as a problem rather than a perpetual licence', () => {
		const [entry] = manifest([{ ...GOOD, rights: { ...GOOD.rights, expiresAt: 'next spring' } }]).assets;
		expect(rightsProblems(entry, NOW)[0]).toMatch(/not a date/);
	});

	it('gates publishing on the whole manifest', () => {
		expect(() => assertPublishable(manifest([GOOD]), NOW)).not.toThrow();
		expect(() =>
			assertPublishable(manifest([GOOD, { ...GOOD, id: 'q16-plate', rights: { holder: 'x', licence: 'y', reference: 'z', expiresAt: '2020-01-01' } }]), NOW),
		).toThrow(AssetError);
	});
});

describe('derivative keys', () => {
	it('is stable for the same source bytes and changes when the source changes', () => {
		const [entry] = manifest([GOOD]).assets;
		const a = derivativeKey({ entry, sourceSha: 'aaa' });
		const b = derivativeKey({ entry, sourceSha: 'aaa' });
		const c = derivativeKey({ entry, sourceSha: 'bbb' });
		expect(a).toBe(b);
		expect(a).not.toBe(c);
		expect(a).toBe('assets/q07-plate/aaa/downscale');
	});

	it('scopes a per-player derivative by roll and refuses one without it', () => {
		const [entry] = manifest([{ ...GOOD, derivation: 'per-player' }]).assets;
		expect(derivativeKey({ entry, sourceSha: 'abc', rollNumber: 25_115_000 })).toBe(
			'assets/q07-plate/abc/25115000',
		);
		expect(derivativeKey({ entry, sourceSha: 'abc', rollNumber: 25_115_001 })).not.toBe(
			derivativeKey({ entry, sourceSha: 'abc', rollNumber: 25_115_000 }),
		);
		expect(() => derivativeKey({ entry, sourceSha: 'abc' })).toThrow(/needs a roll number/);
	});

	it('never lets an id or derivation escape the assets prefix', () => {
		const [entry] = manifest([GOOD]).assets;
		const key = derivativeKey({ entry, sourceSha: 'abc' });
		expect(key.startsWith('assets/')).toBe(true);
		expect(key.includes('..')).toBe(false);
	});
});

describe('upload plan', () => {
	it('is deterministic and names the source of every object', () => {
		const m = manifest([GOOD, { ...GOOD, id: 'room-tone', kind: 'audio', slot: 18, derivation: 'loop', source: 'assets/audio/room-tone-loop.wav' }]);
		const shas = { 'assets/photos/q07-plate.jpg': 'aaa', 'assets/audio/room-tone-loop.wav': 'bbb' };
		const plan = uploadPlan(m, shas);
		expect(plan).toHaveLength(2);
		expect(plan).toEqual([...plan].sort((a, b) => a.localeCompare(b)));
		expect(plan[0]).toMatch(/^assets\/[a-z0-9-]+\/[a-f0-9]+\/[a-z-]+ {2}<- {2}assets\//);
		expect(requiredSources(m)).toEqual(['assets/audio/room-tone-loop.wav', 'assets/photos/q07-plate.jpg']);
	});

	it('refuses to plan an object whose source was never hashed', () => {
		expect(() => uploadPlan(manifest([GOOD]), {})).toThrow(/no hash for/);
	});
});

describe('the committed manifest', () => {
	it('is valid and every declared source exists', async () => {
		const { readFileSync, existsSync } = await import('node:fs');
		const raw = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as unknown;
		const parsed = parseManifest(raw);
		expect(parsed.assets.length).toBeGreaterThan(0);
		for (const entry of parsed.assets) {
			expect(existsSync(entry.source), `${entry.id} source missing: ${entry.source}`).toBe(true);
			expect(rightsProblems(entry, new Date())).toEqual([]);
		}
	});
});

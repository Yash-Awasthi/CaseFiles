import { describe, expect, it } from 'vitest';
import {
	AssetError,
	ASSET_KINDS,
	DERIVATIONS,
	assertPublishable,
	derivativeKey,
	parseManifest,
	requiredSources,
	rightsProblems,
	uploadPlan,
	type AssetEntry,
} from '../../src/lib/assets/pipeline';

const NOW = new Date('2026-06-01T00:00:00Z');

function entry(over: Partial<AssetEntry> = {}): AssetEntry {
	return {
		id: 'ledger-scan',
		kind: 'scan',
		slot: 7,
		source: 'assets/sources/ledger.jpg',
		derivation: 'downscale',
		rights: { holder: 'Case archive', licence: 'CC-BY-4.0', reference: 'contract-12' },
		alt: 'A torn page from the 1998 ledger',
		...over,
	};
}

const manifest = (...assets: AssetEntry[]) => ({ version: 1 as const, assets });

function code(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (error) {
		return error instanceof AssetError ? error.code : `not-an-asset-error:${String(error)}`;
	}
	return undefined;
}

describe('asset manifest parsing', () => {
	it('accepts a well-formed manifest and keeps every field', () => {
		const parsed = parseManifest({
			version: 1,
			assets: [
				{
					id: 'ledger-scan',
					kind: 'scan',
					slot: 7,
					source: ' assets/sources/ledger.jpg ',
					derivation: 'downscale',
					alt: '  A torn page  ',
					rights: { holder: ' Archive ', licence: ' CC-BY-4.0 ', reference: ' contract-12 ', expiresAt: '2030-01-01' },
				},
			],
		});
		expect(parsed.assets).toHaveLength(1);
		expect(parsed.assets[0]).toMatchObject({
			id: 'ledger-scan',
			kind: 'scan',
			slot: 7,
			source: 'assets/sources/ledger.jpg',
			derivation: 'downscale',
			alt: 'A torn page',
			rights: { holder: 'Archive', licence: 'CC-BY-4.0', reference: 'contract-12', expiresAt: '2030-01-01' },
		});
	});

	it('omits expiresAt when the permission is perpetual', () => {
		const parsed = parseManifest({
			version: 1,
			assets: [
				{
					id: 'ledger-scan',
					kind: 'scan',
					slot: 7,
					source: 'assets/sources/ledger.jpg',
					derivation: 'none',
					alt: 'A torn page',
					rights: { holder: 'Archive', licence: 'CC-BY-4.0', reference: 'contract-12' },
				},
			],
		});
		expect('expiresAt' in parsed.assets[0].rights).toBe(false);
	});

	it('refuses a shape it does not understand', () => {
		expect(code(() => parseManifest(null))).toBe('invalid_manifest');
		expect(code(() => parseManifest('manifest'))).toBe('invalid_manifest');
		expect(code(() => parseManifest({ version: 2, assets: [] }))).toBe('invalid_manifest');
		expect(code(() => parseManifest({ version: 1, assets: 'none' }))).toBe('invalid_manifest');
		expect(code(() => parseManifest({ version: 1, assets: [null] }))).toBe('invalid_manifest');
	});

	it('refuses an id that is not kebab-case, and a duplicate id', () => {
		expect(code(() => parseManifest(manifest(entry({ id: 'Ledger Scan' }))))).toBe('bad_id');
		expect(code(() => parseManifest(manifest(entry(), entry({ slot: 8 }))))).toBe('duplicate_id');
	});

	it('refuses an unknown kind or derivation', () => {
		expect(code(() => parseManifest(manifest(entry({ kind: 'video' as never }))))).toBe('invalid_manifest');
		expect(code(() => parseManifest(manifest(entry({ derivation: 'crop' as never }))))).toBe('invalid_manifest');
	});

	it('refuses a slot outside 1-30 or a non-integer', () => {
		expect(code(() => parseManifest(manifest(entry({ slot: 0 }))))).toBe('bad_slot');
		expect(code(() => parseManifest(manifest(entry({ slot: 31 }))))).toBe('bad_slot');
		expect(code(() => parseManifest(manifest(entry({ slot: 2.5 }))))).toBe('bad_slot');
	});

	it('refuses missing alt text and a missing source path', () => {
		expect(code(() => parseManifest(manifest(entry({ alt: '   ' }))))).toBe('missing_alt');
		expect(code(() => parseManifest(manifest(entry({ source: ' ' }))))).toBe('invalid_manifest');
	});

	it('lists the kinds and derivations it accepts', () => {
		expect(ASSET_KINDS).toEqual(['photo', 'audio', 'scan', 'texture']);
		expect(DERIVATIONS).toEqual(['none', 'per-player', 'downscale', 'loop']);
	});
});

describe('rights review', () => {
	it('accepts a complete, unexpired licence', () => {
		expect(rightsProblems(entry(), NOW)).toEqual([]);
		expect(() => assertPublishable(manifest(entry()), NOW)).not.toThrow();
	});

	it('reports every missing field at once', () => {
		const problems = rightsProblems(entry({ rights: { holder: '', licence: '', reference: '' } }), NOW);
		expect(problems).toHaveLength(3);
		expect(problems.join(' ')).toContain('no rights holder');
		expect(problems.join(' ')).toContain('no licence');
		expect(problems.join(' ')).toContain('no rights reference');
		expect(code(() => assertPublishable(manifest(entry({ rights: { holder: '', licence: '', reference: '' } })), NOW))).toBe(
			'missing_rights',
		);
	});

	it('treats an expired or unparseable expiry as unpublishable', () => {
		const expired = entry({ rights: { holder: 'A', licence: 'L', reference: 'R', expiresAt: '2020-01-01' } });
		expect(rightsProblems(expired, NOW)[0]).toContain('licence expired');
		expect(code(() => assertPublishable(manifest(expired), NOW))).toBe('rights_expired');

		const broken = entry({ rights: { holder: 'A', licence: 'L', reference: 'R', expiresAt: 'not-a-date' } });
		expect(rightsProblems(broken, NOW)[0]).toContain('expiresAt is not a date');
		expect(code(() => assertPublishable(manifest(broken), NOW))).toBe('missing_rights');
	});
});

describe('source and derivative keys', () => {
	it('dedupes and sorts the files a bake must read', () => {
		const two = manifest(
			entry({ id: 'second-scan', source: 'assets/sources/b.jpg', slot: 8 }),
			entry({ id: 'first-scan', source: 'assets/sources/a.jpg', slot: 9 }),
			entry({ id: 'third-scan', source: 'assets/sources/a.jpg', slot: 10 }),
		);
		expect(requiredSources(two)).toEqual(['assets/sources/a.jpg', 'assets/sources/b.jpg']);
	});

	it('keys a shared derivative by source hash and derivation', () => {
		expect(derivativeKey({ entry: entry(), sourceSha: 'abc123' })).toBe('assets/ledger-scan/abc123/downscale');
	});

	it('keys a per-player derivative by roll, and refuses one without a roll', () => {
		const perPlayer = entry({ derivation: 'per-player' });
		expect(derivativeKey({ entry: perPlayer, sourceSha: 'abc123', rollNumber: 25115007 })).toBe(
			'assets/ledger-scan/abc123/25115007',
		);
		expect(code(() => derivativeKey({ entry: perPlayer, sourceSha: 'abc123' }))).toBe('invalid_manifest');
		expect(code(() => derivativeKey({ entry: perPlayer, sourceSha: 'abc123', rollNumber: 0 }))).toBe('invalid_manifest');
	});

	it('plans one sorted line per asset and names a missing hash', () => {
		const plan = uploadPlan(
			manifest(
				entry({ id: 'second-scan', source: 'assets/sources/b.jpg', slot: 8 }),
				entry({ id: 'first-scan', source: 'assets/sources/a.jpg', slot: 9, kind: 'photo' }),
			),
			{ 'assets/sources/a.jpg': 'sha-a', 'assets/sources/b.jpg': 'sha-b' },
		);
		expect(plan).toEqual([
			'assets/first-scan/sha-a/downscale  <-  assets/sources/a.jpg (photo, Q09)',
			'assets/second-scan/sha-b/downscale  <-  assets/sources/b.jpg (scan, Q08)',
		]);
		expect(code(() => uploadPlan(manifest(entry()), {}))).toBe('source_hash_missing');
	});
});

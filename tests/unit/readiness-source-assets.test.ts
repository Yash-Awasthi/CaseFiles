import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { check } from '../../scripts/lib/readiness/checks/source-assets';
import type { CheckContext } from '../../scripts/lib/readiness/types';

const NOW = new Date('2026-11-26T00:00:00Z');
const EVIDENCE = 'ops/readiness/source-assets.json';

interface AssetSpec {
	id: string;
	slot: number;
	kind: string;
	path: string;
}

const ASSETS: readonly AssetSpec[] = [
	{ id: 'q07-plate', slot: 7, kind: 'photo', path: 'assets/photos/q07-plate.jpg' },
	{ id: 'q16-plate', slot: 16, kind: 'photo', path: 'assets/photos/q16-plate.jpg' },
	{ id: 'q10-doll', slot: 10, kind: 'photo', path: 'assets/photos/q10-doll.jpg' },
	{ id: 'q10-portrait-01', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-01.jpg' },
	{ id: 'q10-portrait-02', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-02.jpg' },
	{ id: 'q10-portrait-03', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-03.jpg' },
	{ id: 'q10-portrait-04', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-04.jpg' },
	{ id: 'q10-portrait-05', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-05.jpg' },
	{ id: 'q10-portrait-06', slot: 10, kind: 'photo', path: 'assets/photos/q10-portrait-06.jpg' },
	{ id: 'q25-group', slot: 25, kind: 'photo', path: 'assets/photos/q25-group.jpg' },
	{ id: 'q03-notebook', slot: 3, kind: 'scan', path: 'assets/scans/q03-notebook.jpg' },
	{ id: 'q20-notebook', slot: 20, kind: 'scan', path: 'assets/scans/q20-notebook.jpg' },
	{ id: 'q27-notebook', slot: 27, kind: 'scan', path: 'assets/scans/q27-notebook.jpg' },
];

interface Rights {
	holder: string;
	licence: string;
	reference: string;
	expiresAt?: string;
}

interface ManifestEntry {
	id: string;
	kind: string;
	slot: number;
	source: string;
	derivation: string;
	alt: string;
	rights: Rights;
}

interface Manifest {
	version: number;
	assets: ManifestEntry[];
}

interface EvidenceEntry {
	id: string;
	path: string;
	slot: number;
	acquiredFrom: string;
}

interface Evidence {
	assets: EvidenceEntry[];
}

interface Fixture {
	ctx: CheckContext;
	manifest: Manifest;
	evidence: Evidence;
	saveManifest(): void;
}

function manifestFixture(): Manifest {
	return {
		version: 1,
		assets: ASSETS.map((asset) => ({
			id: asset.id,
			kind: asset.kind,
			slot: asset.slot,
			source: asset.path,
			derivation: 'downscale',
			alt: `Photograph for ${asset.id}.`,
			rights: {
				holder: 'Mira Vale estate',
				licence: 'written permission 2026-11-20',
				reference: 'estate-permission-2026-11-20',
			},
		})),
	};
}

function evidenceFixture(): Evidence {
	return {
		assets: ASSETS.map((asset) => ({
			id: asset.id,
			path: asset.path,
			slot: asset.slot,
			acquiredFrom: 'Mira Vale estate, written permission 2026-11-20',
		})),
	};
}

function writeAll(root: string, manifest: Manifest): void {
	for (const asset of ASSETS) {
		const file = join(root, asset.path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, 'JPEG');
	}
	mkdirSync(join(root, 'assets'), { recursive: true });
	writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify(manifest));
}

function withFixture(run: (fixture: Fixture) => void): void {
	const root = mkdtempSync(join(tmpdir(), 'readiness-sa-'));
	try {
		const manifest = manifestFixture();
		writeAll(root, manifest);
		run({
			ctx: { root, now: NOW, evidencePath: EVIDENCE },
			manifest,
			evidence: evidenceFixture(),
			saveManifest: () => writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify(manifest)),
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

describe('source assets readiness check', () => {
	it('passes complete files, manifest rights and evidence', () => {
		withFixture(({ ctx, evidence }) => {
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('pass');
			expect(result.problems).toEqual([]);
			expect(result.detail).toBe('13 source files present with rights and alt text');
		});
	});

	it('fails when a source file is absent', () => {
		withFixture(({ ctx, evidence }) => {
			rmSync(join(ctx.root, 'assets/photos/q10-portrait-03.jpg'));
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('fail');
			expect(result.problems).toContain('file absent: assets/photos/q10-portrait-03.jpg');
		});
	});

	it('fails on a placeholder licence', () => {
		withFixture(({ ctx, evidence, manifest, saveManifest }) => {
			manifest.assets[0].rights.licence = 'TBD';
			saveManifest();
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('fail');
			expect(result.problems).toContain('q07-plate: rights licence is a placeholder');
		});
	});

	it('fails on an expired licence', () => {
		withFixture(({ ctx, evidence, manifest, saveManifest }) => {
			manifest.assets[0].rights.expiresAt = '2025-01-01';
			saveManifest();
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('fail');
			expect(result.problems.join(' ')).toContain('licence expired on 2025-01-01');
		});
	});

	it('fails on an empty acquiredFrom', () => {
		withFixture(({ ctx, evidence }) => {
			evidence.assets[0].acquiredFrom = '';
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('fail');
			expect(result.problems).toContain('q07-plate: acquiredFrom is missing or a placeholder');
		});
	});

	it('fails on an evidence id that is not required', () => {
		withFixture(({ ctx, evidence }) => {
			evidence.assets.push({
				id: 'q99-plate',
				path: 'assets/photos/q99-plate.jpg',
				slot: 99,
				acquiredFrom: 'Mira Vale estate, written permission 2026-11-20',
			});
			const result = check.evaluate(evidence, ctx);
			expect(result.level).toBe('fail');
			expect(result.problems).toContain('q99-plate: not a required asset');
		});
	});
});

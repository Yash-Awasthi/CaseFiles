/**
 * Readiness: the real photographs and scans behind the period slots.
 *
 * The check proves each source file exists, that the manifest carries rights and
 * alt text for it, and that the evidence names where it came from. It cannot see
 * the picture, so a pass means the paperwork is in order, not that it shows the
 * right thing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	type AssetKind,
	type AssetManifest,
	parseManifest,
	rightsProblems,
} from '../../../../src/lib/assets/pipeline';
import { duplicates, isPlaceholder, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

interface RequiredAsset {
	id: string;
	slot: number;
	kind: AssetKind;
	path: string;
}

const REQUIRED: readonly RequiredAsset[] = [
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

const REQUIRED_IDS = new Set(REQUIRED.map((asset) => asset.id));
const MANIFEST_PATH = 'assets/manifest.json';

function object(value: unknown): Record<string, unknown> | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function loadManifest(root: string): { manifest: AssetManifest } | { problem: string } {
	try {
		const raw = JSON.parse(readFileSync(join(root, MANIFEST_PATH), 'utf8')) as unknown;
		return { manifest: parseManifest(raw) };
	} catch (error) {
		return { problem: `manifest unreadable: ${message(error)}` };
	}
}

export const check: ReadinessCheck = {
	id: 'source-assets',
	rows: ['1.2', '1.3', '1.5'],
	needs:
		"the period plates and Mira's notebook scans, each with holder, licence, reference and alt text",
	evaluate(raw: unknown, ctx: CheckContext): CheckResult {
		const problems: string[] = [];
		try {
			const evidence = object(raw);
			if (evidence === null || !Array.isArray(evidence.assets)) {
				return {
					level: 'fail',
					detail: '1 problem(s)',
					problems: ['evidence must be an object with an assets array'],
				};
			}
			const list: unknown[] = evidence.assets;
			const entries: Array<{ entry: Record<string, unknown>; index: number }> = [];
			list.forEach((item, index) => {
				const entry = object(item);
				if (entry === null) {
					problems.push(`asset #${index} is not an object`);
					return;
				}
				entries.push({ entry, index });
			});

			const byId = new Map<string, Record<string, unknown>>();
			for (const { entry, index } of entries) {
				const id = text(entry.id);
				if (id === '') {
					problems.push(`asset #${index}: missing id`);
					continue;
				}
				if (!byId.has(id)) byId.set(id, entry);
			}
			const repeated = duplicates(entries.map(({ entry }) => text(entry.id)));
			if (repeated.length > 0) problems.push(`duplicate evidence ids: ${repeated.join(', ')}`);
			for (const id of byId.keys()) {
				if (!REQUIRED_IDS.has(id)) problems.push(`${id}: not a required asset`);
			}

			for (const asset of REQUIRED) {
				const entry = byId.get(asset.id);
				if (entry === undefined) {
					problems.push(`${asset.id}: no evidence entry`);
				} else {
					const given = text(entry.path);
					if (given !== asset.path) {
						problems.push(`${asset.id}: path ${given} is not ${asset.path}`);
					}
					if (Number(entry.slot) !== asset.slot) {
						problems.push(`${asset.id}: slot ${String(entry.slot)} is not ${asset.slot}`);
					}
					const acquired = text(entry.acquiredFrom);
					if (acquired === '' || isPlaceholder(acquired)) {
						problems.push(`${asset.id}: acquiredFrom is missing or a placeholder`);
					}
				}
				if (!existsSync(join(ctx.root, asset.path))) {
					problems.push(`file absent: ${asset.path}`);
				}
			}

			const loaded = loadManifest(ctx.root);
			if ('problem' in loaded) {
				problems.push(loaded.problem);
			} else {
				const manifestById = new Map(loaded.manifest.assets.map((entry) => [entry.id, entry]));
				for (const asset of REQUIRED) {
					const entry = manifestById.get(asset.id);
					if (entry === undefined) {
						problems.push(`${asset.id}: not in the manifest`);
						continue;
					}
					if (entry.source !== asset.path) {
						problems.push(`${asset.id}: source ${entry.source} is not ${asset.path}`);
					}
					if (entry.slot !== asset.slot) {
						problems.push(`${asset.id}: slot ${entry.slot} is not ${asset.slot}`);
					}
					if (entry.kind !== asset.kind) {
						problems.push(`${asset.id}: kind ${entry.kind} is not ${asset.kind}`);
					}
					for (const problem of rightsProblems(entry, ctx.now)) problems.push(problem);
					for (const field of ['holder', 'licence', 'reference'] as const) {
						if (isPlaceholder(entry.rights[field])) {
							problems.push(`${asset.id}: rights ${field} is a placeholder`);
						}
					}
					if (text(entry.alt) === '') problems.push(`${asset.id}: alt text is missing`);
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
			detail: '13 source files present with rights and alt text',
			problems: [],
		};
	},
};

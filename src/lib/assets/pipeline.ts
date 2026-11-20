/**
 * Source-asset pipeline (m5.5): one rule for every real file that is not generated
 * by code — photographs, scans, recorded audio, textures.
 *
 * The problem this solves is *identity*, not storage. An artefact is derived from
 * the event secret and the player's roll, so its bytes change when either changes;
 * a source asset is a fixed file, and a hidden trap is that a derivative built from
 * an old copy of that file looks perfectly valid. So a derivative key carries the
 * hash of the source bytes it was built from: replace the scan, and every cached
 * derivative misses instead of serving the previous picture.
 *
 * The second rule is rights. A photograph of a real place carries a licence with an
 * expiry date. Publishing is *gated* on the manifest: a missing holder, a missing
 * reference, or an expired licence throws before an object is ever written. That is
 * cheaper than discovering the problem after the event has been archived.
 */

export const ASSET_KINDS = ['photo', 'audio', 'scan', 'texture'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** How a source becomes what a player sees. */
export const DERIVATIONS = ['none', 'per-player', 'downscale', 'loop'] as const;
export type Derivation = (typeof DERIVATIONS)[number];

export interface AssetRights {
	/** Who owns it, or "generated in-repo" for anything this repo makes itself. */
	holder: string;
	/** Licence name or written permission reference. */
	licence: string;
	/** Where the permission is recorded (contract, email, URL, archive id). */
	reference: string;
	/** ISO date the permission stops being valid; omitting it means perpetual. */
	expiresAt?: string;
}

export interface AssetEntry {
	/** Stable id, used in keys and in slot READMEs. Lowercase, dashes. */
	id: string;
	kind: AssetKind;
	slot: number;
	/** Repo-relative path to the source file. */
	source: string;
	derivation: Derivation;
	rights: AssetRights;
	/** What the asset shows, for the alt text contract. */
	alt: string;
}

export interface AssetManifest {
	version: 1;
	assets: AssetEntry[];
}

export class AssetError extends Error {
	constructor(
		readonly code:
			| 'invalid_manifest'
			| 'duplicate_id'
			| 'missing_rights'
			| 'rights_expired'
			| 'missing_alt'
			| 'bad_slot'
			| 'bad_id'
			| 'source_hash_missing',
		message: string,
	) {
		super(message);
		this.name = 'AssetError';
	}
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,48}$/;
const TOTAL_SLOTS = 30;

/** Parse and validate a manifest. Throws `AssetError` naming the offending asset. */
export function parseManifest(raw: unknown): AssetManifest {
	if (typeof raw !== 'object' || raw === null) throw new AssetError('invalid_manifest', 'manifest is not an object');
	const maybe = raw as { version?: unknown; assets?: unknown };
	if (maybe.version !== 1) throw new AssetError('invalid_manifest', 'manifest version must be 1');
	if (!Array.isArray(maybe.assets)) throw new AssetError('invalid_manifest', 'manifest.assets must be an array');

	const seen = new Set<string>();
	const assets = maybe.assets.map((item, index) => {
		if (typeof item !== 'object' || item === null) {
			throw new AssetError('invalid_manifest', `asset #${index} is not an object`);
		}
		const e = item as Record<string, unknown>;
		const id = String(e.id ?? '');
		if (!ID_PATTERN.test(id)) throw new AssetError('bad_id', `asset #${index}: id ${JSON.stringify(id)} is not kebab-case`);
		if (seen.has(id)) throw new AssetError('duplicate_id', `asset id ${id} appears twice`);
		seen.add(id);

		const kind = String(e.kind ?? '') as AssetKind;
		if (!ASSET_KINDS.includes(kind)) throw new AssetError('invalid_manifest', `${id}: unknown kind ${kind}`);
		const derivation = String(e.derivation ?? '') as Derivation;
		if (!DERIVATIONS.includes(derivation)) {
			throw new AssetError('invalid_manifest', `${id}: unknown derivation ${derivation}`);
		}

		const slot = Number(e.slot);
		if (!Number.isInteger(slot) || slot < 1 || slot > TOTAL_SLOTS) {
			throw new AssetError('bad_slot', `${id}: slot ${String(e.slot)} is outside 1–${TOTAL_SLOTS}`);
		}

		const alt = String(e.alt ?? '').trim();
		if (alt.length === 0) throw new AssetError('missing_alt', `${id}: every asset needs alt text`);

		const rightsRaw = (e.rights ?? {}) as Record<string, unknown>;
		const rights: AssetRights = {
			holder: String(rightsRaw.holder ?? '').trim(),
			licence: String(rightsRaw.licence ?? '').trim(),
			reference: String(rightsRaw.reference ?? '').trim(),
			...(rightsRaw.expiresAt ? { expiresAt: String(rightsRaw.expiresAt) } : {}),
		};

		const source = String(e.source ?? '').trim();
		if (source.length === 0) throw new AssetError('invalid_manifest', `${id}: source path is required`);

		return { id, kind, slot, source, derivation, rights, alt };
	});

	return { version: 1, assets };
}

/**
 * Rights check. Returns every problem rather than the first, because a rights
 * review is done once per event and finding out about the second problem after
 * fixing the first is a wasted trip.
 */
export function rightsProblems(entry: AssetEntry, now: Date): string[] {
	const problems: string[] = [];
	if (!entry.rights.holder) problems.push(`${entry.id}: no rights holder`);
	if (!entry.rights.licence) problems.push(`${entry.id}: no licence`);
	if (!entry.rights.reference) problems.push(`${entry.id}: no rights reference`);
	if (entry.rights.expiresAt) {
		const expiry = new Date(entry.rights.expiresAt);
		if (Number.isNaN(expiry.getTime())) {
			problems.push(`${entry.id}: expiresAt is not a date (${entry.rights.expiresAt})`);
		} else if (expiry.getTime() <= now.getTime()) {
			problems.push(`${entry.id}: licence expired on ${entry.rights.expiresAt} — cannot publish`);
		}
	}
	return problems;
}

/** Publish gate: throws unless every asset in the manifest is publishable now. */
export function assertPublishable(manifest: AssetManifest, now: Date): void {
	const problems = manifest.assets.flatMap((entry) => rightsProblems(entry, now));
	if (problems.length > 0) {
		throw new AssetError(
			problems.some((p) => p.includes('expired')) ? 'rights_expired' : 'missing_rights',
			`asset rights are not in order:\n  ${problems.join('\n  ')}`,
		);
	}
}

/** Files that must exist before a bake can run (repo-relative). */
export function requiredSources(manifest: AssetManifest): string[] {
	return [...new Set(manifest.assets.map((a) => a.source))].sort();
}

/**
 * R2 key for one derivative.
 *
 * `sourceSha` is the SHA-256 of the *source file*, so replacing the picture
 * invalidates every derivative built from the old one. A `per-player` derivative
 * also carries the roll, because its bytes differ per player; anything else is
 * shared and keyed by the derivation parameters alone.
 */
export function derivativeKey(input: {
	entry: Pick<AssetEntry, 'id' | 'derivation'>;
	sourceSha: string;
	rollNumber?: number;
}): string {
	const { entry, sourceSha } = input;
	if (entry.derivation === 'per-player') {
		if (!Number.isInteger(input.rollNumber) || (input.rollNumber ?? 0) <= 0) {
			throw new AssetError('invalid_manifest', `${entry.id}: a per-player asset needs a roll number`);
		}
		return `assets/${entry.id}/${sourceSha}/${input.rollNumber}`;
	}
	return `assets/${entry.id}/${sourceSha}/${entry.derivation}`;
}

/**
 * The upload plan: what would be written, and from which source. Deterministic
 * order so `pnpm assets:plan` can be diffed between runs.
 */
export function uploadPlan(manifest: AssetManifest, sourceShas: Record<string, string>): string[] {
	return manifest.assets
		.map((entry) => {
			const sha = sourceShas[entry.source];
			if (!sha) throw new AssetError('source_hash_missing', `${entry.id}: no hash for ${entry.source}`);
			return {
				key: derivativeKey({ entry, sourceSha: sha }),
				entry,
			};
		})
		.sort((a, b) => a.key.localeCompare(b.key))
		.map(({ key, entry }) => `${key}  <-  ${entry.source} (${entry.kind}, Q${String(entry.slot).padStart(2, '0')})`);
}

/**
 * R2 cache for generated evidence (m3.4).
 *
 * An artefact is a pure function of (event, secret version, roster, participant,
 * slot, name): the same inputs give the same bytes, which `tests/unit/artefact-
 * determinism.test.ts` asserts across two separate V8 isolates. That makes the
 * object immutable, so it can be stored once and served for the life of the event
 * instead of rebuilt per isolate.
 *
 * Two decisions worth naming:
 *
 * - **Only large artefacts are cached.** A Q26 personnel file is ~1 KB and costs
 *   about a millisecond to build; an R2 round trip would be slower than the work it
 *   saves. The threshold is `MIN_CACHED_BYTES`, and text evidence stays uncached.
 * - **The key carries everything the bytes depend on**, roster digest included. A
 *   roster edit changes attribution answers, so it must not hit an object built
 *   before the edit — the same reasoning as `instance-cache.ts`, and the same
 *   `.digest` helper, so the two caches cannot disagree about when to invalidate.
 */
import type { ChallengeArtifact } from './types';

/** Below this, building is cheaper than one R2 round trip. */
export const MIN_CACHED_BYTES = 4096;

/** Where an artefact lives: everything its bytes are a function of. */
export interface ArtefactIdentity {
	eventId: number;
	secretVersion: string;
	roster: number[];
	rollNumber: number;
	slot: number;
	name: string;
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** Stable 64-bit digest of the canonical roster (sorted, so order is not identity). */
export function rosterDigest(roster: number[]): string {
	let hash = FNV_OFFSET;
	for (const roll of [...roster].sort((a, b) => a - b)) {
		hash ^= BigInt(roll);
		hash = (hash * FNV_PRIME) & MASK64;
	}
	return `${roster.length}-${hash.toString(16)}`;
}

/**
 * Object key. The name is percent-encoded because it is attacker-influenced (it
 * comes straight from the URL) and must not be able to escape the prefix.
 */
export function artefactKey(id: ArtefactIdentity): string {
	const name = encodeURIComponent(id.name);
	return `a/${id.eventId}/${id.secretVersion}/${id.slot}/${rosterDigest(id.roster)}/${id.rollNumber}/${name}`;
}

/** SHA-256 of the bytes, hex — the content hash recorded with the object. */
export async function contentHash(body: string | Uint8Array<ArrayBuffer>): Promise<string> {
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The bucket is optional: without it, every request builds its artefact. */
function bucket(env: Env): R2Bucket | undefined {
	const bound = (env as unknown as { ARTIFACTS?: R2Bucket }).ARTIFACTS;
	return bound && typeof bound.get === 'function' ? bound : undefined;
}

interface StoredMeta {
	contentType: string;
	filename?: string;
	headers?: Record<string, string>;
	sha256: string;
}

/** Read a cached artefact, or null. A broken/missing object is a miss, not an error. */
export async function readArtefact(env: Env, key: string): Promise<ChallengeArtifact | null> {
	const r2 = bucket(env);
	if (!r2) return null;
	try {
		const object = await r2.get(key);
		if (!object) return null;
		const meta = parseMeta(object.customMetadata);
		if (!meta) return null;
		const body = new Uint8Array(await object.arrayBuffer());
		return { body, contentType: meta.contentType, ...(meta.filename ? { filename: meta.filename } : {}), ...(meta.headers ? { headers: meta.headers } : {}) };
	} catch {
		// A cache that fails must never fail the request.
		return null;
	}
}

/**
 * Store an artefact if it is worth storing. Never throws: a failed write costs
 * nothing but the next request's rebuild.
 */
export async function writeArtefact(
	env: Env,
	key: string,
	file: ChallengeArtifact,
	hash: string,
): Promise<boolean> {
	const r2 = bucket(env);
	if (!r2) return false;
	const bytes = typeof file.body === 'string' ? new TextEncoder().encode(file.body) : file.body;
	if (bytes.byteLength < MIN_CACHED_BYTES) return false;
	const meta: StoredMeta = {
		contentType: file.contentType,
		sha256: hash,
		...(file.filename ? { filename: file.filename } : {}),
		...(file.headers ? { headers: file.headers } : {}),
	};
	try {
		await r2.put(key, bytes, {
			httpMetadata: { contentType: file.contentType },
			customMetadata: {
				contentType: meta.contentType,
				sha256: meta.sha256,
				...(meta.filename ? { filename: meta.filename } : {}),
				...(meta.headers ? { headers: JSON.stringify(meta.headers) } : {}),
			},
		});
		return true;
	} catch {
		return false;
	}
}

function parseMeta(raw: Record<string, string> | undefined): StoredMeta | null {
	if (!raw?.contentType || !raw.sha256) return null;
	let headers: Record<string, string> | undefined;
	if (raw.headers) {
		try {
			headers = JSON.parse(raw.headers) as Record<string, string>;
		} catch {
			headers = undefined;
		}
	}
	return {
		contentType: raw.contentType,
		sha256: raw.sha256,
		...(raw.filename ? { filename: raw.filename } : {}),
		...(headers ? { headers } : {}),
	};
}

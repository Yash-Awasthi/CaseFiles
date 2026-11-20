/**
 * The R2 artefact cache (m3.4).
 *
 * The route uses this cache *before* it generates anything, so every failure mode
 * here is a player-facing one: a key that ignores the roster serves one player's
 * attribution answer to another, a small object stored in R2 costs more than it
 * saves, and an exception from a broken bucket turns an evidence request into a 500
 * instead of a rebuild. These tests pin all four.
 */
import { describe, expect, it } from 'vitest';
import {
	MIN_CACHED_BYTES,
	artefactKey,
	contentHash,
	readArtefact,
	rosterDigest,
	writeArtefact,
} from '../../src/lib/challenges/artifact-cache';

/** Minimal R2 stand-in: the route only uses get/put. */
function fakeBucket() {
	const objects = new Map<string, { body: Uint8Array; metadata: Record<string, string> }>();
	return {
		objects,
		async put(key: string, body: Uint8Array, opts?: R2PutOptions) {
			objects.set(key, { body, metadata: (opts?.customMetadata as Record<string, string>) ?? {} });
			return null as never;
		},
		async get(key: string) {
			const hit = objects.get(key);
			if (!hit) return null;
			return {
				arrayBuffer: async () => hit.body.buffer as ArrayBuffer,
				customMetadata: hit.metadata,
			} as never;
		},
	} as unknown as R2Bucket & { objects: Map<string, { body: Uint8Array; metadata: Record<string, string> }> };
}

const env = (bucket: R2Bucket | undefined) => ({ ARTIFACTS: bucket }) as unknown as Env;
const body = (n: number) => new Uint8Array(n).fill(7) as Uint8Array<ArrayBuffer>;

const identity = {
	eventId: 1,
	secretVersion: 'v1',
	roster: [100, 101, 102],
	rollNumber: 101,
	slot: 23,
	name: 'mira-recording-2015-05.wav',
};

describe('artefact identity', () => {
	it('carries every input the bytes depend on', () => {
		const base = artefactKey(identity);
		expect(artefactKey({ ...identity, eventId: 2 })).not.toBe(base);
		expect(artefactKey({ ...identity, secretVersion: 'v2' })).not.toBe(base);
		expect(artefactKey({ ...identity, rollNumber: 102 })).not.toBe(base);
		expect(artefactKey({ ...identity, slot: 24 })).not.toBe(base);
		expect(artefactKey({ ...identity, name: 'other.wav' })).not.toBe(base);
	});

	it('changes when the roster changes, because attribution answers do', () => {
		const withRoster = artefactKey({ ...identity, roster: [100, 101, 102, 103] });
		expect(withRoster).not.toBe(artefactKey(identity));
		// Order is not identity: the roster is always served ascending.
		expect(rosterDigest([102, 100, 101])).toBe(rosterDigest([100, 101, 102]));
		expect(rosterDigest([100, 101])).not.toBe(rosterDigest([101, 100, 102]));
	});

	it('percent-encodes the name so a URL cannot escape the prefix', () => {
		const key = artefactKey({ ...identity, name: '../../admin/secret' });
		expect(key.startsWith('a/1/v1/23/')).toBe(true);
		expect(key.split('/').length).toBe(7);
		expect(key).not.toContain('../');
		expect(key).toContain('%2F');
	});

	it('hashes content deterministically, string and bytes alike', async () => {
		const asString = await contentHash('NAMES REMAIN');
		expect(asString).toBe(await contentHash(new TextEncoder().encode('NAMES REMAIN')));
		expect(asString).toMatch(/^[0-9a-f]{64}$/);
		expect(await contentHash('NAMES REMAIN')).toBe(asString);
		expect(await contentHash('names remain')).not.toBe(asString);
	});
});

describe('read and write', () => {
	it('round-trips a large artefact with its metadata', async () => {
		const bucket = fakeBucket();
		const key = artefactKey(identity);
		const file = {
			body: body(MIN_CACHED_BYTES + 1),
			contentType: 'audio/wav',
			filename: 'recording.wav',
			headers: { 'content-disposition': 'inline' },
		};
		const hash = await contentHash(file.body);

		expect(await writeArtefact(env(bucket), key, file, hash)).toBe(true);
		const read = await readArtefact(env(bucket), key);
		if (!read) throw new Error('cached artefact missing');
		const bytes = typeof read.body === 'string' ? new TextEncoder().encode(read.body) : read.body;
		expect(bytes).toEqual(file.body);
		expect(read.contentType).toBe('audio/wav');
		expect(read.filename).toBe('recording.wav');
		expect(read.headers).toEqual({ 'content-disposition': 'inline' });
	});

	it('does not store what is cheaper to build than to fetch', async () => {
		const bucket = fakeBucket();
		const key = artefactKey(identity);
		const small = { body: body(MIN_CACHED_BYTES - 1), contentType: 'text/plain' };
		expect(await writeArtefact(env(bucket), key, small, await contentHash(small.body))).toBe(false);
		expect(bucket.objects.size).toBe(0);
	});

	it('degrades to generating when no bucket is bound', async () => {
		const file = { body: body(MIN_CACHED_BYTES + 1), contentType: 'audio/wav' };
		expect(await writeArtefact(env(undefined), artefactKey(identity), file, await contentHash(file.body))).toBe(false);
		expect(await readArtefact(env(undefined), artefactKey(identity))).toBeNull();
	});

	it('treats a failed read or write as a cache miss, not an error', async () => {
		const broken = {
			async put() {
				throw new Error('R2 down');
			},
			async get() {
				throw new Error('R2 down');
			},
		} as unknown as R2Bucket;
		const file = { body: body(MIN_CACHED_BYTES + 1), contentType: 'audio/wav' };

		expect(await writeArtefact(env(broken), artefactKey(identity), file, 'x')).toBe(false);
		expect(await readArtefact(env(broken), artefactKey(identity))).toBeNull();
	});

	it('ignores an object without the metadata the route needs', async () => {
		const bucket = fakeBucket();
		const key = artefactKey(identity);
		bucket.objects.set(key, { body: body(5000), metadata: {} });
		expect(await readArtefact(env(bucket), key)).toBeNull();
	});
});

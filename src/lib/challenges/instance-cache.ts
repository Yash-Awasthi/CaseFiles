/**
 * Per-request cache for generated challenges and event rosters (m3.3/m3.4).
 *
 * Generation is *pure and deterministic*: the same (event, secret version, roll,
 * slot, roster) always produces the same instance, byte for byte — that is what
 * `tests/unit/challenge-coverage.test.ts` and the artefact determinism test rely
 * on. So holding the result in the isolate cannot serve stale content; only a
 * roster change or a secret version bump can change the answer, and both are in
 * the key.
 *
 * Why it matters: Q26 asks a player to open 400 evidence files, and every file
 * re-derived the instance from the seed. `pnpm profile:q26` measured 400 files at
 * **12.58 s / 31.45 ms per file / 4 D1 statements per file** before this cache;
 * the derivation (HMAC + ~10 async RNG reads per challenge) was most of the time
 * and `getEventRoster` was one of the four statements.
 *
 * Bounded on purpose: an isolate is long-lived, and an unbounded map keyed by
 * participant is a memory leak that only shows up at 195 players × 30 slots.
 */
import type { AuthContext } from '../auth/types';
import type { DB } from '../db/client';
import { generateChallengeForParticipant } from './engine';
import { getEventRoster } from './roster';
import type { GeneratedChallenge } from './types';

/** 2,000 entries ≈ 195 players × 10 slots of live working set. */
const MAX_ENTRIES = 2_000;

/** Insertion-ordered Map as an LRU: re-inserting on hit moves it to the end. */
const instances = new Map<string, GeneratedChallenge>();
const rosters = new Map<number, { rolls: number[]; at: number }>();

/** Rosters only change when an event is created or a player is added. */
const ROSTER_TTL_MS = 5 * 60_000;

function digest(rolls: number[]): string {
	// FNV-1a over the canonical roster (ascending), so a roster edit invalidates
	// every cached instance for that event instead of silently changing answers.
	let hash = 0xcbf29ce484222325n;
	for (const roll of rolls) {
		hash ^= BigInt(roll);
		hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
	}
	return `${rolls.length}:${hash.toString(16)}`;
}

function remember(key: string, value: GeneratedChallenge): void {
	if (instances.size >= MAX_ENTRIES) {
		const oldest = instances.keys().next();
		if (!oldest.done) instances.delete(oldest.value);
	}
	instances.set(key, value);
}

/** Roster for an event, cached for a few minutes. Same ordering invariant. */
export async function cachedRoster(db: DB, eventId: number): Promise<number[]> {
	const hit = rosters.get(eventId);
	if (hit && Date.now() - hit.at < ROSTER_TTL_MS) return hit.rolls;
	const rolls = await getEventRoster(db, eventId);
	rosters.set(eventId, { rolls, at: Date.now() });
	return rolls;
}

/**
 * The challenge instance for one participant and slot, from cache when the key is
 * unchanged. `cached` is exposed so a profile can prove the cache is doing work.
 */
export async function cachedChallenge(
	context: { env: Env; event: AuthContext['event']; rollNumber: number; roster: number[] },
	slot: number,
): Promise<{ instance: GeneratedChallenge; cached: boolean }> {
	const key = `${context.event.id}:${context.rollNumber}:${slot}:${context.event.secretVersion}:${digest(context.roster)}`;
	const hit = instances.get(key);
	if (hit) {
		// Refresh recency, not the value.
		instances.delete(key);
		instances.set(key, hit);
		return { instance: hit, cached: true };
	}
	const { instance } = await generateChallengeForParticipant(context, slot);
	remember(key, instance);
	return { instance, cached: false };
}

/** Test seam: drop everything. Not used in production paths. */
export function resetChallengeCaches(): void {
	instances.clear();
	rosters.clear();
}

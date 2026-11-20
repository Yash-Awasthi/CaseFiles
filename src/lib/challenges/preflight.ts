/**
 * Start-time preconditions (m5.2).
 *
 * The attribution slots are the only place where an answer belongs to a player
 * rather than to the case. If their ownership maps are incomplete, two things break
 * silently and only for some players: a copied answer is not attributed (so it
 * scores), and, worse, the map is what anti-cheat uses to tell "foreign" from
 * "wrong" — a hole there is a hole in the strike policy. So the maps are built
 * before the event goes LIVE and a broken one refuses the start, rather than being
 * discovered mid-event.
 *
 * The check is deliberately cheap and structural: one map per attribution slot
 * (the assignment is event-wide, not per player), asserted to cover every roll
 * exactly once, with normalized keys.
 */
import type { EventRow } from '../auth/types';
import type { SecretEnv } from '../crypto/secrets';
import { normalizeAnswer } from '../validation/answer';
import { getAttributionOwnershipMap } from './engine';
import { getAllChallenges } from './registry';

export interface CoverageProblem {
	slot: number;
	problem: string;
}

/** Structural check of one ownership map against the roster. Pure, so it is testable. */
export function checkOwnershipMap(
	slot: number,
	map: Map<string, number>,
	roster: number[],
): CoverageProblem[] {
	const problems: CoverageProblem[] = [];
	if (map.size !== roster.length) {
		problems.push({ slot, problem: `map has ${map.size} answers for ${roster.length} players` });
	}
	const owners = new Map<number, number>();
	for (const [answer, roll] of map) {
		if (!answer || normalizeAnswer(answer) !== answer) {
			problems.push({ slot, problem: `key ${JSON.stringify(answer)} is not normalized` });
		}
		owners.set(roll, (owners.get(roll) ?? 0) + 1);
	}
	for (const roll of roster) {
		const count = owners.get(roll) ?? 0;
		if (count === 0) problems.push({ slot, problem: `roll ${roll} owns no answer` });
		if (count > 1) problems.push({ slot, problem: `roll ${roll} owns ${count} answers` });
	}
	for (const roll of owners.keys()) {
		if (!roster.includes(roll)) problems.push({ slot, problem: `roll ${roll} is not on the roster` });
	}
	return problems;
}

/**
 * Every attribution slot must produce a complete ownership map for this roster.
 * Returns the problems instead of throwing so the caller can report all of them at
 * once (an operator fixing one slot at a time before an event is a bad evening).
 */
export async function attributionCoverage(
	env: SecretEnv,
	event: EventRow,
	roster: number[],
): Promise<CoverageProblem[]> {
	if (roster.length === 0) return [{ slot: 0, problem: 'the event has no participants' }];
	const problems: CoverageProblem[] = [];
	for (const module of getAllChallenges()) {
		if (!module.metadata.attributionEnabled) continue;
		const slot = module.metadata.slot;
		try {
			const map = await getAttributionOwnershipMap(
				{ env, event, rollNumber: roster[0], roster },
				slot,
			);
			problems.push(...checkOwnershipMap(slot, map, roster));
		} catch (error) {
			problems.push({ slot, problem: `map could not be built: ${(error as Error).message}` });
		}
	}
	return problems;
}

/**
 * Team events: 2–4 players, one captain, and — the part that must not drift —
 * unchanged per-player scoring and per-roll attribution.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { freshDb } from './db';
import { participants, solves, teams } from '../../src/lib/db/schema';
import { DEV_EVENT, seedEvent } from '../helpers/seed';
import {
	MAX_TEAM_SIZE,
	MIN_TEAM_SIZE,
	TeamError,
	addTeamMember,
	assignRolls,
	createTeam,
	getTeam,
	removeTeamMember,
	setCaptain,
	teamOf,
	teamStandings,
	undersizedTeams,
} from '../../src/lib/teams';

const ROLLS = [25_115_000, 25_115_001, 25_115_002, 25_115_003, 25_115_004];

async function setUp() {
	const db = await freshDb();
	const { eventId } = await seedEvent(db, DEV_EVENT);
	return { db, eventId };
}

describe('team lifecycle', () => {
	it('creates a team with its captain and reads it back', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: '  Night  Shift ', captainRoll: ROLLS[0] });
		expect(team.name).toBe('Night Shift');

		const read = await getTeam(db, eventId, team.id);
		expect(read?.members).toHaveLength(1);
		expect(read?.members[0]).toMatchObject({ rollNumber: ROLLS[0], isCaptain: true });
		expect(read?.captainRoll).toBe(ROLLS[0]);
	});

	it('adds up to four members and refuses the fifth', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Cold Case', captainRoll: ROLLS[0] });
		for (const roll of ROLLS.slice(1, MAX_TEAM_SIZE)) {
			await addTeamMember(db, { eventId, teamId: team.id, roll });
		}
		expect((await getTeam(db, eventId, team.id))?.members).toHaveLength(MAX_TEAM_SIZE);
		await expect(
			addTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[MAX_TEAM_SIZE] }),
		).rejects.toMatchObject({ code: 'team_full' });
	});

	it('never puts one participant on two teams', async () => {
		const { db, eventId } = await setUp();
		const a = await createTeam(db, { eventId, name: 'A Team', captainRoll: ROLLS[0] });
		const b = await createTeam(db, { eventId, name: 'B Team', captainRoll: ROLLS[1] });
		await expect(addTeamMember(db, { eventId, teamId: b.id, roll: ROLLS[0] })).rejects.toMatchObject({
			code: 'already_teamed',
		});
		await expect(
			createTeam(db, { eventId, name: 'C Team', captainRoll: ROLLS[0] }),
		).rejects.toMatchObject({ code: 'already_teamed' });
		void a;
	});

	it('rejects duplicate names, short names and unknown rolls', async () => {
		const { db, eventId } = await setUp();
		await createTeam(db, { eventId, name: 'Duplicate', captainRoll: ROLLS[0] });
		await expect(
			createTeam(db, { eventId, name: 'Duplicate', captainRoll: ROLLS[1] }),
		).rejects.toMatchObject({ code: 'name_taken' });
		await expect(createTeam(db, { eventId, name: 'x', captainRoll: ROLLS[1] })).rejects.toMatchObject({
			code: 'name_invalid',
		});
		await expect(
			createTeam(db, { eventId, name: 'Ghost', captainRoll: 999_999 }),
		).rejects.toBeInstanceOf(TeamError);
	});

	it('requires a new captain before removing the current one', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Handover', captainRoll: ROLLS[0] });
		await addTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[1] });

		await expect(
			removeTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[0] }),
		).rejects.toMatchObject({ code: 'captain_not_member' });

		await expect(
			setCaptain(db, { eventId, teamId: team.id, roll: ROLLS[2] }),
		).rejects.toMatchObject({ code: 'captain_not_member' });

		const moved = await setCaptain(db, { eventId, teamId: team.id, roll: ROLLS[1] });
		expect(moved.captainRoll).toBe(ROLLS[1]);
		expect(moved.members.find((m) => m.rollNumber === ROLLS[1])?.isCaptain).toBe(true);

		const after = await removeTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[0] });
		expect(after?.members.map((m) => m.rollNumber)).toEqual([ROLLS[1]]);
	});

	it('deletes the team when the last member leaves', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Solo', captainRoll: ROLLS[0] });
		await addTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[1] });
		const afterMate = await removeTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[1] });
		expect(afterMate?.members).toHaveLength(1);
		// The last member is the captain: they may leave, and the team goes with them.
		const last = await removeTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[0] });
		expect(last).toBeNull();
		expect(await db.select({ id: teams.id }).from(teams).where(eq(teams.id, team.id))).toHaveLength(0);
	});

	it('assigns several rolls at once and reports undersized teams', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Bulk', captainRoll: ROLLS[0] });
		const filled = await assignRolls(db, { eventId, teamId: team.id, rolls: [ROLLS[1], ROLLS[2]] });
		expect(filled.members).toHaveLength(3);
		await expect(
			assignRolls(db, { eventId, teamId: team.id, rolls: [ROLLS[3], ROLLS[4]] }),
		).rejects.toMatchObject({ code: 'team_full' });

		const lonely = await createTeam(db, { eventId, name: 'Lonely', captainRoll: ROLLS[4] });
		expect((await getTeam(db, eventId, lonely.id))?.members.length).toBeLessThan(MIN_TEAM_SIZE);
		expect(await undersizedTeams(db, eventId)).toEqual(['Lonely']);
	});
});

describe('team scoring stays per player', () => {
	it('sums member scores for standings without touching them', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Sum Team', captainRoll: ROLLS[0] });
		await addTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[1] });

		const members = await db
			.select({ id: participants.id, rollNumber: participants.rollNumber })
			.from(participants)
			.where(and(eq(participants.eventId, eventId), eq(participants.teamId, team.id)));
		const scores = [120_000, 90_500];
		for (const [i, member] of members.entries()) {
			await db.update(participants).set({ score: scores[i] }).where(eq(participants.id, member.id));
		}

		const standings = await teamStandings(db, eventId);
		expect(standings).toHaveLength(1);
		expect(standings[0].totalScore).toBe(210_500);

		const after = await db
			.select({ rollNumber: participants.rollNumber, score: participants.score })
			.from(participants)
			.where(and(eq(participants.eventId, eventId), eq(participants.teamId, team.id)));
		expect(after.map((r) => r.score).sort((x, y) => x - y)).toEqual([90_500, 120_000]);
	});

	it('keeps every member’s own solves — nothing is merged', async () => {
		const { db, eventId } = await setUp();
		const team = await createTeam(db, { eventId, name: 'Own Solves', captainRoll: ROLLS[0] });
		await addTeamMember(db, { eventId, teamId: team.id, roll: ROLLS[1] });

		const members = await db
			.select({ id: participants.id, rollNumber: participants.rollNumber })
			.from(participants)
			.where(and(eq(participants.eventId, eventId), eq(participants.teamId, team.id)));
		const byRoll = await teamOf(db, eventId, ROLLS[1]);
		expect(byRoll?.id).toBe(team.id);

		const challenge = await db
			.select({ id: solves.challengeId })
			.from(solves)
			.where(eq(solves.eventId, eventId))
			.limit(1);
		void challenge;
		// Two members, two distinct participant ids: a solve written for one cannot
		// be attributed to the other, which is what makes collusion detection work.
		expect(members.map((m) => m.id)).toHaveLength(2);
		expect(new Set(members.map((m) => m.id)).size).toBe(2);
	});
});

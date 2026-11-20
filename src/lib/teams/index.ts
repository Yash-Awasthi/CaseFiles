/**
 * Team events (optional): 2–4 players share an entry with one explicit captain.
 *
 * Two rules make this safe rather than a second scoring system:
 *   1. **Scoring is unchanged.** Each member keeps their own score row and their
 *      own progression; the team total is a read of those rows, never a write.
 *   2. **Attribution stays per roll.** A team does not merge identities — every
 *      member answers their own personalised slots, so a shared answer is still
 *      detectable against the person who typed it.
 *
 * The captain is a role, not a session: it decides who the organiser contacts and
 * who is named in the report, and it must be a member.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import { participants, teams } from '../db/schema';

export const MIN_TEAM_SIZE = 2;
export const MAX_TEAM_SIZE = 4;
export const MAX_TEAM_NAME = 40;

export class TeamError extends Error {
	constructor(
		readonly code:
			| 'name_invalid'
			| 'name_taken'
			| 'not_found'
			| 'captain_not_member'
			| 'team_full'
			| 'already_teamed'
			| 'too_small',
		message: string,
	) {
		super(message);
		this.name = 'TeamError';
	}
}

export interface TeamRow {
	id: number;
	eventId: number;
	name: string;
	captainRoll: number;
}

export interface TeamWithMembers extends TeamRow {
	members: Array<{ participantId: number; rollNumber: number; score: number; isCaptain: boolean }>;
	/** Sum of member scores in milli-points; the team standings order. */
	totalScore: number;
}

function normalizeName(raw: string): string {
	const name = raw.trim().replace(/\s+/g, ' ');
	if (name.length < 2 || name.length > MAX_TEAM_NAME) {
		throw new TeamError('name_invalid', `team name must be 2–${MAX_TEAM_NAME} characters`);
	}
	return name;
}

async function participantByRoll(db: DB, eventId: number, roll: number) {
	const row = await db
		.select()
		.from(participants)
		.where(and(eq(participants.eventId, eventId), eq(participants.rollNumber, roll)))
		.get();
	if (!row) throw new TeamError('not_found', `no participant with roll ${roll} in this event`);
	return row;
}

async function requireTeam(db: DB, eventId: number, teamId: number): Promise<TeamRow> {
	const team = await db
		.select()
		.from(teams)
		.where(and(eq(teams.eventId, eventId), eq(teams.id, teamId)))
		.get();
	if (!team) throw new TeamError('not_found', `no team ${teamId} in this event`);
	return team;
}

/** Create a team with its captain. The captain must be a real participant. */
export async function createTeam(
	db: DB,
	input: { eventId: number; name: string; captainRoll: number },
): Promise<TeamRow> {
	const name = normalizeName(input.name);
	const captain = await participantByRoll(db, input.eventId, input.captainRoll);

	const existing = await db
		.select({ id: teams.id })
		.from(teams)
		.where(and(eq(teams.eventId, input.eventId), eq(teams.name, name)))
		.get();
	if (existing) throw new TeamError('name_taken', `team name ${JSON.stringify(name)} is taken`);
	if (captain.teamId !== null) {
		throw new TeamError('already_teamed', `roll ${input.captainRoll} is already on a team`);
	}

	const [team] = await db
		.insert(teams)
		.values({ eventId: input.eventId, name, captainRoll: input.captainRoll })
		.returning();
	await db
		.update(participants)
		.set({ teamId: team.id })
		.where(and(eq(participants.eventId, input.eventId), eq(participants.id, captain.id)));
	return team;
}

/** Add a member. A participant belongs to one team; a team holds at most four. */
export async function addTeamMember(
	db: DB,
	input: { eventId: number; teamId: number; roll: number },
): Promise<TeamWithMembers> {
	await requireTeam(db, input.eventId, input.teamId);
	const member = await participantByRoll(db, input.eventId, input.roll);
	if (member.teamId !== null && member.teamId !== input.teamId) {
		throw new TeamError('already_teamed', `roll ${input.roll} is already on a team`);
	}

	const size = await db
		.select({ n: sql<number>`COUNT(*)` })
		.from(participants)
		.where(and(eq(participants.eventId, input.eventId), eq(participants.teamId, input.teamId)))
		.get();
	if ((size?.n ?? 0) >= MAX_TEAM_SIZE) {
		throw new TeamError('team_full', `a team holds at most ${MAX_TEAM_SIZE} players`);
	}

	await db
		.update(participants)
		.set({ teamId: input.teamId })
		.where(and(eq(participants.eventId, input.eventId), eq(participants.id, member.id)));
	return (await getTeam(db, input.eventId, input.teamId)) as TeamWithMembers;
}

/**
 * Remove a member. A captain with teammates must hand over first; the last member
 * of a team can always leave, which disbands it.
 */
export async function removeTeamMember(
	db: DB,
	input: { eventId: number; teamId: number; roll: number },
): Promise<TeamWithMembers | null> {
	const team = await requireTeam(db, input.eventId, input.teamId);
	const size = await db
		.select({ n: sql<number>`COUNT(*)` })
		.from(participants)
		.where(and(eq(participants.eventId, input.eventId), eq(participants.teamId, input.teamId)))
		.get();
	if (team.captainRoll === input.roll && (size?.n ?? 0) > 1) {
		throw new TeamError('captain_not_member', 'name a new captain before removing the current one');
	}
	const member = await participantByRoll(db, input.eventId, input.roll);
	await db
		.update(participants)
		.set({ teamId: null })
		.where(and(eq(participants.eventId, input.eventId), eq(participants.id, member.id)));

	const remaining = await getTeam(db, input.eventId, input.teamId);
	if (!remaining || remaining.members.length === 0) {
		await db.delete(teams).where(and(eq(teams.eventId, input.eventId), eq(teams.id, input.teamId)));
		return null;
	}
	return remaining;
}

/** Change the captain. The new captain must already be on the team. */
export async function setCaptain(
	db: DB,
	input: { eventId: number; teamId: number; roll: number },
): Promise<TeamWithMembers> {
	const team = await getTeam(db, input.eventId, input.teamId);
	if (!team) throw new TeamError('not_found', `no team ${input.teamId} in this event`);
	if (!team.members.some((m) => m.rollNumber === input.roll)) {
		throw new TeamError('captain_not_member', `roll ${input.roll} is not on this team`);
	}
	await db
		.update(teams)
		.set({ captainRoll: input.roll })
		.where(and(eq(teams.eventId, input.eventId), eq(teams.id, input.teamId)));
	return (await getTeam(db, input.eventId, input.teamId)) as TeamWithMembers;
}

/** One team with its members and their scores (read-only). */
export async function getTeam(db: DB, eventId: number, teamId: number): Promise<TeamWithMembers | null> {
	const team = await db
		.select()
		.from(teams)
		.where(and(eq(teams.eventId, eventId), eq(teams.id, teamId)))
		.get();
	if (!team) return null;
	const members = await db
		.select({ participantId: participants.id, rollNumber: participants.rollNumber, score: participants.score })
		.from(participants)
		.where(and(eq(participants.eventId, eventId), eq(participants.teamId, teamId)))
		.orderBy(participants.rollNumber);
	return {
		...team,
		members: members.map((m) => ({ ...m, isCaptain: m.rollNumber === team.captainRoll })),
		totalScore: members.reduce((sum, m) => sum + m.score, 0),
	};
}

/** Every team in the event, ranked by summed member score (descending). */
export async function teamStandings(db: DB, eventId: number): Promise<TeamWithMembers[]> {
	const rows = await db.select({ id: teams.id }).from(teams).where(eq(teams.eventId, eventId));
	const all = await Promise.all(rows.map((r) => getTeam(db, eventId, r.id)));
	return all
		.filter((t): t is TeamWithMembers => t !== null)
		.sort((a, b) => b.totalScore - a.totalScore || a.name.localeCompare(b.name));
}

/** The team a participant belongs to, or null. */
export async function teamOf(db: DB, eventId: number, roll: number): Promise<TeamWithMembers | null> {
	const member = await db
		.select({ teamId: participants.teamId })
		.from(participants)
		.where(and(eq(participants.eventId, eventId), eq(participants.rollNumber, roll)))
		.get();
	if (!member?.teamId) return null;
	return getTeam(db, eventId, member.teamId);
}

/** Teams that would be too small to count (surfaced in the report, not enforced). */
export async function undersizedTeams(db: DB, eventId: number): Promise<string[]> {
	const standings = await teamStandings(db, eventId);
	return standings.filter((t) => t.members.length < MIN_TEAM_SIZE).map((t) => t.name);
}

/** Assign several rolls to a team at once (organiser convenience, one statement). */
export async function assignRolls(
	db: DB,
	input: { eventId: number; teamId: number; rolls: number[] },
): Promise<TeamWithMembers> {
	await requireTeam(db, input.eventId, input.teamId);
	const rows = await db
		.select({ id: participants.id, rollNumber: participants.rollNumber, teamId: participants.teamId })
		.from(participants)
		.where(and(eq(participants.eventId, input.eventId), inArray(participants.rollNumber, input.rolls)));
	if (rows.length !== input.rolls.length) throw new TeamError('not_found', 'one of the rolls does not exist');

	const occupied = rows.filter((r) => r.teamId !== null && r.teamId !== input.teamId);
	if (occupied.length) {
		throw new TeamError('already_teamed', `roll ${occupied[0].rollNumber} is already on a team`);
	}

	const current = await db
		.select({ n: sql<number>`COUNT(*)` })
		.from(participants)
		.where(and(eq(participants.eventId, input.eventId), eq(participants.teamId, input.teamId)))
		.get();
	if ((current?.n ?? 0) + rows.length > MAX_TEAM_SIZE) {
		throw new TeamError('team_full', `a team holds at most ${MAX_TEAM_SIZE} players`);
	}

	await db
		.update(participants)
		.set({ teamId: input.teamId })
		.where(
			and(
				eq(participants.eventId, input.eventId),
				inArray(participants.id, rows.map((r) => r.id)),
			),
		);
	return (await getTeam(db, input.eventId, input.teamId)) as TeamWithMembers;
}

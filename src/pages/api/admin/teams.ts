/**
 * Team admin (optional, 2–4 players): create, add, remove, re-captain.
 *
 *   POST ?event=<slug>  { action, ... }
 *
 * Admin-only and audited like every other operator mutation. Scoring is deliberately
 * absent from this route: teams describe a group, they never change a score.
 */
import type { APIRoute } from 'astro';
import { guardAdmin, adminJson } from '../../../lib/admin/guard';
import { ADMIN_ACTIONS } from '../../../lib/admin';
import { adminActions } from '../../../lib/db/schema';
import {
	TeamError,
	addTeamMember,
	createTeam,
	removeTeamMember,
	setCaptain,
	teamStandings,
} from '../../../lib/teams';

export const prerender = false;

function rollOf(value: unknown): number | null {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : null;
}

function teamIdOf(value: unknown): number | null {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : null;
}

const STATUS: Record<TeamError['code'], number> = {
	name_invalid: 400,
	name_taken: 409,
	not_found: 404,
	captain_not_member: 400,
	team_full: 409,
	already_teamed: 409,
	too_small: 400,
};

export const POST: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: true });
	if (g instanceof Response) return g;

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return adminJson({ error: 'invalid_json' }, 400);
	}

	const action = String(body.action ?? '');
	const teamId = teamIdOf(body.teamId);
	const roll = rollOf(body.roll);

	try {
		let result: unknown;
		let audit: string;

		if (action === 'create') {
			const name = String(body.name ?? '');
			const captain = rollOf(body.captainRoll);
			if (captain === null) return adminJson({ error: 'invalid_input' }, 400);
			result = await createTeam(g.db, { eventId: g.event.id, name, captainRoll: captain });
			audit = ADMIN_ACTIONS.teamCreated;
		} else if (action === 'add') {
			if (teamId === null || roll === null) return adminJson({ error: 'invalid_input' }, 400);
			result = await addTeamMember(g.db, { eventId: g.event.id, teamId, roll });
			audit = ADMIN_ACTIONS.teamMemberAdded;
		} else if (action === 'remove') {
			if (teamId === null || roll === null) return adminJson({ error: 'invalid_input' }, 400);
			result = await removeTeamMember(g.db, { eventId: g.event.id, teamId, roll });
			audit = ADMIN_ACTIONS.teamMemberRemoved;
		} else if (action === 'captain') {
			if (teamId === null || roll === null) return adminJson({ error: 'invalid_input' }, 400);
			result = await setCaptain(g.db, { eventId: g.event.id, teamId, roll });
			audit = ADMIN_ACTIONS.teamCaptainChanged;
		} else if (action === 'standings') {
			return adminJson({ teams: await teamStandings(g.db, g.event.id) }, 200);
		} else {
			return adminJson({ error: 'unknown_action' }, 400);
		}

		await g.db.insert(adminActions).values({
			eventId: g.event.id,
			actionType: audit,
			actor: 'admin',
			payload: JSON.stringify({ action, teamId, roll }),
		});
		return adminJson({ ok: true, team: result }, 200);
	} catch (error) {
		if (error instanceof TeamError) return adminJson({ error: error.code }, STATUS[error.code]);
		throw error;
	}
};

export const GET: APIRoute = async ({ request, cookies, url }) => {
	const g = await guardAdmin(request, cookies, url.searchParams.get('event') ?? undefined, { mutation: false });
	if (g instanceof Response) return g;
	return adminJson({ teams: await teamStandings(g.db, g.event.id) }, 200);
};

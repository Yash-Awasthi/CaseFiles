/** admin_actions.action_type values for Phase 11 operations. */
export const ADMIN_ACTIONS = {
	sessionReset: 'admin_session_reset',
	challengeBypass: 'admin_challenge_bypass',
	announcement: 'admin_announcement',
	// An undone announcement stays in the audit trail: the fact that something was
	// broadcast and then withdrawn is part of the event record.
	announcementUndone: 'admin_announcement_undone',
	standingAdjust: 'admin_standing_adjust',
	participantErased: 'admin_participant_erased',
	login: 'admin_login',
	// Team events (optional): the roster of a team is part of the event record.
	teamCreated: 'admin_team_created',
	teamMemberAdded: 'admin_team_member_added',
	teamMemberRemoved: 'admin_team_member_removed',
	teamCaptainChanged: 'admin_team_captain_changed',
} as const;

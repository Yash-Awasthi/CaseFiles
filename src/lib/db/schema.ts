/**
 * case-files CTF — Drizzle schema (source of truth for all 12 tables).
 *
 * Multi-event by design: every event-scoped row keys on `event_id`. Surrogate
 * integer `id` columns are the primary keys and FK targets everywhere; the roll
 * number is a participant's login identity WITHIN an event, never a global key.
 *
 * Conventions:
 * - Timestamps: integer Unix epoch SECONDS (`{ mode: 'timestamp' }`), default
 *   `unixepoch()`. Consistent across every table.
 * - Scores & factors: integers only, never floats (see Score precision note in
 *   ctf-build-plan.md). `score`/`final_score` are milli-points (1 pt = 1000).
 *   `time_factor`/`hint_factor` are per-mille integers (e.g. 0.5 → 500).
 * - Deletion: events cascade to all children; participants cascade to their
 *   sessions/submissions/solves/hint_usage. Requires `PRAGMA foreign_keys=ON`.
 */
import { sql } from 'drizzle-orm';
import {
	integer,
	sqliteTable,
	text,
	uniqueIndex,
	index,
} from 'drizzle-orm/sqlite-core';

const createdAt = () =>
	integer('created_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`);

/** Event lifecycle states (§23 of the build spec). */
export const EVENT_STATES = [
	'DRAFT',
	'READY',
	'LIVE',
	'FROZEN',
	'REVIEW',
	'RESULTS_PUBLISHED',
	'ARCHIVED',
] as const;

export const PARTICIPANT_STATUSES = [
	'registered',
	'active',
	'disqualified',
] as const;

export const CHALLENGE_TIERS = ['easy', 'medium', 'hard', 'capstone'] as const;

// ── events ──────────────────────────────────────────────────────────────────
export const events = sqliteTable('events', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	name: text('name').notNull(),
	slug: text('slug').notNull(),
	state: text('state', { enum: EVENT_STATES }).notNull().default('DRAFT'),
	// null until the admin starts the event (server-authoritative clock).
	startedAt: integer('started_at', { mode: 'timestamp' }),
	durationSeconds: integer('duration_seconds').notNull().default(0),
	// Version REFERENCE for the personalization secret. The real EVENT_SECRET is
	// never stored in the DB — it comes from the runtime env. Frozen once LIVE.
	secretVersion: text('secret_version').notNull().default('v1'),
	createdAt: createdAt(),
	// Retention (m6.3): participant data is purged 90 days after the event ends
	// unless the organiser opts in to keep it. The flag lives on the event, so
	// "we kept it on purpose" is a fact in the database, not a memory.
	keepData: integer('keep_data', { mode: 'boolean' }).notNull().default(false),
	endedAt: integer('ended_at', { mode: 'timestamp' }),
	// Set when the retention purge removed this event's participant rows. Makes the
	// job idempotent and leaves a record that the deletion happened.
	purgedAt: integer('purged_at', { mode: 'timestamp' }),
}, (t) => [uniqueIndex('events_slug_unique').on(t.slug)]);

// ── teams ───────────────────────────────────────────────────────────────────
/**
 * Teams (optional, 2–4 players sharing one entry, one explicit captain).
 *
 * The captain is stored as a *roll number*, not a participant id: a roll is the
 * stable identity across a roster rebuild, and keeping it here avoids a circular
 * foreign key between `teams` and `participants`.
 */
export const teams = sqliteTable(
	'teams',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		captainRoll: integer('captain_roll').notNull(),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex('teams_event_name_unq').on(t.eventId, t.name)],
);

// ── participants ────────────────────────────────────────────────────────────
export const participants = sqliteTable(
	'participants',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		rollNumber: integer('roll_number').notNull(),
		// SHA-256 of the participant's access code. Null only for the dev roster,
		// whose password is the roll number.
		accessCodeHash: text('access_code_hash'),
		currentChallenge: integer('current_challenge').notNull().default(1),
		// milli-points; participant total = sum of solves.final_score.
		score: integer('score').notNull().default(0),
		status: text('status', { enum: PARTICIPANT_STATUSES })
			.notNull()
			.default('registered'),
		createdAt: createdAt(),
		lastActiveAt: integer('last_active_at', { mode: 'timestamp' }),
		// Optional team membership (team events, m5.5); null for a solo player.
		teamId: integer('team_id').references(() => teams.id, { onDelete: 'set null' }),
	},
	(t) => [
		// Enforces "one participant per roll number per event" AND serves as the
		// login lookup index (event_id + roll_number).
		uniqueIndex('participants_event_roll_unq').on(t.eventId, t.rollNumber),
	],
);

// ── sessions ────────────────────────────────────────────────────────────────
export const sessions = sqliteTable(
	'sessions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		tokenHash: text('token_hash').notNull(),
		createdAt: createdAt(),
		expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
		revokedAt: integer('revoked_at', { mode: 'timestamp' }),
	},
	(t) => [
		uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
		index('sessions_participant_idx').on(t.participantId),
		index('sessions_event_idx').on(t.eventId),
		// One active (non-revoked) session per participant, enforced at the DB
		// level. A concurrent second login cannot leave two live sessions.
		uniqueIndex('sessions_one_active_per_participant')
			.on(t.participantId)
			.where(sql`revoked_at IS NULL`),
	],
);

// ── challenges ──────────────────────────────────────────────────────────────
export const challenges = sqliteTable(
	'challenges',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		slot: integer('slot').notNull(), // 1..30
		tier: text('tier', { enum: CHALLENGE_TIERS }).notNull(),
		basePoints: integer('base_points').notNull(),
		attributionEnabled: integer('attribution_enabled', { mode: 'boolean' })
			.notNull()
			.default(false),
		prerequisites: text('prerequisites'), // JSON array of slot numbers, nullable
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex('challenges_event_slot_unq').on(t.eventId, t.slot)],
);

// ── submissions (every attempt, correct or not) ─────────────────────────────
export const submissions = sqliteTable(
	'submissions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		submittedAnswer: text('submitted_answer').notNull(),
		isCorrect: integer('is_correct', { mode: 'boolean' })
			.notNull()
			.default(false),
		createdAt: createdAt(),
	},
	(t) => [
		index('submissions_event_participant_challenge_idx').on(
			t.eventId,
			t.participantId,
			t.challengeId,
		),
	],
);

// ── solves (scored, one per participant/challenge) ──────────────────────────
export const solves = sqliteTable(
	'solves',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		solvedAt: integer('solved_at', { mode: 'timestamp' })
			.notNull()
			.default(sql`(unixepoch())`),
		timeFactor: integer('time_factor').notNull(), // per-mille (500..1000)
		hintFactor: integer('hint_factor').notNull(), // per-mille (500 or 1000)
		finalScore: integer('final_score').notNull(), // milli-points
	},
	(t) => [
		uniqueIndex('solves_event_participant_challenge_unq').on(
			t.eventId,
			t.participantId,
			t.challengeId,
		),
		index('solves_event_participant_idx').on(t.eventId, t.participantId),
		index('solves_event_challenge_idx').on(t.eventId, t.challengeId),
	],
);

// ── hint_usage ──────────────────────────────────────────────────────────────
export const hintUsage = sqliteTable(
	'hint_usage',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		hintNumber: integer('hint_number').notNull(), // 1 or 2
		usedAt: integer('used_at', { mode: 'timestamp' })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => [
		uniqueIndex('hint_usage_event_participant_challenge_hint_unq').on(
			t.eventId,
			t.participantId,
			t.challengeId,
			t.hintNumber,
		),
	],
);

// ── anti_cheat_events ───────────────────────────────────────────────────────
export const antiCheatEvents = sqliteTable(
	'anti_cheat_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		submitterParticipantId: integer('submitter_participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		// The participant whose personalized answer was submitted by someone else.
		matchedParticipantId: integer('matched_participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		submittedAnswer: text('submitted_answer').notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		index('anti_cheat_event_submitter_idx').on(
			t.eventId,
			t.submitterParticipantId,
		),
		// One strike per (event, submitter, challenge): repeatedly submitting the
		// same (or any) foreign answer for the same challenge is idempotent and
		// counts as a single strike (Phase 8 strike-idempotency policy).
		uniqueIndex('anti_cheat_event_strike_unq').on(
			t.eventId,
			t.submitterParticipantId,
			t.challengeId,
		),
	],
);

/**
 * Reviewer flags (m5.2). Separate from `anti_cheat_events` on purpose: that table
 * IS the strike count, and a timing anomaly must never add a strike or disqualify
 * anyone. One row per (event, participant, challenge, kind), so a retried
 * submission cannot inflate the count.
 */
export const submissionFlags = sqliteTable(
	'submission_flags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['fast_solve', 'collusion'] }).notNull(),
		/** Human-readable evidence, e.g. "solved 1.2 s after unlock". */
		detail: text('detail'),
		createdAt: createdAt(),
	},
	(t) => [
		uniqueIndex('submission_flags_unq').on(t.eventId, t.participantId, t.challengeId, t.kind),
		index('submission_flags_kind_idx').on(t.eventId, t.kind),
	],
);

// ── first_bloods (one per challenge per event) ──────────────────────────────
export const firstBloods = sqliteTable(
	'first_bloods',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		challengeId: integer('challenge_id')
			.notNull()
			.references(() => challenges.id, { onDelete: 'cascade' }),
		participantId: integer('participant_id')
			.notNull()
			.references(() => participants.id, { onDelete: 'cascade' }),
		claimedAt: integer('claimed_at', { mode: 'timestamp' })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => [
		uniqueIndex('first_bloods_event_challenge_unq').on(
			t.eventId,
			t.challengeId,
		),
	],
);

// ── admin_actions (audit; created now, not deferred to Phase 11) ────────────
export const adminActions = sqliteTable(
	'admin_actions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		// Nullable → global (non-event-scoped) admin actions.
		eventId: integer('event_id').references(() => events.id, {
			onDelete: 'cascade',
		}),
		actionType: text('action_type').notNull(),
		payload: text('payload'), // JSON, nullable
		actor: text('actor').notNull(),
		createdAt: createdAt(),
	},
	(t) => [index('admin_actions_event_time_idx').on(t.eventId, t.createdAt)],
);

// ── announcements (first-class persistent state) ────────────────────────────
export const announcements = sqliteTable(
	'announcements',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		message: text('message').notNull(),
		createdAt: createdAt(),
	},
	(t) => [index('announcements_event_time_idx').on(t.eventId, t.createdAt)],
);

// ── challenge_bypasses (first-class persistent state) ───────────────────────
export const challengeBypasses = sqliteTable('challenge_bypasses', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	eventId: integer('event_id')
		.notNull()
		.references(() => events.id, { onDelete: 'cascade' }),
	challengeId: integer('challenge_id')
		.notNull()
		.references(() => challenges.id, { onDelete: 'cascade' }),
	reason: text('reason'),
	actor: text('actor').notNull(),
	createdAt: createdAt(),
});

// ── login_rate_limit (persistent, Workers-instance-agnostic) ────────────────
// Fixed-window counter per scope. `subject` is the roll number (string) for the
// 'roll' scope, or an HMAC(ip, RATE_LIMIT_SECRET) hex digest for the 'ip' scope
// — raw IPs are never persisted (privacy §14).
// 'roll'/'ip' throttle login; 'submit'/'hint' throttle the authenticated routes
// by participant id so answers cannot be brute-forced without bound.
export const RATE_LIMIT_SCOPES = ['roll', 'ip', 'submit', 'hint'] as const;

export const loginRateLimit = sqliteTable(
	'login_rate_limit',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		eventId: integer('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		scope: text('scope', { enum: RATE_LIMIT_SCOPES }).notNull(),
		subject: text('subject').notNull(),
		windowStart: integer('window_start', { mode: 'timestamp' })
			.notNull()
			.default(sql`(unixepoch())`),
		failureCount: integer('failure_count').notNull().default(0),
		/**
		 * Attempts refused by the Workers rate-limit binding, i.e. never checked against
		 * a credential. Kept apart from `failure_count` because an operator needs to
		 * tell "someone guessed wrong" from "someone hammered the door". Audit only:
		 * nothing reads this to make a decision (m3.6.2).
		 */
		blockedCount: integer('blocked_count').notNull().default(0),
	},
	(t) => [
		uniqueIndex('login_rate_limit_scope_unq').on(
			t.eventId,
			t.scope,
			t.subject,
		),
	],
);

// ── admin_sessions (opaque admin sessions; Phase 12.5) ──────────────────────
// The raw token lives only in the admin's HttpOnly cookie; D1 stores only its
// SHA-256 hash. No admin identity/RBAC — a single shared ADMIN_SECRET credential
// mints these sessions. Distinct from participant `sessions` so a participant
// session can never authenticate as admin and vice-versa.
export const adminSessions = sqliteTable('admin_sessions', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	tokenHash: text('token_hash').notNull(),
	createdAt: createdAt(),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	revokedAt: integer('revoked_at', { mode: 'timestamp' }),
}, (t) => [uniqueIndex('admin_sessions_token_hash_unique').on(t.tokenHash)]);

// ── admin_login_rate_limit (global, non-event-scoped) ───────────────────────
// Fixed-window failed-attempt counter for admin login, keyed by HMAC(ip,
// RATE_LIMIT_SECRET) — raw IPs never persisted. Separate from login_rate_limit
// because admin login is NOT event-scoped (that table requires event_id).
export const adminLoginRateLimit = sqliteTable('admin_login_rate_limit', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	ipHash: text('ip_hash').notNull(),
	windowStart: integer('window_start', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`),
	failureCount: integer('failure_count').notNull().default(0),
}, (t) => [uniqueIndex('admin_login_rate_limit_ip_hash_unique').on(t.ipHash)]);

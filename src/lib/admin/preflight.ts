/**
 * Pre-flight check (m4.3): one page that answers "is this event safe to start?"
 *
 * Every check here is something that has broken, or could break, minutes after the
 * start button: a missing migration, a secret that was never set on the deployed
 * worker, challenge rows out of sync with the registry, an attribution map with a
 * hole, an artefact builder that throws for this roster, an event in the wrong
 * state. It reports; only the attribution coverage is also enforced by the start
 * route (`startEventChecked`), because that one is expensive to discover live.
 *
 * No secret is ever returned — only whether it is present and long enough.
 */
import { eq, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import { challenges, participants, submissionFlags } from '../db/schema';
import type { EventRow } from '../auth/types';
import type { SecretEnv } from '../crypto/secrets';
import { attributionCoverage, type CoverageProblem } from '../challenges/preflight';
import { getChallengeBySlot, getAllChallenges } from '../challenges/registry';
import { generateChallengeForParticipant } from '../challenges/engine';
import { getEventRoster } from '../challenges/roster';

export type CheckLevel = 'ok' | 'warn' | 'fail';

export interface PreflightCheck {
	id: string;
	level: CheckLevel;
	detail: string;
}

export interface PreflightReport {
	ready: boolean;
	checks: PreflightCheck[];
	coverageProblems: CoverageProblem[];
}

/** 32 hex chars is the weakest secret this app has ever generated; anything shorter is a placeholder. */
const MIN_SECRET_LENGTH = 32;

export async function preflight(
	db: DB,
	env: SecretEnv,
	event: EventRow,
	now: Date = new Date(),
): Promise<PreflightReport> {
	const checks: PreflightCheck[] = [];
	const add = (id: string, level: CheckLevel, detail: string) => checks.push({ id, level, detail });

	// 1. Migrations applied. `submission_flags` is the newest table, so if it is
	//    missing this database is behind — which is exactly the state that breaks
	//    evidence and scoring silently later.
	try {
		await db.select({ id: submissionFlags.id }).from(submissionFlags).limit(1);
		add('migrations:latest', 'ok', 'the latest migration is applied');
	} catch {
		add('migrations:latest', 'fail', 'submission_flags is missing — run the pending migrations before starting');
	}

	// 2. Secrets present (never their values).
	for (const name of ['EVENT_SECRET', 'RATE_LIMIT_SECRET', 'ADMIN_SECRET'] as const) {
		const value = (env as Record<string, string | undefined>)[name];
		if (!value) add(`secret:${name}`, 'fail', `${name} is not set`);
		else if (value.length < MIN_SECRET_LENGTH) add(`secret:${name}`, 'fail', `${name} is shorter than ${MIN_SECRET_LENGTH} characters`);
		else add(`secret:${name}`, 'ok', `${name} is set`);
	}

	// 3. Event state.
	const startable = event.state === 'READY';
	add(
		'event:state',
		startable ? 'ok' : event.state === 'LIVE' ? 'warn' : 'fail',
		startable ? 'event is READY' : `event is ${event.state}${event.state === 'LIVE' ? ' (already running)' : ', not READY'}`,
	);

	// 4. Challenge rows match the registry: 30 rows, same base points.
	const rows = await db
		.select({ slot: challenges.slot, basePoints: challenges.basePoints })
		.from(challenges)
		.where(eq(challenges.eventId, event.id));
	const bySlot = new Map(rows.map((r) => [r.slot, r.basePoints]));
	const mismatch: string[] = [];
	for (const module of getAllChallenges()) {
		const slot = module.metadata.slot;
		const actual = bySlot.get(slot);
		if (actual === undefined) mismatch.push(`Q${slot} missing`);
		else if (actual !== module.metadata.basePoints) mismatch.push(`Q${slot} base ${actual} ≠ ${module.metadata.basePoints}`);
	}
	for (const slot of bySlot.keys()) if (!getChallengeBySlot(slot)) mismatch.push(`Q${slot} is not in the registry`);
	add(
		'challenges:rows',
		mismatch.length === 0 ? 'ok' : 'fail',
		mismatch.length === 0 ? `${rows.length} challenge rows match the registry` : mismatch.join('; '),
	);

	// 5. Participants.
	const participantRow = await db
		.select({ count: sql<number>`COUNT(*)` })
		.from(participants)
		.where(eq(participants.eventId, event.id))
		.get();
	const participantCount = Number(participantRow?.count ?? 0);
	add(
		'participants:count',
		participantCount > 0 ? 'ok' : 'fail',
		`${participantCount} participants`,
	);

	// 6. Attribution maps complete for this roster.
	const roster = await getEventRoster(db, event.id);
	const coverageProblems = await attributionCoverage(env, event, roster);
	add(
		'attribution:coverage',
		coverageProblems.length === 0 ? 'ok' : 'fail',
		coverageProblems.length === 0
			? 'every attribution slot covers the roster'
			: coverageProblems.map((p) => `Q${p.slot}: ${p.problem}`).join('; '),
	);

	// 7. Artefacts can be built for a real participant (the cheapest way to catch a
	//    builder that only fails on someone else's seed).
	const sample = roster[0];
	let artefactDetail = 'no participant to build for';
	let artefactLevel: CheckLevel = 'fail';
	if (sample !== undefined) {
		try {
			let built = 0;
			for (const module of getAllChallenges()) {
				if (!module.artifact || !module.artifactNames) continue;
				const { instance } = await generateChallengeForParticipant(
					{ env, event, rollNumber: sample, roster },
					module.metadata.slot,
				);
				const names =
					typeof module.artifactNames === 'function'
						? module.artifactNames(instance)
						: module.artifactNames;
				const name = names[0];
				if (!name) continue;
				const file = await module.artifact(instance, name);
				if (!file) throw new Error(`Q${module.metadata.slot} returned null for its own listed artefact`);
				const bytes = typeof file.body === 'string' ? new TextEncoder().encode(file.body).byteLength : file.body.byteLength;
				if (bytes === 0) throw new Error(`Q${module.metadata.slot} built an empty artefact`);
				built += 1;
			}
			artefactLevel = built > 0 ? 'ok' : 'warn';
			artefactDetail = `${built} slots built a readable artefact for roll ${sample}`;
		} catch (error) {
			artefactDetail = `artefact build failed: ${(error as Error).message}`;
		}
	}
	add('artefacts:build', artefactLevel, artefactDetail);

	// 8. Clock sanity: an event whose duration is already spent would expire on start.
	if (event.startedAt && event.startedAt.getTime() + event.durationSeconds * 1000 <= now.getTime()) {
		add('event:clock', 'warn', 'startedAt + duration is already in the past; extend before players arrive');
	} else {
		add('event:clock', 'ok', 'event clock is consistent');
	}

	return {
		ready: checks.every((check) => check.level !== 'fail'),
		checks,
		coverageProblems,
	};
}

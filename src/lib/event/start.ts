/**
 * `start` with the pre-flight gate (m5.2).
 *
 * `startEvent` in `state.ts` stays a pure transition: it knows nothing about the
 * challenge registry or the event secret, which is what makes it easy to test.
 * This wrapper is the operator path — the one the admin button and the rehearsal
 * script both go through — and it refuses to stamp `startedAt` on an event whose
 * attribution slots cannot attribute.
 */
import { eq } from 'drizzle-orm';
import type { EventRow } from '../auth/types';
import type { SecretEnv } from '../crypto/secrets';
import type { DB } from '../db/client';
import { events } from '../db/schema';
import { getEventRoster } from '../challenges/roster';
import { attributionCoverage } from '../challenges/preflight';
import { startEvent } from './state';
import type { EventTiming } from './types';

export async function startEventChecked(
	db: DB,
	env: SecretEnv,
	eventId: number,
	actor?: string,
	now?: Date,
): Promise<EventTiming> {
	const event = (await db.select().from(events).where(eq(events.id, eventId)).get()) as EventRow | undefined;
	if (!event) throw new Error('event_not_found');

	const roster = await getEventRoster(db, eventId);
	const problems = await attributionCoverage(env, event, roster);
	if (problems.length > 0) {
		const detail = problems.map((p) => (p.slot ? `Q${p.slot}: ${p.problem}` : p.problem)).join('; ');
		throw new Error(`attribution_preflight_failed: ${detail}`);
	}
	return startEvent(db, eventId, actor, now);
}

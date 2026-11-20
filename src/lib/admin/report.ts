/**
 * Post-event report (m4.3).
 *
 * The wrap-up an organiser actually needs, computed from the database rather than
 * from memory: how many solved each slot and how long it took, which slot was
 * hardest by solve rate (not by median, which a no-show distorts), which hint was
 * most used, who was disqualified and why, and the standings. Every field is also
 * a CSV column, because the distribution gets pasted into a spreadsheet.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DB } from '../db/client';
import { antiCheatEvents, challenges, hintUsage, participants, solves } from '../db/schema';
import { liveSlotStats, type SlotLiveStats } from './live-stats';

export interface Disqualification {
	rollNumber: number;
	strikes: number;
}

export interface EventReport {
	event: { slug: string; state: string };
	participants: number;
	disqualified: Disqualification[];
	slots: SlotLiveStats[];
	/** Lowest solve rate among slots that were actually reached; ties go to the later slot. */
	hardest: { slot: number; solved: number; rate: number } | null;
	mostUsedHint: { slot: number; hints: number } | null;
	/** Sorted by score desc then roll asc, in milli-points. */
	standings: { rank: number; rollNumber: number; score: number; solves: number; status: string }[];
}

export async function eventReport(
	db: DB,
	event: { id: number; slug: string; state: string; startedAt: Date | null },
	now: Date = new Date(),
): Promise<EventReport> {
	const totalRow = await db
		.select({ count: sql<number>`COUNT(*)` })
		.from(participants)
		.where(eq(participants.eventId, event.id))
		.get();
	const total = Number(totalRow?.count ?? 0);

	const slots = event.startedAt ? await liveSlotStats(db, event.id, event.startedAt, { now }) : [];

	const disqualifiedRows = await db
		.select({
			rollNumber: participants.rollNumber,
			strikes: sql<number>`COUNT(${antiCheatEvents.id})`,
		})
		.from(participants)
		.leftJoin(
			antiCheatEvents,
			and(
				eq(antiCheatEvents.submitterParticipantId, participants.id),
				eq(antiCheatEvents.eventId, participants.eventId),
			),
		)
		.where(and(eq(participants.eventId, event.id), eq(participants.status, 'disqualified')))
		.groupBy(participants.id)
		.orderBy(asc(participants.rollNumber));
	const disqualified = disqualifiedRows.map((r) => ({ rollNumber: r.rollNumber, strikes: Number(r.strikes) }));

	const hintRows = await db
		.select({ slot: challenges.slot, hints: sql<number>`COUNT(*)` })
		.from(hintUsage)
		.innerJoin(challenges, eq(hintUsage.challengeId, challenges.id))
		.where(eq(hintUsage.eventId, event.id))
		.groupBy(challenges.slot)
		.orderBy(sql`COUNT(*) DESC`, asc(challenges.slot));

	const hardest = slots.length
		? slots
				.filter((s) => s.solved > 0)
				.map((s) => ({ slot: s.slot, solved: s.solved, rate: total ? s.solved / total : 0 }))
				.sort((a, b) => a.rate - b.rate || b.slot - a.slot)[0] ?? null
		: null;

	const standingRows = await db
		.select({
			rollNumber: participants.rollNumber,
			score: participants.score,
			status: participants.status,
			solves: sql<number>`COUNT(${solves.id})`,
		})
		.from(participants)
		.leftJoin(
			solves,
			and(eq(solves.participantId, participants.id), eq(solves.eventId, participants.eventId)),
		)
		.where(eq(participants.eventId, event.id))
		.groupBy(participants.id)
		.orderBy(sql`${participants.score} DESC`, asc(participants.rollNumber));

	return {
		event: { slug: event.slug, state: event.state },
		participants: total,
		disqualified,
		slots,
		hardest,
		mostUsedHint: hintRows[0] ? { slot: hintRows[0].slot, hints: Number(hintRows[0].hints) } : null,
		standings: standingRows.map((r, i) => ({
			rank: i + 1,
			rollNumber: r.rollNumber,
			score: r.score,
			solves: Number(r.solves),
			status: r.status,
		})),
	};
}

function csvField(value: string | number | null): string {
	const text = value === null ? '' : String(value);
	return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One flat CSV: per-slot distribution, then the standings. */
export function reportCsv(report: EventReport): string {
	const lines = [
		`# ${report.event.slug} (${report.event.state}) — ${report.participants} participants`,
		'# per-slot distribution',
		'slot,title,solved,median_seconds,on_slot,stuck,hints,strikes',
		...report.slots.map((s) =>
			[s.slot, s.title, s.solved, s.medianSeconds, s.onSlot, s.stuck, s.hints, s.strikes].map(csvField).join(','),
		),
		'',
		'# disqualifications',
		'roll_number,strikes',
		...report.disqualified.map((d) => [d.rollNumber, d.strikes].map(csvField).join(',')),
		'',
		'# standings',
		'rank,roll_number,score_milli,solves,status',
		...report.standings.map((s) => [s.rank, s.rollNumber, s.score, s.solves, s.status].map(csvField).join(',')),
		'',
	];
	return lines.join('\n');
}

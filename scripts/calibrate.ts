/**
 * Difficulty calibration report (m5.1).
 *
 *   pnpm calibrate                        read solves from the local D1, print the ramp
 *   pnpm calibrate --slug case-files-dev-2026
 *   pnpm calibrate --simulate             a deterministic 20-player run (tool check)
 *   pnpm calibrate --simulate --json      the same, machine-readable
 *
 * Reads through wrangler like every other script, so it works against `--local`
 * by default and `--remote` with `--remote`. Exit code is 0 even when slots are out
 * of band: the bands are a design statement, and a red build on a design opinion
 * teaches people to ignore the build. `--strict` exits 1 for a pre-event gate.
 */
import { calibrate, formatReport, simulateRun, type SolveTiming } from '../src/lib/admin/calibration';
import { getAllChallenges } from '../src/lib/challenges/registry';
import { query, type Target } from './lib/d1';

const argv = process.argv.slice(2);
const value = (name: string, fallback: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const has = (name: string) => argv.includes(`--${name}`);

const SLUG = value('slug', 'case-files-dev-2026');
const TARGET: Target = has('remote') ? 'remote' : 'local';
const STRICT = has('strict');
const JSON_OUT = has('json');
const SIMULATE = has('simulate');

const modules = getAllChallenges();
const slots = modules.map((m) => m.metadata.slot).sort((a, b) => a - b);
const tierBySlot = new Map(modules.map((m) => [m.metadata.slot, m.metadata.tier]));
const tierOf = (slot: number) => tierBySlot.get(slot) ?? 'core';

function runLive(): { solves: SolveTiming[]; startedAt: Date | null } {
	const eventRows = query(`SELECT id, started_at FROM events WHERE slug = '${SLUG}'`, TARGET);
	const event = eventRows[0];
	if (!event) {
		console.error(`no event with slug ${SLUG} (${TARGET})`);
		process.exit(1);
	}
	const startedAt = event.started_at ? new Date(`1970-01-01T00:00:00Z`) : null;
	// D1 returns `started_at` in whatever mode the column uses (unix seconds here).
	const startedSeconds = typeof event.started_at === 'number' ? event.started_at : null;
	const start = startedAt && startedSeconds !== null ? new Date(startedSeconds * 1000) : null;

	const rows = query(
		[
			'SELECT s.participant_id AS participantId, c.slot AS slot, s.solved_at AS solvedAt',
			'FROM solves s JOIN challenges c ON c.id = s.challenge_id',
			`WHERE s.event_id = ${Number(event.id)} AND c.event_id = ${Number(event.id)}`,
			'ORDER BY s.participant_id, s.solved_at',
		].join(' '),
		TARGET,
	);

	const solves: SolveTiming[] = rows.map((r) => {
		const seconds = typeof r.solvedAt === 'number' ? r.solvedAt : Number(r.solvedAt);
		return {
			participantId: Number(r.participantId),
			slot: Number(r.slot),
			solvedAt: new Date(seconds * 1000),
			tier: tierOf(Number(r.slot)),
		};
	});
	return { solves, startedAt: start };
}

const data = SIMULATE
	? simulateRun({ slots, tierOf })
	: runLive();

if (!data.startedAt) {
	console.error(`${SLUG} has no started_at — calibration needs a clock origin`);
	process.exit(1);
}

const report = calibrate(data.solves, { startedAt: data.startedAt, slots, tierOf });

if (JSON_OUT) {
	console.log(JSON.stringify({ slug: SIMULATE ? null : SLUG, simulated: SIMULATE, ...report }, null, 2));
} else {
	for (const line of formatReport(report, SIMULATE ? 'simulated' : 'live')) console.log(line);
}

if (STRICT && (report.rampViolations.length > 0 || report.empty.length > 0)) {
	console.error('\nstrict: ramp violations or empty slots present');
	process.exit(1);
}

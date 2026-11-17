/**
 * Event rehearsal (m2.3): one whole event played through the real HTTP surface.
 *
 *   pnpm rehearse                     start `wrangler dev` on the build, run, clean up
 *   pnpm rehearse -- --base-url http://localhost:4321   use a server already running
 *   pnpm rehearse -- --keep           leave the event rows in D1 for inspection
 *
 * Why this exists: every other gate tests a slice. The unit tests call services
 * directly, the worker tests run inside workerd, and the e2e suite drives a
 * browser through the states it happens to need. Nothing exercised the sequence a
 * real event walks — READY → LIVE → 30 solves → a hint → a foreign answer →
 * elimination → FROZEN → REVIEW → RESULTS_PUBLISHED → export — in one pass
 * against the built artifact. That sequence is where a live event actually
 * breaks, and it is the only way to prove the wrap (M4.5) runs at all.
 *
 * It is deliberately NOT a Playwright test: no browser, so it is fast enough for
 * the nightly job, and it can assert on JSON bodies instead of the DOM.
 *
 * Answers are computed here with the challenge engine from the same
 * EVENT_SECRET the server uses. That is not cheating on the gate: the rehearsal
 * proves the transport, the progression, the scoring and the anti-cheat wiring,
 * not that a human can solve a puzzle (the per-slot unit tests do that).
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateChallengeForParticipant } from '../src/lib/challenges/engine';
import { TOTAL_SLOTS } from '../src/lib/challenges/registry';
import { query } from './lib/d1';
import {
	Client as JarClient,
	createDevServer,
	createReporter,
	deleteEvent,
	postWithBackoff as backoff,
	readAccessCodes as codesFromCsv,
	readDevVars as devVars,
	type Reply,
	seedEvent as seed,
} from './lib/harness';

// ── configuration ───────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const value = (name: string, fallback: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

/** 20 players, as the plan specifies: enough for attribution to have distinct answers. */
const ROLL_BASE = Number(value('roll-base', '77700001'));
const PLAYER_COUNT = 20;
const ROLLS = Array.from({ length: PLAYER_COUNT }, (_, i) => ROLL_BASE + i);
const SLUG = value('slug', `rehearsal-${Date.now().toString(36)}`);
const PORT = Number(value('port', '4322'));
const EXTERNAL_BASE = argv.includes('--base-url') ? value('base-url', '') : null;
const BASE = EXTERNAL_BASE ?? `http://localhost:${PORT}`;
const KEEP = flag('keep');
const VERBOSE = flag('verbose');

// ── logging ─────────────────────────────────────────────────────────────────

const reporter = createReporter();
const step = reporter.step;
const ok = reporter.ok;
const fail = reporter.fail;
const check = reporter.check;

// ── the harness, bound to this run ──────────────────────────────────────────

/** One jar per role; the label is what makes a cookie mix-up visible in `--verbose`. */
class Client extends JarClient {
	constructor(label: string) {
		super(BASE, label, VERBOSE);
	}
}

const postWithBackoff = (client: Client, path: string, body: unknown): Promise<Reply> =>
	backoff(client, path, body, (seconds) => step(`${path}: rate limited, waiting ${seconds}s`));

const readDevVars = () => devVars();
const readAccessCodes = () => codesFromCsv(SLUG);

const seedEvent = () =>
	seed({ slug: SLUG, name: `Rehearsal ${SLUG}`, hours: 3, firstRoll: ROLLS[0], lastRoll: ROLLS[ROLLS.length - 1], reporter });

const devServer = EXTERNAL_BASE ? null : createDevServer({ port: PORT, verbose: VERBOSE, reporter });
const startServer = () => devServer?.start() ?? Promise.resolve();
const stopServer = () => devServer?.stop() ?? Promise.resolve();

// ── the scenario ────────────────────────────────────────────────────────────

/** All 30 answers for one roll, computed with the same engine the server uses. */
async function computeAnswers(env: Record<string, string>, rollNumber: number) {
	const out = new Map<number, string>();
	for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
		const { instance } = await generateChallengeForParticipant(
			{ env: { EVENT_SECRET: env.EVENT_SECRET }, event: { slug: SLUG, secretVersion: 'v1' }, rollNumber, roster: ROLLS },
			slot,
		);
		const answer = (instance.privateData as { answer?: unknown }).answer;
		if (typeof answer !== 'string') throw new Error(`slot ${slot}: privateData.answer is not a string`);
		out.set(slot, answer);
	}
	return out;
}

/** The admin overview, typed to the fields this rehearsal asserts on. */
interface Overview {
	solveCounts: { slot: number; count: number }[];
	leaderboard: { rollNumber: number; status: string; strikeCount: number; score: number; solveCount: number }[];
}

async function overviewOf(admin: Client): Promise<Overview> {
	const reply = await admin.get(`/api/admin/overview?event=${SLUG}`);
	if (reply.status !== 200) throw new Error(`admin overview answered ${reply.status}`);
	return JSON.parse(reply.text) as Overview;
}

/** Sign in as a participant; returns the client or null on refusal. */
async function loginPlayer(slug: string, roll: number, code: string): Promise<Client | null> {
	const client = new Client(`player:${roll}`);
	const reply = await client.post('/api/auth/login', { eventSlug: slug, rollNumber: roll, password: code });
	if (reply.status !== 200) {
		fail(`player ${roll} could not log in (${reply.status})`);
		return null;
	}
	ok(`player ${roll} logged in`);
	return client;
}

async function main() {
	const env = readDevVars();

	if (!EXTERNAL_BASE) {
		// Seed BEFORE the dev server opens the database: wrangler holds the SQLite
		// file and a concurrent `d1 execute` loses the write (the same fault the e2e
		// helper was rewritten for, m1.6.5).
		seedEvent();
		await startServer();
	} else {
		step(`using the server at ${BASE}`);
		// No query here: `scripts/lib/d1.ts` shells out to `pnpm exec wrangler`, which
		// only works under a pnpm script, and the rehearsal is most useful when it can
		// also be pointed at a server someone else started. A missing event surfaces
		// on the first admin call with a clearer message than a SQL round trip.
		ok(`assuming event ${SLUG} is seeded in the local database`);
	}

	// The codes are read from the file the create step wrote, whichever mode ran.
	const accessCodes = readAccessCodes();

	console.log('\n1. admin session and READY waiting room');
	const admin = new Client('admin');
	check((await admin.post('/api/admin/login', { password: env.ADMIN_SECRET })).status === 200, 'admin logged in');
	const stateOf = (text: string) => (JSON.parse(text) as { event?: { state?: string } }).event?.state;
	const overview0 = await admin.get(`/api/admin/overview?event=${SLUG}`);
	check(overview0.status === 200, 'admin overview is reachable with the admin cookie');
	check(stateOf(overview0.text) === 'READY', 'event starts in READY');

	console.log('\n2. READY → LIVE, and the transition cannot run twice');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'start' })).status === 200, 'start accepted');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'start' })).status === 409, 'a second start is rejected');
	check(stateOf((await admin.get(`/api/admin/overview?event=${SLUG}`)).text) === 'LIVE', 'event is LIVE');

	console.log('\n3. player A signs in and plays slots 1-30');
	const playerA = await loginPlayer(SLUG, ROLLS[0], accessCodes.get(ROLLS[0]) ?? '');
	if (!playerA) throw new Error('player A could not sign in');
	const answersA = await computeAnswers(env, ROLLS[0]);
	const firstPage = await playerA.get(`/${SLUG}/challenge/1`);
	check(firstPage.status === 200 && firstPage.text.includes('data-challenge'), 'slot 1 renders the challenge shell');

	let solves = 0;
	for (let slot = 1; slot <= TOTAL_SLOTS; slot++) {
		// A hint must be taken on the CURRENT challenge, so slot 3 is the natural
		// place: it proves the reveal, its persistence and the 0.5 hint factor
		// without disturbing the rest of the run.
		if (slot === 3) {
			const hint = await postWithBackoff(playerA, '/api/hint', { slot, hintNumber: 1 });
			const text = (hint.json as { text?: string })?.text ?? '';
			check(hint.status === 200 && text.length > 0, 'hint 1 on slot 3 is revealed');
		}
		const reply = await postWithBackoff(playerA, '/api/submit', { slot, answer: answersA.get(slot) });
		const body = reply.json as { correct?: boolean; alreadySolved?: boolean; hintUsed?: boolean; completed?: boolean } | null;
		if (reply.status !== 200 || body?.correct !== true) {
			fail(`slot ${slot}: submission failed (${reply.status} ${reply.text.slice(0, 120)})`);
			break;
		}
		solves += 1;
		if (slot === 3) check(body.hintUsed === true, 'the solve after the hint records hint_used');
		if (slot === TOTAL_SLOTS) check(body.completed === true, 'slot 30 completes the casebook');
	}
	check(solves === TOTAL_SLOTS, `all ${TOTAL_SLOTS} slots scored (${solves})`);

	const session = await playerA.get('/api/session');
	// `/api/session` is deliberately minimal (roll, slug, name) — it is not a
	// progress endpoint. Progression and score are asserted where they belong: the
	// admin overview's per-slot solve counts and its leaderboard view.
	check(session.status === 200 && (session.json as { eventSlug?: string })?.eventSlug === SLUG, 'the session belongs to this event');
	const afterRun = await overviewOf(admin);
	check(afterRun.solveCounts.find((s) => s.slot === TOTAL_SLOTS)?.count === 1, 'the admin view counts one solve on slot 30');

	console.log('\n4. player B submits another player\u2019s answer twice and is eliminated');
	const playerB = await loginPlayer(SLUG, ROLLS[1], accessCodes.get(ROLLS[1]) ?? '');
	if (!playerB) throw new Error('player B could not sign in');
	const answersB = await computeAnswers(env, ROLLS[1]);

	for (let slot = 1; slot <= 7; slot++) {
		const reply = await postWithBackoff(playerB, '/api/submit', { slot, answer: answersB.get(slot) });
		if ((reply.json as { correct?: boolean })?.correct !== true) throw new Error(`player B could not solve slot ${slot}`);
	}
	ok('player B reached slot 8');

	// Slot 8 is attribution-enabled, so player A's answer is a FOREIGN-OWNED answer
	// rather than simply a wrong one — which is the only thing anti-cheat acts on.
	const firstStrike = await postWithBackoff(playerB, '/api/submit', { slot: 8, answer: answersA.get(8) });
	check((firstStrike.json as { correct?: boolean })?.correct === false, 'a foreign answer on slot 8 is judged incorrect');
	const ownEight = await postWithBackoff(playerB, '/api/submit', { slot: 8, answer: answersB.get(8) });
	check((ownEight.json as { correct?: boolean })?.correct === true, 'player B then solves slot 8 with their own answer');
	for (let slot = 9; slot <= 14; slot++) {
		await postWithBackoff(playerB, '/api/submit', { slot, answer: answersB.get(slot) });
	}
	const secondStrike = await postWithBackoff(playerB, '/api/submit', { slot: 15, answer: answersA.get(15) });
	check((secondStrike.json as { correct?: boolean })?.correct === false, 'a foreign answer on slot 15 is judged incorrect');

	const afterElimination = await playerB.post('/api/submit', { slot: 15, answer: answersB.get(15) });
	check(afterElimination.status === 403 && (afterElimination.json as { error?: string })?.error === 'eliminated', 'an eliminated player cannot submit');
	check((await playerB.post('/api/hint', { slot: 15, hintNumber: 1 })).status === 403, 'an eliminated player cannot take a hint');

	const statusView = await overviewOf(admin);
	const eliminatedRow = statusView.leaderboard.find((p) => p.rollNumber === ROLLS[1]);
	check(eliminatedRow?.status === 'disqualified', `player B is disqualified in the admin view (${eliminatedRow?.status})`);
	check(eliminatedRow?.strikeCount === 2, `player B carries exactly two strikes (${eliminatedRow?.strikeCount})`);
	const cleanRow = statusView.leaderboard.find((p) => p.rollNumber === ROLLS[0]);
	check(cleanRow?.strikeCount === 0, 'player A carries no strikes');

	console.log('\n5. FROZEN → REVIEW → RESULTS_PUBLISHED, each once');
	check((await admin.post('/api/admin/freeze', { eventSlug: SLUG })).status === 200, 'freeze accepted');
	check((await admin.post('/api/admin/freeze', { eventSlug: SLUG })).status === 409, 'a second freeze is rejected');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'review' })).status === 200, 'review accepted');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'review' })).status === 409, 'a second review is rejected');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'publish' })).status === 200, 'publish accepted');
	check((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'publish' })).status === 409, 'a second publish is rejected');

	console.log('\n6. published results and the replay export');
	const leaderboard = await new Client('public').get(`/api/leaderboard?event=${SLUG}`);
	const standings = (leaderboard.json as { leaderboard?: { rollNumber: number; solveCount: number }[] })?.leaderboard ?? [];
	check(leaderboard.status === 200 && standings.length > 0, `leaderboard serves ${standings.length} standings`);
	check(!standings.some((s) => s.rollNumber === ROLLS[1]), 'the disqualified player is absent from the standings');
	const winner = standings.find((s) => s.rollNumber === ROLLS[0]);
	check(winner?.solveCount === TOTAL_SLOTS, `player A has ${winner?.solveCount} solves in the standings`);

	// The export writes to a fixed path because that path is the deployable asset.
	// The rehearsal must not dirty the tree, so the previous bytes are restored and
	// this run's copy is kept beside the event instead.
	const exportPath = join('public', 'replay', 'leaderboard.json');
	const before = existsSync(exportPath) ? readFileSync(exportPath) : null;
	execSync(`"${process.execPath}" "scripts/export-leaderboard.mjs" "${SLUG}"`, { stdio: ['ignore', 'pipe', 'pipe'] });
	const exported = readFileSync(exportPath, 'utf8');
	mkdirSync(join('events', SLUG), { recursive: true });
	writeFileSync(join('events', SLUG, 'rehearsal-leaderboard.json'), exported);
	if (before) writeFileSync(exportPath, before);
	check((JSON.parse(exported) as { standings: unknown[] }).standings.length > 0, 'replay export produced standings');

	if (!KEEP) {
		console.log('\n7. cleanup');
		// Stop first: the dev server holds the SQLite file and a concurrent write
		// would silently lose.
		await stopServer();
		deleteEvent(SLUG);
		const slugs = query('SELECT slug FROM events', 'local').map((r) => String(r.slug));
		check(!slugs.includes(SLUG), 'rehearsal event removed (cascades to every child row)');
	} else {
		step(`--keep: event ${SLUG} is still in the local database`);
	}

	console.log(
		`\nrehearsal ${reporter.failures() === 0 ? 'passed' : `FAILED (${reporter.failures()} problem(s))`} — event ${SLUG}`,
	);
}

main()
	.catch((error: unknown) => {
		console.error(`\nrehearsal aborted: ${(error as Error).message}`);
		reporter.fail((error as Error).message);
	})
	.finally(() => {
		void stopServer();
		process.exit(reporter.failures() === 0 ? 0 : 1);
	});

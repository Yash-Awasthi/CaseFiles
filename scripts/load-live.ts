/**
 * Live-channel load profile (m3.2).
 *
 *   pnpm load:live                                 50 WebSocket clients for 60 s
 *   pnpm load:live -- --clients 195 --seconds 120 --mode mixed
 *
 * Answers the only question that matters about the live-update design: **how many
 * D1 queries per client per minute does each transport cost?** The number is read
 * from the isolate's own counters (`/api/health?stats=1`), not estimated from the
 * source, because the source is where the previous estimate (≈49 queries/s at 195
 * players) came from and it was wrong.
 *
 * Modes:
 *   ws     WebSocket to the event's Durable Object — the primary path
 *   sse    Server-sent events — the fallback when a network blocks WebSockets
 *   poll   `GET /api/events/updates` on the client's own 6 s timer — last resort
 *   mixed  90% ws / 8% sse / 2% poll, which is roughly what a venue produces
 *
 * The event is seeded and deleted per run, so repeated runs do not accumulate. A
 * single session is shared by every simulated client: this measures the transport,
 * not session isolation, and creating 195 sessions would add login traffic to the
 * number being measured.
 *
 * Honest limits, also stated in docs/PERF.md: counters are per isolate, so this is
 * exact against `wrangler dev` (one isolate) and a lower bound in production
 * (requests spread across isolates). Latency here includes the dev server's own
 * overhead, so it is a regression signal, not a production SLA.
 */
import { generateChallengeForParticipant } from '../src/lib/challenges/engine';
import { openWebSocket, type MiniSocket } from './lib/ws-client';
import { createDevServer, createReporter, Client, deleteEvent, readAccessCodes, readDevVars, seedEvent } from './lib/harness';

const argv = process.argv.slice(2);
const value = (name: string, fallback: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const CLIENTS = Number(value('clients', '50'));
const SECONDS = Number(value('seconds', '60'));
const MODE = value('mode', 'ws') as 'ws' | 'sse' | 'poll' | 'mixed';
const PORT = Number(value('port', '4323'));
/** The browser's polling tick — keep in step with `src/scripts/live-feed.ts` (m3.2). */
const POLL_MS = Number(value('poll-ms', '30000'));
const ROLL_BASE = Number(value('roll-base', '77800001'));
const PLAYER_COUNT = 20;
const ROLLS = Array.from({ length: PLAYER_COUNT }, (_, i) => ROLL_BASE + i);
const SLUG = `load-${Date.now().toString(36)}`;

const reporter = createReporter();
const { step, ok, fail } = reporter;

interface Plan {
	ws: number;
	sse: number;
	poll: number;
}

/** How many clients of each transport, from `--mode` (mixed is the venue mix). */
function plan(clients: number, mode: string): Plan {
	if (mode === 'ws') return { ws: clients, sse: 0, poll: 0 };
	if (mode === 'sse') return { ws: 0, sse: clients, poll: 0 };
	if (mode === 'poll') return { ws: 0, sse: 0, poll: clients };
	if (mode === 'mixed') {
		return {
			ws: Math.round(clients * 0.9),
			sse: Math.round(clients * 0.08),
			poll: clients - Math.round(clients * 0.9) - Math.round(clients * 0.08),
		};
	}
	throw new Error(`unknown --mode ${mode} (ws|sse|poll|mixed)`);
}

const median = (xs: number[]) => (xs.length === 0 ? Number.NaN : xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]);
const p95 = (xs: number[]) => (xs.length === 0 ? Number.NaN : xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))]);
const round = (n: number) => Math.round(n * 100) / 100;

interface TransportStats {
	/** Frames/messages actually received — proves the client was connected, not just open. */
	frames: number;
	latencies: number[];
	errors: number;
}

async function runWs(base: string, count: number, cookie: string, seconds: number, stats: TransportStats): Promise<void> {
	const sockets: MiniSocket[] = [];
	for (let i = 0; i < count; i++) {
		const socket = openWebSocket(`${base.replace('http', 'ws')}/api/events/live?fb=0&ann=0`, { cookie }, () => {
			stats.frames += 1;
		});
		sockets.push(socket);
	}
	const opened = await Promise.all(sockets.map((s) => s.opened));
	const open = opened.filter(Boolean).length;
	step(`${open}/${count} WebSocket clients open`);
	if (open !== count) stats.errors += count - open;
	await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
	for (const socket of sockets) socket.close();
}

async function runSse(base: string, count: number, cookie: string, seconds: number, stats: TransportStats): Promise<AbortController> {
	const controller = new AbortController();
	const deadline = Date.now() + seconds * 1000;
	for (let i = 0; i < count; i++) {
		void (async () => {
			try {
				const response = await fetch(`${base}/api/events/stream?fb=0&ann=0`, {
					headers: { cookie, accept: 'text/event-stream' },
					signal: controller.signal,
				});
				if (!response.body) return;
				const reader = response.body.getReader();
				const decoder = new TextDecoder();
				while (Date.now() < deadline) {
					const { done, value } = await reader.read();
					if (done) break;
					for (const line of decoder.decode(value).split('\n')) if (line.startsWith('data:')) stats.frames += 1;
				}
				await reader.cancel();
			} catch {
				if (Date.now() < deadline) stats.errors += 1;
			}
		})();
	}
	await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
	controller.abort();
	return controller;
}

async function runPoll(
	base: string,
	count: number,
	cookie: string,
	seconds: number,
	stats: TransportStats,
	intervalMs: number,
): Promise<void> {
	const deadline = Date.now() + seconds * 1000;
	await Promise.all(
		Array.from({ length: count }, async (_, i) => {
			// Stagger the first tick so the pollers do not lockstep into one burst —
			// real browsers do not share a phase.
			await new Promise((resolve) => setTimeout(resolve, (i * intervalMs) / Math.max(1, count)));
			while (Date.now() < deadline) {
				const started = performance.now();
				try {
					const response = await fetch(`${base}/api/events/updates?fb=0&ann=0`, { headers: { cookie } });
					stats.latencies.push(performance.now() - started);
					if (response.ok) stats.frames += 1;
					else stats.errors += 1;
					await response.text();
				} catch {
					stats.errors += 1;
				}
				const elapsed = performance.now() - started;
				await new Promise((resolve) => setTimeout(resolve, Math.max(0, intervalMs - elapsed)));
			}
		}),
	);
}

/** The isolate's D1 query counter, from the health probe. */
async function queryCount(base: string): Promise<number> {
	const reply = await fetch(`${base}/api/health?stats=1`);
	const body = (await reply.json()) as { dbStats?: { queries?: number } };
	return Number(body.dbStats?.queries ?? Number.NaN);
}

async function main() {
	const env = readDevVars();
	const counts = plan(CLIENTS, MODE);
	const server = createDevServer({ port: PORT, verbose: false, reporter });
	const base = server.base;

	seedEvent({ slug: SLUG, name: `Load ${SLUG}`, hours: 3, firstRoll: ROLLS[0], lastRoll: ROLLS[ROLLS.length - 1], reporter });
	await server.start();

	try {
		const admin = new Client(base, 'admin');
		if ((await admin.post('/api/admin/login', { password: env.ADMIN_SECRET })).status !== 200) throw new Error('admin login failed');

		const player = new Client(base, 'player');
		const codes = readAccessCodes(SLUG);
		const login = await player.post('/api/auth/login', {
			eventSlug: SLUG,
			rollNumber: ROLLS[0],
			password: codes.get(ROLLS[0]) ?? '',
		});
		if (login.status !== 200) throw new Error(`player login failed (${login.status})`);

		if ((await admin.post('/api/admin/advance', { eventSlug: SLUG, action: 'start' })).status !== 200) {
			throw new Error('event did not start');
		}
		ok(`event ${SLUG} is LIVE, ${CLIENTS} clients for ${SECONDS}s in ${MODE} mode (ws ${counts.ws} / sse ${counts.sse} / poll ${counts.poll})`);

		// One solve so the first-blood path is exercised, then a quiet period: the
		// cost of an idle client is the number this script exists to produce.
		const answers = new Map<number, string>();
		{
			const { instance } = await generateChallengeForParticipant(
				{ env: { EVENT_SECRET: env.EVENT_SECRET }, event: { slug: SLUG, secretVersion: 'v1' }, rollNumber: ROLLS[0], roster: ROLLS },
				1,
			);
			answers.set(1, String((instance.privateData as { answer: string }).answer));
		}
		await player.post('/api/submit', { slot: 1, answer: answers.get(1) });

		const before = await queryCount(base);
		if (!Number.isFinite(before)) throw new Error('/api/health?stats=1 did not report dbStats.queries — is the build current?');

		const stats: TransportStats = { frames: 0, latencies: [], errors: 0 };
		const started = Date.now();

		// Sample the counter during the run, not just at the ends. Connecting costs a
		// snapshot per client while idling costs nothing, so a single before/after
		// delta reports the connect burst as if it were the steady state. The slope
		// after WARMUP_MS is the number the plan's "order of magnitude" refers to.
		const WARMUP_MS = 10_000;
		const samples: { at: number; queries: number }[] = [];
		const sampler = setInterval(() => {
			void queryCount(base).then((queries) => samples.push({ at: Date.now() - started, queries }));
		}, 5_000);

		const running = Promise.all([
			counts.ws > 0 ? runWs(base, counts.ws, player.cookieHeader(), SECONDS, stats) : Promise.resolve(),
			counts.sse > 0 ? runSse(base, counts.sse, player.cookieHeader(), SECONDS, stats) : Promise.resolve(),
			counts.poll > 0 ? runPoll(base, counts.poll, player.cookieHeader(), SECONDS, stats, POLL_MS) : Promise.resolve(),
		]);

		// One write mid-run, so fan-out is measured doing work rather than idling.
		await new Promise((resolve) => setTimeout(resolve, (SECONDS * 1000) / 2));
		await admin.post('/api/admin/announce', { eventSlug: SLUG, message: 'load probe' });
		await running;
		clearInterval(sampler);
		const elapsed = (Date.now() - started) / 1000;

		const after = await queryCount(base);
		// Every `queryCount` sample is itself a `/api/health` request that runs one
		// `SELECT 1` through the same counter, so the sampler pays for itself. Subtract
		// it rather than letting the measurement inflate the measurement.
		const samplerOverhead = samples.length + 1;
		const queries = Math.max(0, after - before - samplerOverhead);
		const perClientMinute = (queries / Math.max(1, CLIENTS) / elapsed) * 60;

		const warm = samples.filter((s) => s.at >= WARMUP_MS);
		const steady =
			warm.length >= 2
				? ((warm[warm.length - 1].queries - warm[0].queries) /
						((warm[warm.length - 1].at - warm[0].at) / 1000) /
						Math.max(1, CLIENTS)) *
					60
				: Number.NaN;

		console.log('');
		step(`elapsed ${round(elapsed)}s, frames received ${stats.frames}, transport errors ${stats.errors}`);
		step(`D1 queries during the window: ${queries} (${round(queries / elapsed)}/s), excluding ${samplerOverhead} health-probe reads`);
		ok(`D1 queries per client per minute (whole window, includes connect): ${round(perClientMinute)}`);
		if (Number.isFinite(steady)) {
			ok(`D1 queries per client per minute (steady state, after ${WARMUP_MS / 1000}s): ${round(steady)}`);
		} else {
			step('steady-state slope not available — window shorter than the warm-up');
		}
		if (stats.latencies.length > 0) {
			step(
				`/api/events/updates latency: p50 ${round(median(stats.latencies))}ms, p95 ${round(p95(stats.latencies))}ms over ${stats.latencies.length} requests`,
			);
		}
		if (stats.errors > 0) fail(`${stats.errors} transport errors — the client count was not what the run claims`);
	} finally {
		await server.stop();
		deleteEvent(SLUG);
		step(`cleaned up event ${SLUG}`);
	}

	if (reporter.failures() > 0) process.exit(1);
}

main().catch((error: unknown) => {
	console.error(`\nload run aborted: ${(error as Error).message}`);
	process.exit(1);
});

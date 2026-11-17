import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../lib/db/client';
import { getEnv } from '../../../lib/runtime';
import { events } from '../../../lib/db/schema';
import { ensureCurrentEventState } from '../../../lib/event/state';
import { readUpdates, sseFrame, type UpdateCursors } from '../../../lib/sse';
import { openLiveUpgrade, type LiveFrame } from '../../../lib/live';

export const prerender = false;

/**
 * SSE fallback for networks that block WebSockets.
 *
 * Two modes, and which one is used is the whole point of this file:
 *
 * 1. **Proxied from the Durable Object** (normal). The DO already knows what
 *    changed and fans it out to hibernating sockets for free, so this route just
 *    translates its frames into `text/event-stream`. Idle cost: no D1 reads.
 * 2. **Per-tick D1 read** (only if the upgrade is refused). This is the old
 *    behaviour, kept because a broken live channel must still leave players a
 *    working page — but it is measurably expensive: `pnpm load:live --mode sse`
 *    recorded ~46 D1 queries per client per minute against ~0.7 for the socket
 *    path (`docs/PERF.md`).
 *
 * Either way D1 stays authoritative: reading cursors travel in the connect URL,
 * and a client that reconnects gets everything it missed from the snapshot.
 */
export const GET: APIRoute = async ({ locals, url, request }) => {
	const auth = locals.auth;
	if (!auth) return new Response('unauthenticated', { status: 401 });

	const eventId = auth.event.id;
	const cursors: UpdateCursors = {
		fb: Number(url.searchParams.get('fb') ?? 0) || 0,
		ann: Number(url.searchParams.get('ann') ?? 0) || 0,
	};

	const upgrade = await tryUpgrade(eventId, cursors);
	if (upgrade) return upgrade;

	return readFromD1({ auth: auth.event, eventId, cursors, request });
};

/** Attach to the event's live channel and re-emit its frames as SSE. */
async function tryUpgrade(eventId: number, cursors: UpdateCursors): Promise<Response | null> {
	let upstream: Response;
	try {
		upstream = await openLiveUpgrade(getEnv(), eventId, cursors);
	} catch {
		return null;
	}
	const socket = upstream.webSocket;
	if (!socket) return null;
	socket.accept();

	const encoder = new TextEncoder();
	let closed = false;
	let heartbeat: ReturnType<typeof setInterval> | undefined;

	const stream = new ReadableStream({
		start(controller) {
			const send = (chunk: string) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					closed = true;
				}
			};

			// EventSource reconnects on its own if this is dropped; the browser needs
			// its 3 s retry hint once, not per frame.
			send('retry: 3000\n\n');

			socket.addEventListener('message', (event: MessageEvent) => {
				const frame = JSON.parse(String(event.data)) as LiveFrame;
				if (frame.type === 'state') {
					send(sseFrame('state', { stateVersion: frame.stateVersion, timing: frame.timing }));
				} else if (frame.type === 'firstblood') {
					send(sseFrame('firstblood', { slot: frame.slot, message: frame.message }, frame.id));
				} else {
					send(sseFrame('announcement', { message: frame.message }, frame.id));
				}
			});
			socket.addEventListener('close', () => {
				closed = true;
				controller.close();
			});

			// A comment line every 20 s keeps proxies from closing an idle stream. The
			// DO sends nothing while the event is quiet, which is most of the time.
			heartbeat = setInterval(() => send(`: hb ${eventId}\n\n`), 20_000);
		},
		cancel() {
			closed = true;
			if (heartbeat) clearInterval(heartbeat);
			try {
				socket.close();
			} catch {
				// already closed by the object or the network
			}
		},
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
		},
	});
}

/** The pre-DO fallback: read D1 on a timer and emit diffs. Expensive, but works. */
function readFromD1(args: {
	auth: Parameters<typeof readUpdates>[1];
	eventId: number;
	cursors: UpdateCursors;
	request: Request;
}): Response {
	const POLL_MS = 4000; // NOT a timer tick — the browser computes the countdown.
	const MAX_ITERATIONS = 20; // ~80 s, then close; EventSource reconnects.
	const db = createDb(getEnv().DB);
	const encoder = new TextEncoder();
	let lastStateVersion = '';

	const stream = new ReadableStream({
		async start(controller) {
			const send = (s: string) => controller.enqueue(encoder.encode(s));
			send('retry: 3000\n\n');
			try {
				for (let i = 0; i < MAX_ITERATIONS; i++) {
					if (args.request.signal.aborted) break;
					const now = new Date();
					const fresh = await db.select().from(events).where(eq(events.id, args.eventId)).get();
					const event = fresh ? await ensureCurrentEventState(db, fresh, now) : args.auth;
					const snap = await readUpdates(db, event, args.cursors, now);

					if (snap.stateVersion !== lastStateVersion) {
						lastStateVersion = snap.stateVersion;
						send(sseFrame('state', { stateVersion: snap.stateVersion, timing: snap.timing }));
					}
					for (const fb of snap.firstBloods) send(sseFrame('firstblood', { slot: fb.slot, message: fb.message }, fb.id));
					for (const a of snap.announcements) send(sseFrame('announcement', { message: a.message }, a.id));
					args.cursors.fb = snap.cursors.fb;
					args.cursors.ann = snap.cursors.ann;

					send(`: hb ${args.eventId}\n\n`);
					await new Promise((r) => setTimeout(r, POLL_MS));
				}
			} catch {
				// fall through to close
			} finally {
				controller.close();
			}
		},
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
		},
	});
}

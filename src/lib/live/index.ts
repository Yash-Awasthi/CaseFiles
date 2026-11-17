import { createDb } from '../db/client';
import { SESSION_COOKIE } from '../auth/constants';
import { findValidSession } from '../auth/sessions';
import { logError } from '../observability/log';

export { EventLive, type LiveFrame } from './event-live';

export const LIVE_PATH = '/api/events/live';

function liveStub(env: Env, eventId: number) {
	return env.EVENT_LIVE.get(env.EVENT_LIVE.idFromName(String(eventId)));
}

/**
 * Push freshly committed D1 changes to connected players. Never throws: the write
 * already succeeded, and clients recover anything missed from D1 on reconnect.
 *
 * A failure is still logged (alert A4, docs/ALERTS.md) because the socket is the
 * primary path — the SSE and polling fallbacks cover the players, but a silent
 * sync failure would make the fallback look like the normal state.
 */
export async function syncLive(env: Env, eventId: number): Promise<void> {
	try {
		await liveStub(env, eventId).sync(eventId);
	} catch (e) {
		logError({ actor: 'system', action: 'live.sync', detail: { eventId } }, e);
	}
}

/**
 * Open a WebSocket to the event's live channel from inside the Worker.
 *
 * Used by the SSE fallback (`/api/events/stream`), which would otherwise re-read
 * D1 every few seconds per connected client: measured at ~46 queries per client
 * per minute versus ~0.7 for a socket (`docs/PERF.md`, `pnpm load:live`). Proxying
 * the DO's frames into `text/event-stream` keeps one code path for "what changed"
 * and costs nothing while the event is quiet.
 *
 * Returns the raw 101 response so the caller can attach to `webSocket`, or a
 * non-101 response if the object refused the upgrade.
 */
export async function openLiveUpgrade(
	env: Env,
	eventId: number,
	cursors: { fb: number; ann: number },
): Promise<Response> {
	const target = new URL('https://live/connect');
	target.searchParams.set('event', String(eventId));
	target.searchParams.set('fb', String(cursors.fb));
	target.searchParams.set('ann', String(cursors.ann));
	return liveStub(env, eventId).fetch(
		new Request(target, { headers: { upgrade: 'websocket', connection: 'Upgrade' } }),
	);
}

function readCookie(request: Request, name: string): string | undefined {
	for (const part of request.headers.get('cookie')?.split(';') ?? []) {
		const [k, ...v] = part.trim().split('=');
		if (k === name) return decodeURIComponent(v.join('='));
	}
	return undefined;
}

/**
 * Authenticated WebSocket upgrade into the event's live channel. Served by the
 * Worker entry before Astro, because a 101 response must reach the runtime as is.
 */
export async function handleLiveSocket(request: Request, env: Env): Promise<Response> {
	if (request.headers.get('upgrade') !== 'websocket') {
		return new Response('expected websocket', { status: 426 });
	}
	const auth = await findValidSession(createDb(env.DB), readCookie(request, SESSION_COOKIE));
	if (!auth) return new Response('unauthenticated', { status: 401 });

	const url = new URL(request.url);
	const target = new URL('https://live/connect');
	target.searchParams.set('event', String(auth.event.id));
	target.searchParams.set('fb', url.searchParams.get('fb') ?? '0');
	target.searchParams.set('ann', url.searchParams.get('ann') ?? '0');
	return liveStub(env, auth.event.id).fetch(new Request(target, request));
}

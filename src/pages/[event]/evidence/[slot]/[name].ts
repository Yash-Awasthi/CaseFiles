/**
 * GET /{event}/evidence/{slot}/{name}
 *
 * Serves a challenge module's personalised evidence file (image, audio, archive
 * record). Same gate as the challenge page: login, live event, slot unlocked.
 */
import type { APIRoute } from 'astro';
import { createDb } from '../../../../lib/db/client';
import { getEnv } from '../../../../lib/runtime';
import { gateArtifact } from '../../../../lib/challenges/artifact-gate';
import { cachedChallenge, cachedRoster } from '../../../../lib/challenges/instance-cache';
import { getChallengeBySlot, isValidSlot } from '../../../../lib/challenges';

export const prerender = false;

const notFound = () => new Response('Not found', { status: 404 });

export const GET: APIRoute = async ({ params, locals, request }) => {
	const auth = locals.auth;
	if (!auth || auth.event.slug !== params.event) return new Response('Authentication required.', { status: 401 });

	const slot = Number(params.slot);
	const module = isValidSlot(slot) ? getChallengeBySlot(slot) : undefined;
	if (!module?.artifact) return notFound();

	const denied = await gateArtifact(auth, slot);
	if (denied) return denied;

	// Q26 opens 400 of these in a row, and each one used to re-derive the instance
	// from the seed (~31 ms and 4 D1 statements per file, `pnpm profile:q26`).
	// Generation is deterministic, so the cached instance is the same bytes.
	const roster = await cachedRoster(createDb(getEnv().DB), auth.event.id);
	const { instance } = await cachedChallenge(
		{ env: getEnv(), event: auth.event, rollNumber: auth.participant.rollNumber, roster },
		slot,
	);
	const file = await module.artifact(instance, params.name ?? '');
	if (!file) return notFound();

	// A validator too, not just `max-age` (m3.3): an artefact is byte-identical for
	// the same (event, secret version, roll, slot, roster), so a revalidation after
	// the hour — or a forced refresh — can be a 304 with no body. A plain
	// `max-age` alone makes the first request after expiry re-send an audio file.
	const etag = await artifactEtag(file.body);
	const ifNoneMatch = request.headers.get('if-none-match');
	const headers: Record<string, string> = {
		'content-type': file.contentType,
		// Evidence never changes for a player, and audio players re-request it while seeking.
		'cache-control': 'private, max-age=3600',
		etag,
		'x-content-type-options': 'nosniff',
		...(file.filename ? { 'content-disposition': `attachment; filename="${file.filename}"` } : {}),
		...file.headers,
	};

	if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch.split(',').some((part) => part.trim() === etag))) {
		return new Response(null, { status: 304, headers });
	}

	return new Response(file.body, { headers });
};

/**
 * SHA-256 of the artefact bytes, first 16 hex chars. Weak (`W/`) because this is a
 * byte hash, not a promise about transfer encoding — and it must be cheap enough to
 * compute on the cold path, where the bytes are already in hand.
 */
async function artifactEtag(body: string | Uint8Array<ArrayBuffer>): Promise<string> {
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	const hex = [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
	return `W/"${hex}"`;
}

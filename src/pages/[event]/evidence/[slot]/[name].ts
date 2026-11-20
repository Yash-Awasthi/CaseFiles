/**
 * GET /{event}/evidence/{slot}/{name}
 *
 * Serves a challenge module's personalised evidence file (image, audio, archive
 * record). Same gate as the challenge page: login, live event, slot unlocked.
 *
 * Cost (m3.3/m3.4): one D1 statement (the session join) per request, plus one R2
 * read when the artefact is large enough to be cached. Generation is memoised per
 * isolate and artefacts are immutable, so the same bytes come back without
 * rebuilding: Q26's 400-file sweep went from 12.6 s / 4 statements per file to
 * 3.5 s / ~1, measured by `pnpm profile:q26`.
 */
import type { APIRoute } from 'astro';
import { createDb } from '../../../../lib/db/client';
import { getEnv } from '../../../../lib/runtime';
import { gateArtifact } from '../../../../lib/challenges/artifact-gate';
import { artefactKey, contentHash, readArtefact, writeArtefact } from '../../../../lib/challenges/artifact-cache';
import { cachedChallenge, cachedRoster } from '../../../../lib/challenges/instance-cache';
import { getChallengeBySlot, isValidSlot } from '../../../../lib/challenges';
import type { ChallengeArtifact } from '../../../../lib/challenges/types';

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

	const name = params.name ?? '';
	const env = getEnv();
	const db = createDb(env.DB);
	const roster = await cachedRoster(db, auth.event.id);
	const rollNumber = auth.participant.rollNumber;
	const key = artefactKey({ eventId: auth.event.id, secretVersion: auth.event.secretVersion, roster, rollNumber, slot, name });

	// Cached first: on a hit the challenge is never generated at all.
	let file: ChallengeArtifact | null = await readArtefact(env, key);
	let hash: string;
	if (file) {
		hash = await contentHash(file.body);
	} else {
		const { instance } = await cachedChallenge({ env, event: auth.event, rollNumber, roster }, slot);
		file = await module.artifact(instance, name);
		if (!file) return notFound();
		hash = await contentHash(file.body);
		await writeArtefact(env, key, file, hash);
	}

	const etag = `W/"${hash.slice(0, 16)}"`;
	const ifNoneMatch = request.headers.get('if-none-match');
	const headers: Record<string, string> = {
		'content-type': file.contentType,
		// Immutable for this player, and audio players re-request it while seeking.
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

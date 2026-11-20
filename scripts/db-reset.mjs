#!/usr/bin/env node
/**
 * `pnpm db:reset:local` (m3.5).
 *
 * The old script was `rm -rf .wrangler/state/v3/d1 && migrate && seed`, and on
 * Windows it failed with a bare `EBUSY` whenever `astro dev` (or a leftover
 * `wrangler dev`) still held the SQLite file. The fix is not a longer error
 * message after the fact: the port is checked *before* anything is deleted, and a
 * delete that still hits a lock says exactly what to stop and where the lock is.
 *
 * It also refuses to proceed when the dev server is answering, because a reset
 * under a live server leaves the server serving a database that no longer exists —
 * the confusing "login stops working until I restart" failure.
 */
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { connect } from 'node:net';

/** `astro dev` (Cloudflare adapter) and the `wrangler dev` the scripts start. */
const DEV_PORTS = [4321, 8787];
const STATE = ['.wrangler/state/v3/d1', '.wrangler/state/v3/do', '.wrangler/state/v3/ratelimit'];

/** A closed port refuses fast on every platform; 600 ms covers a listening socket. */
function answering(port) {
	return new Promise((resolve) => {
		const socket = connect({ port, host: '127.0.0.1' });
		let settled = false;
		const done = (value) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(value);
		};
		socket.once('connect', () => done(true));
		socket.once('error', () => done(false));
		setTimeout(() => done(false), 600).unref();
	});
}

function stop() {
	console.error(
		[
			'',
			'  The local database is in use, so it was not reset.',
			'',
			'  Stop the server that holds it, then run this again:',
			'    - `astro dev` (port 4321) and any `wrangler dev` (port 8787)',
			'    - a `pnpm rehearse` / `pnpm load:live` run that is still finishing',
			'',
			'  On Windows a killed Node process can leave the SQLite file locked for a',
			'  few seconds; wait, then retry. If nothing is listening and the delete',
			'  still fails, the locked file is under .wrangler/state/v3/d1 — close the',
			'  editor or terminal that has it open.',
			'',
		].join('\n'),
	);
	process.exit(1);
}

const busy = [];
for (const port of DEV_PORTS) if (await answering(port)) busy.push(port);
if (busy.length) {
	console.error(`\n  A dev server is answering on port ${busy.join(', ')} — stop it before resetting the local database.`);
	stop();
}

try {
	for (const path of STATE) rmSync(path, { recursive: true, force: true });
} catch (error) {
	console.error(`  Could not delete local state: ${error.code ?? ''} ${error.message}`);
	stop();
}

const run = (command) => execSync(command, { stdio: 'inherit' });
run('pnpm db:migrate:local');
run('pnpm db:seed:local');
console.log('\n  Local database reset: migrations applied and the dev roster seeded.');

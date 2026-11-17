// Route contract (m2.1.3): the public HTTP surface, frozen as a file.
//
//   node scripts/route-contract.mjs --update   rewrite tests/contracts/routes.json
//   node scripts/route-contract.mjs            the same check the test runs
//
// Why a snapshot at all: Astro routes are files, so a route can disappear by
// accident (a rename, a merge that drops a file) and nothing notices — the build
// still succeeds, only that URL 404s. During a live event that is a player
// hitting a dead link with no fallback. Set equality in both directions means an
// added route must be declared deliberately too, which is when someone reads the
// auth column.
//
// What is derived automatically: the (method, path) pairs, from the exports, and
// the auth class, from whether the route touches `locals.auth`. What is recorded
// and then checked, not re-derived: the status codes. They are the contract a
// client depends on, so they must be stated and then proven present in the source.
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const PAGES = 'src/pages';
const CONTRACT = 'tests/contracts/routes.json';
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function walk(dir) {
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => !entry.name.startsWith('_'))
		.flatMap((entry) => {
			const child = join(dir, entry.name);
			return entry.isDirectory() ? walk(child) : [child];
		});
}

/** `src/pages/[event]/home.astro` → `/[event]/home`; `index` segments are elided. */
function pathOf(file) {
	const rel = relative(PAGES, file).split('\\').join('/');
	const withoutExt = rel.replace(/\.(astro|ts|tsx|js|mjs)$/, '');
	const withoutIndex = withoutExt.replace(/(?:^|\/)index$/, '');
	return `/${withoutIndex}`;
}

/** Astro pages always answer GET; an endpoint answers whatever it exports. */
function methodsOf(file, text) {
	if (file.endsWith('.astro')) return ['GET'];
	const exported = METHODS.filter((m) => new RegExp(`export\\s+const\\s+${m}\\b`).test(text));
	return exported.length > 0 ? exported : ['*'];
}

/** A route is auth-gated when it reads the middleware-resolved session or admin cookie. */
function authOf(text) {
	if (/locals\.auth|\bisAdmin\(|requireAdmin|getAdminSession|isAdminRequest|ADMIN_COOKIE/.test(text)) return 'session';
	return 'public';
}

/**
 * Status codes a route can actually answer, read out of the response calls.
 *
 * A regex over `,(\d{3})` would match numbers inside markup and strings, so the
 * scanner walks each `json(` / `new Response(` / `redirect(` call to its closing
 * paren, skipping string literals, and takes the 3-digit arguments and any
 * `status: N` property it finds. `200` is added only where the code can produce an
 * implicit success (a rendered page, or a Response built without a status).
 */
function statusesOf(file, text) {
	const found = new Set();
	const OPENERS = /(\w*[Jj]son|new Response|redirect)\s*\(/g;

	for (const opener of text.matchAll(OPENERS)) {
		let depth = 1;
		let i = opener.index + opener[0].length;
		let quote = null;
		for (; i < text.length && depth > 0; i++) {
			const ch = text[i];
			if (quote) {
				if (ch === '\\') i += 1;
				else if (ch === quote) quote = null;
				continue;
			}
			if (ch === "'" || ch === '"' || ch === '`') quote = ch;
			else if (ch === '(') depth += 1;
			else if (ch === ')') depth -= 1;
		}
		const call = text.slice(opener.index, i);
		for (const m of call.matchAll(/\bstatus:\s*([1-5]\d{2})\b/g)) found.add(Number(m[1]));
		for (const m of call.matchAll(/(?:^|[(,])\s*([1-5]\d{2})\s*(?=[,)])/g)) found.add(Number(m[1]));
		// `new Response(body)` with no status argument is an implicit 200.
		if (opener[1] === 'new Response' && !/status:/.test(call) && !/,\s*[1-5]\d{2}/.test(call)) found.add(200);
	}

	// A rendered page (or a `return Astro.redirect(...)`) answers 200/302 without
	// ever naming a status, which is the framework's contract, not the route's.
	if (file.endsWith('.astro')) found.add(200);
	if (/Astro\.redirect\(/.test(text)) found.add(302);

	return [...found].sort((a, b) => a - b);
}

function derive() {
	return walk(PAGES)
		.sort()
		.flatMap((file) => {
			const text = readFileSync(file, 'utf8');
			return methodsOf(file, text).map((method) => ({
				method,
				path: pathOf(file),
				auth: authOf(text),
				source: relative('.', file).split('\\').join('/'),
				statuses: statusesOf(file, text),
			}));
		});
}

const derived = derive();
const key = (r) => `${r.method} ${r.path}`;
const update = process.argv.includes('--update');

const recorded = existsSync(CONTRACT) ? JSON.parse(readFileSync(CONTRACT, 'utf8')).routes : [];
const byKey = new Map(recorded.map((r) => [key(r), r]));

const merged = derived.map((r) => ({
	method: r.method,
	path: r.path,
	auth: r.auth,
	source: r.source,
	statuses: r.statuses.length > 0 ? r.statuses : [200],
}));

if (update) {
	mkdirSync(dirname(CONTRACT), { recursive: true });
	writeFileSync(
		CONTRACT,
		`${JSON.stringify(
			{
				note: 'Frozen HTTP surface. `method`/`path`/`auth`/`source` are derived from src/pages; `statuses` are declared here and asserted present in the route source. tests/unit/route-contract.test.ts fails on any addition or removal that is not recorded.',
				generatedAt: new Date().toISOString(),
				routes: merged,
			},
			null,
			2,
		)}\n`,
	);
	const added = merged.filter((r) => !byKey.has(key(r))).length;
	const removed = recorded.filter((r) => !merged.some((m) => key(m) === key(r))).length;
	console.log(`${CONTRACT}: ${merged.length} routes (+${added} new, -${removed} gone)`);
	process.exit(0);
}

const problems = [];
const derivedKeys = new Set(derived.map(key));
const recordedKeys = new Set(recorded.map(key));

for (const r of derived) {
	if (!recordedKeys.has(key(r))) problems.push(`unrecorded route: ${key(r)} (${r.source})`);
}
for (const r of recorded) {
	if (!derivedKeys.has(key(r))) problems.push(`recorded route is gone: ${key(r)} (was ${r.source})`);
}
for (const [k, r] of byKey) {
	if (!Array.isArray(r.statuses) || r.statuses.length === 0) problems.push(`${k}: no statuses declared`);
	const source = existsSync(r.source) ? readFileSync(r.source, 'utf8') : '';
	// 200 and 302 are the framework's implicit answers for a rendered page and for
	// `Astro.redirect(...)`; every other code must be visible in the source, so a
	// route that stops returning 403 fails this gate. Codes a shared guard returns
	// (guardAdmin) belong to the guard and are covered by its own tests.
	const implicit = new Set([
		...(r.source.endsWith('.astro') || source.includes('new Response(') ? [200] : []),
		...(source.includes('Astro.redirect(') ? [302] : []),
	]);
	for (const status of r.statuses ?? []) {
		if (implicit.has(status)) continue;
		if (!source.includes(String(status))) problems.push(`${k}: declared status ${status} never appears in ${r.source}`);
	}
}

if (problems.length > 0) {
	console.error(`route contract failed:\n  ${problems.join('\n  ')}`);
	console.error(`\nrecord the change deliberately: node scripts/route-contract.mjs --update`);
	process.exit(1);
}

console.log(`route contract ok — ${recorded.length} routes (${recorded.filter((r) => r.auth === 'session').length} session-gated)`);

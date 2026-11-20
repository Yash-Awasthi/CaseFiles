/**
 * Versioned event-secret resolution.
 *
 * D1 stores ONLY `secret_version` (e.g. "v1"). The actual secret lives in the
 * runtime environment and is never persisted, logged, or returned to clients.
 * This resolver maps a version to its runtime binding name; adding a future
 * version is a two-line change (new map entry + new binding) with no fallback.
 *
 * Design rationale (Cloudflare-simplest, type-safe):
 *  - A binding name per version keeps version → secret resolution explicit and
 *    greppable. `wrangler secret put` provides the value in production; `.dev.vars`
 *    provides a development-only value locally.
 *  - Unknown version → throw. Missing binding value → throw. Never fall back to
 *    another version, never use a default. Errors never contain secret material.
 */
import { utf8 } from './encoding';

/**
 * Minimal shape this resolver reads — a superset of the generated `Env`.
 *
 * Deliberately `object` rather than `Record<string, unknown>`: an interface has no
 * implicit index signature, so the generated `Env` interface is not assignable to
 * `Record<string, unknown>` and every caller passing `getEnv()` fails to compile.
 * The single indexed read below casts instead.
 */
export type SecretEnv = object;

/**
 * Version → runtime binding name. `v1` maps to the existing `EVENT_SECRET`
 * binding. Future versions add e.g. `v2: 'EVENT_SECRET_V2'` alongside a new
 * `wrangler secret put EVENT_SECRET_V2`.
 */
/**
 * Version → runtime binding name. `v1` maps to the existing `EVENT_SECRET`
 * binding. Future versions add e.g. `v2: 'EVENT_SECRET_V2'` alongside a new
 * `wrangler secret put EVENT_SECRET_V2`.
 *
 * A version written as `event:<slug>` resolves to `EVENT_SECRET_<SLUG>` instead, so
 * one deployment can host several events with a secret each (multi-event hosting).
 * The slug is validated rather than trusted: it becomes part of a binding name.
 */
export const SECRET_VERSION_BINDINGS: Readonly<Record<string, string>> = {
	v1: 'EVENT_SECRET',
};

/** Prefix that selects a per-event binding instead of a shared version. */
export const EVENT_SCOPED_SECRET_PREFIX = 'event:';

/** `event:case-files-2026` → `EVENT_SECRET_CASE_FILES_2026`. */
export function bindingForSecretVersion(secretVersion: string): string {
	if (secretVersion.startsWith(EVENT_SCOPED_SECRET_PREFIX)) {
		const slug = secretVersion.slice(EVENT_SCOPED_SECRET_PREFIX.length);
		if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) {
			throw new SecretResolutionError(
				`Invalid event-scoped secret_version: ${JSON.stringify(secretVersion)}`,
			);
		}
		return `EVENT_SECRET_${slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
	}
	const binding = SECRET_VERSION_BINDINGS[secretVersion];
	if (!binding) {
		throw new SecretResolutionError(
			`Unknown secret_version: ${JSON.stringify(secretVersion)}`,
		);
	}
	return binding;
}

/** Thrown when a secret version cannot be resolved. Never contains the secret. */
export class SecretResolutionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SecretResolutionError';
	}
}

/**
 * Resolve the raw event-secret bytes for a stored `secret_version`.
 * @throws SecretResolutionError for unknown versions or missing/empty bindings.
 */
export function resolveEventSecret(
	env: SecretEnv,
	secretVersion: string,
): Uint8Array {
	const binding = bindingForSecretVersion(secretVersion);
	const value = (env as Record<string, unknown>)[binding];
	if (typeof value !== 'string' || value.length === 0) {
		// Report the binding NAME only — never the value.
		throw new SecretResolutionError(
			`Missing secret binding ${binding} for secret_version ${secretVersion}`,
		);
	}
	return utf8(value);
}

/**
 * A minimal `AstroCookies` stand-in for worker tests.
 *
 * The real object lives in Astro's request context, which a route test does not
 * have; every part of the code under test only uses `get(name)`, `set(name, value,
 * options)` and `delete(name)`, so a record with those three methods is faithful
 * enough — and it lets a test *read back* the cookie the route set, which is the
 * whole point when the assertion is about session fixation.
 */
export interface FakeCookies {
	get(name: string): { value: string } | undefined;
	set(name: string, value: string, options?: Record<string, unknown>): void;
	delete(name: string): void;
	has(name: string): boolean;
	/** Everything currently set, for assertions. */
	values: Record<string, string>;
	/** Options each cookie was set with, so flags can be asserted. */
	options: Record<string, Record<string, unknown> | undefined>;
}

export function createFakeCookies(initial: Record<string, string> = {}): FakeCookies {
	const values: Record<string, string> = { ...initial };
	const options: Record<string, Record<string, unknown> | undefined> = {};
	return {
		get: (name) => (name in values ? { value: values[name] } : undefined),
		set: (name, value, opts) => {
			values[name] = value;
			options[name] = opts;
		},
		delete: (name) => {
			delete values[name];
		},
		has: (name) => name in values,
		values,
		options,
	};
}

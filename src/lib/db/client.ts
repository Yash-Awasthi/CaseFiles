import { drizzle } from 'drizzle-orm/d1';
import { countedD1 } from '../observability/db-stats';

/**
 * Build a Drizzle client bound to the request's D1 database.
 * Call with the Cloudflare runtime binding: `createDb(env.DB)`.
 *
 * Every client goes through `countedD1`, so the query counters in
 * `src/lib/observability/db-stats.ts` cover the whole app rather than the routes
 * someone remembered to instrument. The wrapper cost is one increment per
 * statement.
 */
export function createDb(d1: D1Database) {
	return drizzle(countedD1(d1));
}

export type DB = ReturnType<typeof createDb>;

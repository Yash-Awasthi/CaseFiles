/**
 * A database dump as data, independent of how it was read or will be written.
 *
 * Used by `scripts/db-export.ts` and `scripts/db-restore.ts`, and unit-tested on
 * its own so the round-trip property is checked without a database. The shape is
 * versioned: a dump that this file does not understand must be refused rather
 * than half-restored.
 */

export const DUMP_FORMAT_VERSION = 1;

export interface Dump {
	formatVersion: number;
	/** ISO timestamp of the export. Excluded from equality comparisons. */
	exportedAt: string;
	/** `local` or `remote`, for the operator reading the file later. */
	target: 'local' | 'remote';
	database: string;
	/** Table name → rows, in dependency order (parents before children). */
	tables: Record<string, Record<string, unknown>[]>;
}

/**
 * Insert order. Parents first so foreign keys hold without disabling them, and
 * the reverse order is the safe delete order.
 */
export const TABLE_ORDER = [
	'events',
	'participants',
	'challenges',
	'sessions',
	'admin_sessions',
	'submissions',
	'solves',
	'hint_usage',
	'anti_cheat_events',
	'first_bloods',
	'challenge_bypasses',
	'announcements',
	'admin_actions',
	'login_rate_limit',
	'admin_login_rate_limit',
] as const;

/** Tables D1 owns; they are never part of an application dump. */
const INTERNAL_PREFIXES = ['sqlite_', '_cf_', '_d1_'];

export const isInternalTable = (name: string): boolean =>
	INTERNAL_PREFIXES.some((p) => name.startsWith(p));

/** Known tables first (dependency order), then anything unexpected, alphabetically. */
export function orderTables(names: readonly string[]): string[] {
	const known = TABLE_ORDER.filter((t) => names.includes(t));
	const unknown = names.filter((n) => !TABLE_ORDER.includes(n as never)).sort();
	return [...known, ...unknown];
}

/** One escaped literal. Numbers stay numbers, null stays NULL, strings are quoted. */
export function sqlLiteral(value: unknown): string {
	if (value === null || value === undefined) return 'NULL';
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) throw new Error(`cannot store non-finite number: ${value}`);
		return String(value);
	}
	if (typeof value === 'boolean') return value ? '1' : '0';
	return `'${String(value).replace(/'/g, "''")}'`;
}

const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** `DELETE` + `INSERT` statements that rebuild the dump exactly, children last. */
export function buildRestoreSql(dump: Dump): string {
	assertDumpShape(dump);
	const tables = orderTables(Object.keys(dump.tables));
	const lines: string[] = ['PRAGMA foreign_keys = OFF;'];
	// Delete children first so a partial restore never trips a foreign key.
	for (const t of [...tables].reverse()) lines.push(`DELETE FROM ${quoteIdent(t)};`);
	for (const t of tables) {
		const rows = dump.tables[t];
		for (const row of rows) {
			const cols = Object.keys(row);
			if (cols.length === 0) continue;
			lines.push(
				`INSERT INTO ${quoteIdent(t)} (${cols.map(quoteIdent).join(', ')}) VALUES (${cols
					.map((c) => sqlLiteral(row[c]))
					.join(', ')});`,
			);
		}
	}
	lines.push('PRAGMA foreign_keys = ON;');
	return lines.join('\n') + '\n';
}

/** Comparison form: same tables, same rows, row order normalised, timestamp dropped. */
export function canonicalDump(dump: Dump): string {
	const tables = orderTables(Object.keys(dump.tables));
	const body: Record<string, string[]> = {};
	for (const t of tables) {
		body[t] = dump.tables[t]
			.map((row) =>
				JSON.stringify(
					Object.keys(row)
						.sort()
						.map((k) => [k, row[k]]),
				),
			)
			.sort();
	}
	return JSON.stringify(body);
}

export function assertDumpShape(dump: unknown): asserts dump is Dump {
	if (typeof dump !== 'object' || dump === null) throw new Error('dump: not an object');
	const d = dump as Partial<Dump>;
	if (d.formatVersion !== DUMP_FORMAT_VERSION) {
		throw new Error(
			`dump: unsupported formatVersion ${String(d.formatVersion)} (this build writes and reads ${DUMP_FORMAT_VERSION})`,
		);
	}
	if (!d.tables || typeof d.tables !== 'object') throw new Error('dump: missing tables');
}

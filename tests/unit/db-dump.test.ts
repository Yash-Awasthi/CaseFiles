import { describe, expect, it } from 'vitest';
import {
	DUMP_FORMAT_VERSION,
	assertDumpShape,
	buildRestoreSql,
	canonicalDump,
	isInternalTable,
	orderTables,
	sqlLiteral,
	type Dump,
} from '../../src/lib/db/dump';

const dump = (tables: Record<string, Record<string, unknown>[]>): Dump => ({
	formatVersion: DUMP_FORMAT_VERSION,
	exportedAt: '2026-05-19T10:00:00.000Z',
	target: 'local',
	database: 'case-files-db',
	tables,
});

describe('dump format', () => {
	it('refuses a version it does not know', () => {
		expect(() => assertDumpShape({ ...dump({}), formatVersion: 99 })).toThrow(
			/unsupported formatVersion 99/,
		);
		expect(() => assertDumpShape({ formatVersion: DUMP_FORMAT_VERSION })).toThrow(/missing tables/);
		expect(() => assertDumpShape(null)).toThrow(/not an object/);
		expect(() => assertDumpShape(dump({}))).not.toThrow();
	});

	it('ignores tables D1 owns, keeps d1_migrations', () => {
		expect(isInternalTable('_cf_KV')).toBe(true);
		expect(isInternalTable('sqlite_sequence')).toBe(true);
		expect(isInternalTable('d1_migrations')).toBe(false);
		expect(isInternalTable('participants')).toBe(false);
	});

	it('orders parents before children and unknown tables last', () => {
		const ordered = orderTables(['solves', 'events', 'zzz_extra', 'participants', 'submissions']);
		expect(ordered).toEqual(['events', 'participants', 'submissions', 'solves', 'zzz_extra']);
	});

	it('escapes literals without letting a value change the statement', () => {
		expect(sqlLiteral("O'Brien")).toBe("'O''Brien'");
		expect(sqlLiteral("'); DROP TABLE events; --")).toBe("'''); DROP TABLE events; --'");
		expect(sqlLiteral(42)).toBe('42');
		expect(sqlLiteral(null)).toBe('NULL');
		expect(sqlLiteral(true)).toBe('1');
		expect(() => sqlLiteral(Number.NaN)).toThrow(/non-finite/);
	});

	it('builds delete-children-first, insert-parents-first SQL', () => {
		const sql = buildRestoreSql(
			dump({
				events: [{ id: 1, slug: 'e1' }],
				solves: [{ id: 9, event_id: 1, final_score: 1000 }],
			}),
		);
		const lines = sql.trim().split('\n');
		expect(lines[0]).toBe('PRAGMA foreign_keys = OFF;');
		expect(lines[1]).toBe('DELETE FROM "solves";'); // child removed first
		expect(lines[2]).toBe('DELETE FROM "events";');
		expect(lines[3]).toBe('INSERT INTO "events" ("id", "slug") VALUES (1, \'e1\');');
		expect(lines[4]).toContain('INSERT INTO "solves"');
		expect(lines.at(-1)).toBe('PRAGMA foreign_keys = ON;');
	});

	it('compares equal when only row order and the timestamp differ', () => {
		const a = dump({ events: [{ id: 1 }, { id: 2 }] });
		const b = { ...a, exportedAt: '2030-01-01T00:00:00.000Z', tables: { events: [{ id: 2 }, { id: 1 }] } };
		expect(canonicalDump(a)).toBe(canonicalDump(b));
		const c = { ...a, tables: { events: [{ id: 1 }] } };
		expect(canonicalDump(a)).not.toBe(canonicalDump(c));
	});
});

import { describe, expect, it } from 'vitest';
import { countedD1, dbStats, resetDbStats } from '../../src/lib/observability/db-stats';

/** A D1 binding stand-in that records what the facade forwarded to it. */
function fakeD1() {
	const calls: string[] = [];
	const binding = {
		prepare: (query: string) => {
			calls.push(`prepare:${query}`);
			return { query, kind: 'prepared' };
		},
		batch: (statements: unknown[]) => {
			calls.push(`batch:${statements.length}`);
			return [{ kind: 'batch-result' }];
		},
		exec: (query: string) => {
			calls.push(`exec:${query}`);
			return { count: 1 };
		},
		dump: () => {
			calls.push('dump');
			return Promise.resolve(new ArrayBuffer(0));
		},
		withSession: (constraint?: string) => {
			calls.push(`withSession:${constraint ?? 'none'}`);
			return binding;
		},
	};
	return { binding, calls };
}

const d1 = (binding: ReturnType<typeof fakeD1>['binding']) => countedD1(binding as unknown as D1Database);

/** A statement placeholder; the fake binding never inspects its members. */
const stmt = {} as unknown as D1PreparedStatement;

describe('D1 query counters', () => {
	it('starts from zero after a reset', () => {
		resetDbStats();
		expect(dbStats()).toEqual({ queries: 0, batches: 0 });
	});

	it('counts one query per prepare and per exec, and one batch per statement', () => {
		resetDbStats();
		const { binding, calls } = fakeD1();
		const counted = d1(binding);
		counted.prepare('select 1');
		counted.prepare('select 2');
		counted.exec('pragma foreign_keys = on');
		counted.batch([stmt, stmt, stmt]);
		expect(dbStats()).toEqual({ queries: 2 + 1 + 3, batches: 1 });
		expect(calls).toEqual([
			'prepare:select 1',
			'prepare:select 2',
			'exec:pragma foreign_keys = on',
			'batch:3',
		]);
	});

	it('forwards the prepared statement and the batch result unchanged', () => {
		resetDbStats();
		const { binding } = fakeD1();
		const counted = d1(binding);
		expect(counted.prepare('select 1')).toEqual({ query: 'select 1', kind: 'prepared' });
		expect(counted.batch([stmt])).toEqual([{ kind: 'batch-result' }]);
	});

	it('passes dump and withSession through without counting them as queries', () => {
		resetDbStats();
		const { binding, calls } = fakeD1();
		const counted = d1(binding);
		void counted.dump();
		counted.withSession('first-primary');
		expect(dbStats()).toEqual({ queries: 0, batches: 0 });
		expect(calls).toEqual(['dump', 'withSession:first-primary']);
	});

	it('returns a copy, so a caller cannot move the counters', () => {
		resetDbStats();
		const snapshot = dbStats();
		snapshot.queries = 99;
		snapshot.batches = 99;
		expect(dbStats()).toEqual({ queries: 0, batches: 0 });
	});
});

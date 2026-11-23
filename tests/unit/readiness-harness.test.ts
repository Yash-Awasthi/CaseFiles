import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	evidencePathFor,
	loadChecks,
	runCheck,
	sortOutcomes,
	summarise,
	type CheckOutcome,
} from '../../scripts/lib/readiness/harness';
import type { Level, ReadinessCheck } from '../../scripts/lib/readiness/types';

async function withRoot(run: (root: string) => Promise<void> | void): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), 'readiness-'));
	try {
		await run(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function writeEvidence(root: string, id: string, body: string): void {
	mkdirSync(join(root, 'ops/readiness'), { recursive: true });
	writeFileSync(join(root, 'ops/readiness', `${id}.json`), body);
}

function probe(evaluate: ReadinessCheck['evaluate']): ReadinessCheck {
	return { id: 'probe', rows: ['1.1'], needs: 'a probe', evaluate };
}

function outcome(id: string, rows: string[], level: Level): CheckOutcome {
	return {
		id,
		rows,
		level,
		detail: id,
		problems: [],
		evidence: evidencePathFor(id),
		needs: 'a probe',
	};
}

describe('readiness harness', () => {
	it('reports missing evidence as missing', async () => {
		await withRoot((root) => {
			const result = runCheck(probe(() => ({ level: 'pass', detail: 'ok', problems: [] })), root);
			expect(result.level).toBe('missing');
			expect(result.detail).toContain('ops/readiness/probe.json');
		});
	});

	it('reports invalid JSON as a failure', async () => {
		await withRoot((root) => {
			writeEvidence(root, 'probe', '{not json');
			const result = runCheck(probe(() => ({ level: 'pass', detail: 'ok', problems: [] })), root);
			expect(result.level).toBe('fail');
			expect(result.detail).toContain('is not valid JSON');
		});
	});

	it('turns a throwing evaluate into a failure without throwing', async () => {
		await withRoot((root) => {
			writeEvidence(root, 'probe', '{}');
			const check = probe(() => {
				throw new Error('broken');
			});
			expect(() => runCheck(check, root)).not.toThrow();
			const result = runCheck(check, root);
			expect(result.level).toBe('fail');
			expect(result.detail).toContain('broken');
		});
	});

	it('passes a complete check', async () => {
		await withRoot((root) => {
			writeEvidence(root, 'probe', '{}');
			const result = runCheck(probe(() => ({ level: 'pass', detail: 'ok', problems: [] })), root);
			expect(result.level).toBe('pass');
			expect(result.problems).toEqual([]);
		});
	});

	it('coerces a pass that carries problems into a failure', async () => {
		await withRoot((root) => {
			writeEvidence(root, 'probe', '{}');
			const result = runCheck(
				probe(() => ({ level: 'pass', detail: 'forged', problems: ['forged'] })),
				root,
			);
			expect(result.level).toBe('fail');
			expect(result.problems).toEqual(['forged']);
		});
	});

	it('loads checks from a directory and ignores non-check files', async () => {
		await withRoot(async () => {
			const checks = await loadChecks('tests/unit/helpers/readiness-checks');
			expect(checks).toHaveLength(1);
			expect(checks[0]?.id).toBe('fixture');
			expect(evidencePathFor('fixture')).toBe('ops/readiness/fixture.json');
		});
	});

	it('loads only the named check when one is requested', async () => {
		const checks = await loadChecks('tests/unit/helpers/readiness-checks', 'fixture');
		expect(checks).toHaveLength(1);
		expect(checks[0]?.id).toBe('fixture');
		expect(await loadChecks('tests/unit/helpers/readiness-checks', 'missing')).toEqual([]);
	});

	it('summarises distinct rows and level counts', () => {
		const outcomes = [
			outcome('a', ['1.1'], 'pass'),
			outcome('b', ['1.1'], 'fail'),
			outcome('c', ['2.2'], 'missing'),
		];
		expect(summarise(outcomes)).toEqual({ rows: 2, pass: 1, fail: 1, missing: 1 });
		expect(sortOutcomes(outcomes).map((item) => item.id)).toEqual(['a', 'b', 'c']);
	});
});

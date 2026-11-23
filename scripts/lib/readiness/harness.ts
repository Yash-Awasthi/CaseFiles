/**
 * Readiness harness: turn the evidence committed under `ops/readiness/<id>.json`
 * into PASS / FAIL / MISSING per check.
 *
 * Evidence records a human act (a licence bought, a rehearsal run). The harness
 * only proves the record is present, complete and well-formed; a PASS never means
 * the underlying work happened, so guarded plan rows stay `[ ]`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CheckResult, ReadinessCheck } from './types';

export interface CheckOutcome extends CheckResult {
	id: string;
	rows: string[];
	needs: string;
	evidence: string;
}

interface CheckModule {
	check?: unknown;
	default?: unknown;
}

const collator = new Intl.Collator(undefined, { numeric: true });

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isCheck(value: unknown): value is ReadinessCheck {
	if (typeof value !== 'object' || value === null) return false;
	const candidate = value as { id?: unknown; evaluate?: unknown };
	return typeof candidate.id === 'string' && typeof candidate.evaluate === 'function';
}

export function evidencePathFor(id: string): string {
	return `ops/readiness/${id}.json`;
}

export function runCheck(check: ReadinessCheck, root: string, now: Date = new Date()): CheckOutcome {
	const evidence = evidencePathFor(check.id);
	const base = { id: check.id, rows: check.rows, needs: check.needs, evidence };
	const file = join(root, evidence);
	let raw: unknown;
	if (existsSync(file)) {
		try {
			raw = JSON.parse(readFileSync(file, 'utf8'));
		} catch (error) {
			const detail = `${evidence} is not valid JSON: ${message(error)}`;
			return { ...base, level: 'fail', detail, problems: [detail] };
		}
	} else if (check.optionalEvidence === true) {
		raw = undefined;
	} else {
		const detail = `no ${evidence}: ${check.needs}`;
		return { ...base, level: 'missing', detail, problems: [detail] };
	}
	let result: CheckResult;
	try {
		result = check.evaluate(raw, { root, now, evidencePath: evidence });
	} catch (error) {
		const detail = `${evidence}: ${message(error)}`;
		return { ...base, level: 'fail', detail, problems: [detail] };
	}
	const level = result.level === 'pass' && result.problems.length > 0 ? 'fail' : result.level;
	return { ...base, level, detail: result.detail, problems: result.problems };
}

export function sortOutcomes(outcomes: CheckOutcome[]): CheckOutcome[] {
	return [...outcomes].sort((a, b) => {
		const byRows = collator.compare(a.rows.join('/'), b.rows.join('/'));
		return byRows !== 0 ? byRows : collator.compare(a.id, b.id);
	});
}

export async function loadChecks(dir: string, only?: string): Promise<ReadinessCheck[]> {
	const abs = resolve(dir);
	if (!existsSync(abs)) return [];
	const wanted = only === undefined ? undefined : `${only}.ts`;
	const files = readdirSync(abs)
		.filter((name) => name.endsWith('.ts') && !name.startsWith('.') && !name.endsWith('.test.ts'))
		.filter((name) => wanted === undefined || name === wanted)
		.sort();
	const checks: ReadinessCheck[] = [];
	const seen = new Set<string>();
	for (const file of files) {
		const mod = (await import(pathToFileURL(join(abs, file)).href)) as CheckModule;
		const candidate = mod.check ?? mod.default;
		if (!isCheck(candidate)) continue;
		if (seen.has(candidate.id)) throw new Error(`duplicate readiness check id: ${candidate.id}`);
		seen.add(candidate.id);
		checks.push(candidate);
	}
	return checks.sort((a, b) => collator.compare(a.id, b.id));
}

export function summarise(outcomes: CheckOutcome[]): {
	rows: number;
	pass: number;
	fail: number;
	missing: number;
} {
	const rows = new Set<string>();
	let pass = 0;
	let fail = 0;
	let missing = 0;
	for (const outcome of outcomes) {
		for (const row of outcome.rows) rows.add(row);
		if (outcome.level === 'pass') pass += 1;
		else if (outcome.level === 'fail') fail += 1;
		else missing += 1;
	}
	return { rows: rows.size, pass, fail, missing };
}

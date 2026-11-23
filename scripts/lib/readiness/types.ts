export type Level = 'pass' | 'fail' | 'missing';

export interface CheckContext {
	root: string;
	now: Date;
	evidencePath: string;
}

export interface CheckResult {
	level: Level;
	detail: string;
	problems: string[];
}

export interface ReadinessCheck {
	/** Short id; also the evidence file stem: ops/readiness/<id>.json */
	id: string;
	/** Plan rows guarded, e.g. ['2.1']. */
	rows: string[];
	/** One line: what human input would make this pass. */
	needs: string;
	/** Absent evidence is not MISSING; evaluate(undefined) decides. */
	optionalEvidence?: boolean;
	evaluate(raw: unknown, ctx: CheckContext): CheckResult;
}

export const EVIDENCE_DIR = 'ops/readiness';

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { isContact, isPlaceholder, parseDate, text } from '../helpers';
import type { CheckContext, CheckResult, ReadinessCheck } from '../types';

const MIN_SPAN_MS = 3600000;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Trims and lowercases so "Ada Nwosu" and " ada nwosu " count as the same person. */
function normalised(value: unknown): string {
	return text(value).toLowerCase();
}

function named(value: unknown): boolean {
	return text(value) !== '' && !isPlaceholder(value);
}

function resolveUnder(root: string, relative: string): string | null {
	const base = resolve(root);
	const full = resolve(base, relative);
	const normalBase = process.platform === 'win32' ? base.toLowerCase() : base;
	const normalFull = process.platform === 'win32' ? full.toLowerCase() : full;
	if (normalFull !== normalBase && !normalFull.startsWith(`${normalBase}${sep}`)) return null;
	return full;
}

function evaluateTemplate(value: unknown, root: string, label: string, problems: string[]): void {
	const template = text(value);
	if (template === '') {
		problems.push(`${label}: commsTemplate must be a non-empty path`);
		return;
	}
	const segments = template.split(/[\\/]+/);
	if (segments.includes('..')) {
		problems.push(`${label}: commsTemplate must not contain a '..' segment`);
		return;
	}
	const full = resolveUnder(root, template);
	if (full === null) {
		problems.push(`${label}: commsTemplate must resolve under the repository root`);
		return;
	}
	try {
		if (!existsSync(full)) {
			problems.push(`${label}: commsTemplate ${template} does not exist`);
			return;
		}
		if (!statSync(full).isFile()) {
			problems.push(`${label}: commsTemplate ${template} is not a file`);
			return;
		}
		if (text(readFileSync(full, 'utf8')) === '') {
			problems.push(`${label}: commsTemplate ${template} is empty`);
		}
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		problems.push(`${label}: commsTemplate ${template} could not be read: ${detail}`);
	}
}

function evaluatePerson(
	value: unknown,
	role: 'primary' | 'escalation',
	label: string,
	problems: string[],
): Record<string, unknown> | null {
	if (!isRecord(value)) {
		problems.push(`${label}: ${role} must be an object with a name and contact`);
		return null;
	}
	if (!named(value.name)) {
		problems.push(`${label}: ${role} needs a non-placeholder name`);
	}
	if (!isContact(value.contact)) {
		problems.push(`${label}: ${role} contact must be an email or phone number`);
	}
	return value;
}

function evaluateWindow(
	window: unknown,
	index: number,
	ctx: CheckContext,
	problems: string[],
): void {
	const label = `window ${index + 1}`;
	if (!isRecord(window)) {
		problems.push(`${label}: window is not an object`);
		return;
	}
	const start = parseDate(window.start);
	const end = parseDate(window.end);
	if (start === null) problems.push(`${label}: start must be a real date`);
	if (end === null) problems.push(`${label}: end must be a real date`);
	if (start !== null && end !== null) {
		const span = end.getTime() - start.getTime();
		if (span <= 0) {
			problems.push(`${label}: end must be after start`);
		} else if (span < MIN_SPAN_MS) {
			problems.push(`${label}: window must span at least 1 hour`);
		}
	}
	const primary = evaluatePerson(window.primary, 'primary', label, problems);
	const escalation = evaluatePerson(window.escalation, 'escalation', label, problems);
	if (primary !== null && escalation !== null) {
		const primaryName = normalised(primary.name);
		const escalationName = normalised(escalation.name);
		if (primaryName !== '' && primaryName === escalationName) {
			problems.push(`${label}: escalation name must differ from primary name`);
		}
	}
	evaluateTemplate(window.commsTemplate, ctx.root, label, problems);
}

function inspect(raw: unknown, ctx: CheckContext): CheckResult {
	const problems: string[] = [];
	if (!isRecord(raw)) {
		return { level: 'fail', detail: '1 problem(s)', problems: ['evidence is not an object'] };
	}
	if (!named(raw.event)) {
		problems.push('event is missing or a placeholder');
	}
	if (!Array.isArray(raw.windows) || raw.windows.length === 0) {
		problems.push('windows must be a non-empty array');
		return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
	}
	const windows = raw.windows;
	windows.forEach((window, index) => {
		evaluateWindow(window, index, ctx, problems);
	});
	if (problems.length > 0) {
		return { level: 'fail', detail: `${problems.length} problem(s)`, problems };
	}
	const noun = windows.length === 1 ? 'event window' : 'event windows';
	return {
		level: 'pass',
		detail: `${windows.length} ${noun} with a named primary, escalation and comms template`,
		problems,
	};
}

function evaluate(raw: unknown, ctx: CheckContext): CheckResult {
	try {
		return inspect(raw, ctx);
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		return {
			level: 'fail',
			detail: '1 problem(s)',
			problems: [`could not evaluate evidence: ${detail}`],
		};
	}
}

export const check: ReadinessCheck = {
	id: 'oncall',
	rows: ['2.1'],
	needs: 'one named person per event window, an escalation contact, a comms template and the window itself',
	evaluate,
};

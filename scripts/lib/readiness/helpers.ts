/** Shared predicates for readiness checks; evidence is arbitrary JSON read from git. */

const PLACEHOLDERS = new Set([
	'',
	'tbd',
	'todo',
	'n/a',
	'na',
	'none',
	'null',
	'unknown',
	'pending',
	'placeholder',
	'someone',
	'name',
	'test',
	'example',
	'xxx',
	'changeme',
]);

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{6,}$/;

export function text(v: unknown): string {
	return typeof v === 'string' ? v.trim() : '';
}

export function isPlaceholder(v: unknown): boolean {
	return PLACEHOLDERS.has(text(v).toLowerCase());
}

export function parseDate(v: unknown): Date | null {
	if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
	if (typeof v === 'number') {
		if (!Number.isFinite(v)) return null;
		const date = new Date(v * 1000);
		return Number.isNaN(date.getTime()) ? null : date;
	}
	if (typeof v === 'string') {
		const trimmed = v.trim();
		if (trimmed === '') return null;
		const date = new Date(trimmed);
		return Number.isNaN(date.getTime()) ? null : date;
	}
	return null;
}

export function isContact(v: unknown): boolean {
	const value = text(v);
	return EMAIL.test(value) || PHONE.test(value);
}

export function duplicates(values: string[]): string[] {
	const counts = new Map<string, number>();
	for (const value of values) {
		if (value === '') continue;
		counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	const repeated: string[] = [];
	for (const [value, count] of counts) {
		if (count > 1) repeated.push(value);
	}
	return repeated.sort();
}

/**
 * Canonical answer normalization — the SINGLE source of truth shared by
 * attribution-uniqueness checks (Phase 4) and submission validation (Phase 5+).
 * Uniqueness of attribution answers is judged AFTER this normalization, so
 * "TOM", "tom", " Tom " collapse to one answer.
 *
 * Devanagari digits map to ASCII: players type on Indian keyboards and a date
 * copied from a document can arrive as १९६९. Mapping is by code point and does not
 * touch separators, so "1969-04-13" and "19690413" stay different answers — the
 * dash is part of the answer format, not noise (m5.1).
 */
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

export function normalizeAnswer(input: string): string {
	return input
		.trim()
		.toLowerCase()
		.replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)));
}

import { describe, expect, it } from 'vitest';
import {
	CHANNELS,
	audit,
	barriers,
	channelsOf,
	formatTable,
	reachability,
} from '../../src/lib/a11y/slot-reachability';

describe('per-slot accessibility audit', () => {
	it('covers every slot once, in order, with a tier and a note', () => {
		const rows = audit();
		expect(rows.map((row) => row.slot)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
		for (const row of rows) {
			expect(row.tier.length).toBeGreaterThan(0);
			expect(row.note.length).toBeGreaterThan(10);
			expect(row.channels.length).toBeGreaterThan(0);
		}
	});

	it('derives channels from the registry, the DOM slots and the drawn slots', () => {
		expect(channelsOf(1)).toContain('text');
		expect(channelsOf(2)).toContain('dom');
		expect(channelsOf(3)).toContain('image');
		expect(channelsOf(0)).toEqual([]);
		expect(channelsOf(31)).toEqual([]);
		for (const row of audit()) {
			for (const channel of row.channels) expect(CHANNELS).toContain(channel);
		}
	});

	it('names the slots with no equivalent, each with a barrier and a mitigation', () => {
		const named = barriers();
		expect(named.map((row) => row.slot)).toEqual([18, 23]);
		for (const row of named) {
			expect(row.equivalence).toBe('none');
			expect(row.barrier?.what.length).toBeGreaterThan(10);
			expect(row.barrier?.mitigation.length).toBeGreaterThan(10);
		}
	});

	it('returns null for a slot that does not exist', () => {
		expect(reachability(0)).toBeNull();
		expect(reachability(31)).toBeNull();
		expect(reachability(1)).not.toBeNull();
	});

	it('renders the documented Markdown table', () => {
		const lines = formatTable().split('\n');
		expect(lines).toHaveLength(32);
		expect(lines[0]).toBe('| Slot | Tier | Channels | Equivalent | What a screen reader gets |');
		expect(lines[1]).toBe('|---|---|---|---|---|');
		expect(lines[2]).toContain('| Q01 |');
		expect(lines[2]).toContain('`text`');
		expect(lines.some((line) => line.includes('**Barrier:** Morse over a voicemail'))).toBe(true);
		expect(lines.some((line) => line.includes('| Q18 |') && line.includes('none'))).toBe(true);
	});
});

/**
 * Per-slot accessibility audit (m4.4 / m5.1): is every clue reachable without sight?
 *
 * The plan asks to "confirm every clue is reachable by screen reader users or has an
 * equivalent". That is a per-puzzle judgement, so it lives in one table that a
 * reviewer can read top to bottom, and it is *derived* rather than remembered:
 *
 *  - **channels** come from the registry — a module that ships `voicemail.wav` has an
 *    audio channel whether or not anyone wrote it down;
 *  - **equivalence** is the judgement: `native` (the clue is text), `described` (an
 *    image or audio file is accompanied by text that carries the clue), `partial`
 *    (some of the clue needs senses) or `none`;
 *  - anything not `native` must carry a note, and anything `partial`/`none` must name
 *    the barrier and its mitigation. A test enforces that, so a new slot cannot be
 *    added without answering the question.
 *
 * Today's honest result: two slots still have no textual equivalent (Q18's Morse over
 * a voicemail, Q23's text hidden in a spectrogram). Everything else does — including
 * the six puzzles that are solved in DevTools, because a screen reader can read the
 * source just as a sighted player can.
 */
import { isValidSlot } from '../challenges/access';
import { getChallengeBySlot } from '../challenges/registry';

export const CHANNELS = ['text', 'image', 'audio', 'dom'] as const;
export type Channel = (typeof CHANNELS)[number];

export type Equivalence = 'native' | 'described' | 'partial' | 'none';

export interface SlotReachability {
	slot: number;
	tier: string;
	channels: Channel[];
	equivalence: Equivalence;
	/** What a screen reader user actually gets, in one line. */
	note: string;
	/** Present when equivalence is partial or none. */
	barrier?: { what: string; mitigation: string };
}

/** Slots whose clue is in the page source / DevTools rather than the rendered text. */
const DOM_SLOTS = new Set([2, 5, 8, 17, 21, 22, 26, 29]);

/** Slots whose evidence is a rendered drawing rather than a file. */
const DRAWN_SLOTS = new Set([3, 6, 9, 10, 11, 13, 14, 15, 16, 19, 20, 24, 25, 27, 28, 30]);

/** Evidence file kinds, by extension — the registry names are stable. */
function channelsForArtifacts(
	names: readonly string[] | ((instance: never) => readonly string[]) | undefined,
): Channel[] {
	// A module may compute its artefact names from the instance (Q26 lists files per
	// player). Those are data records, so the channel is text.
	if (typeof names === 'function') return ['text'];
	const out = new Set<Channel>();
	for (const name of names ?? []) {
		if (/\.(wav|mp3|ogg)$/i.test(name)) out.add('audio');
		else if (/\.(svg|png|jpg|jpeg|gif|webp)$/i.test(name)) out.add('image');
		else out.add('text');
	}
	return [...out];
}

/**
 * The per-slot judgement. Keys are slots; every non-`native` row states why in
 * `note`, and `partial`/`none` rows also carry the barrier and its mitigation.
 */
const JUDGEMENTS: Record<number, Pick<SlotReachability, 'equivalence' | 'note' | 'barrier'>> = {
	2: {
		equivalence: 'described',
		note: 'The suppressed evidence item is an HTML comment; a screen reader reads the source with the same click as a sighted player.',
	},
	3: {
		equivalence: 'described',
		note: 'The notebook pages are text in a styled container; the faded-ink change is described in the prompt and repeated in hint 2.',
	},
	5: {
		equivalence: 'described',
		note: 'robots.txt discovery is a text file under a crawler path — no visual step.',
	},
	6: {
		equivalence: 'described',
		note: 'The directory is an IDOR walk over numbered records; the record text is the clue.',
	},
	7: {
		equivalence: 'described',
		note: 'The plate is an image, but the figure count is stated in the prompt and the figures are numbered in the alt text.',
	},
	9: {
		equivalence: 'described',
		note: 'The archive browser is a list of filenames and contents; nothing hinges on layout.',
	},
	10: {
		equivalence: 'described',
		note: "The three marks (mole, scar through an eyebrow, hair parting) are named in hint 2, and both SVGs carry a <desc> that spells out each face's marks, so the comparison can be done from text.",
	},
	11: {
		equivalence: 'described',
		note: 'Provenance records are text; the "verified" stamp is stated in words in the record.',
	},
	12: {
		equivalence: 'native',
		note: 'Terminal is a labelled form; output is text.',
	},
	13: {
		equivalence: 'described',
		note: 'The redacted owner is text with a redaction bar; the bar is a known length stated in the prompt.',
	},
	14: {
		equivalence: 'described',
		note: 'The "before Vale" timeline is text in case order.',
	},
	15: {
		equivalence: 'native',
		note: 'The memo is a document of text.',
	},
	16: {
		equivalence: 'described',
		note: 'The altered plate is an image; the change (a missing figure) is stated in the prompt and in the alt text.',
	},
	18: {
		equivalence: 'none',
		note: 'The clue is Morse code inside an audio recording — there is no text rendering of it anywhere in the API.',
		barrier: {
			what: 'Morse over a voicemail: the tap sequence exists only as sound.',
			mitigation:
				'A spoken layer or a published text equivalent would give it away, so the fix is a second audio version read aloud with the dits/dahs spelled in words — recorded, not generated. Tracked as an asset task in docs/ASSET-RIGHTS.md.',
		},
	},
	19: {
		equivalence: 'described',
		note: 'Two records compared by their stated fields; the difference is textual.',
	},
	20: {
		equivalence: 'described',
		note: 'The notebook page is text; the faded section is described in the prompt.',
	},
	22: {
		equivalence: 'native',
		note: 'Two CSV exports: a table with headers, readable in order.',
	},
	23: {
		equivalence: 'none',
		note: 'Text is hidden above 3 kHz in a spectrogram — visible only as pixels, audible only as noise.',
		barrier: {
			what: 'The hidden line lives in a frequency band a screen reader cannot inspect and most ears cannot resolve.',
			mitigation:
				'The hint ladder states the technique, but the payload needs the image. A described waveform (text) would give the answer away directly; the honest mitigation is a second artefact that renders the same line as a slow-motion waveform split into labelled bands.',
		},
	},
	24: {
		equivalence: 'described',
		note: 'The synthesis board is a table of text cells with labels.',
	},
	25: {
		equivalence: 'described',
		note: 'One of the three sources is the photo; the other two are the PNG metadata and the paper, both text. Hint 2 names the weekday trick so the picture is not the only route.',
	},
	26: {
		equivalence: 'native',
		note: '400 personnel records as text; the search is a query, not a visual scan.',
	},
	27: {
		equivalence: 'described',
		note: 'The torn key is a shape, but the reconstructed text is what matters and it is read from the surviving cells.',
	},
	28: {
		equivalence: 'described',
		note: 'The ledger is a labelled grid of cells; each cell has an accessible name.',
	},
	29: {
		equivalence: 'native',
		note: 'Terminal text, read in order.',
	},
	30: {
		equivalence: 'described',
		note: 'The final artefact is text; the Continuity chrome is a heading and a paragraph.',
	},
};

/** Channels for a slot: derived from the registry, plus the DOM-only puzzles. */
export function channelsOf(slot: number): Channel[] {
	const module = isValidSlot(slot) ? getChallengeBySlot(slot) : null;
	if (!module) return [];
	const channels = new Set<Channel>(['text']);
	for (const channel of channelsForArtifacts(module.artifactNames)) channels.add(channel);
	if (DOM_SLOTS.has(slot)) channels.add('dom');
	if (DRAWN_SLOTS.has(slot)) channels.add('image');
	return CHANNELS.filter((c) => channels.has(c));
}

/** The audit row for one slot. */
export function reachability(slot: number): SlotReachability | null {
	const module = isValidSlot(slot) ? getChallengeBySlot(slot) : null;
	if (!module) return null;
	const judgement = JUDGEMENTS[slot] ?? {
		equivalence: 'native' as const,
		note: 'The clue is text on the page.',
	};
	return {
		slot,
		tier: module.metadata.tier,
		channels: channelsOf(slot),
		...judgement,
	};
}

/** Every slot, in order. */
export function audit(): SlotReachability[] {
	const rows: SlotReachability[] = [];
	for (let slot = 1; slot <= 30; slot += 1) {
		const row = reachability(slot);
		if (row) rows.push(row);
	}
	return rows;
}

/** Slots with no equivalent at all — the ones an accessibility review must name. */
export function barriers(): SlotReachability[] {
	return audit().filter((row) => row.equivalence === 'partial' || row.equivalence === 'none');
}

/** Markdown table used by `docs/ACCESSIBILITY-PER-SLOT.md`. */
export function formatTable(): string {
	const lines = [
		'| Slot | Tier | Channels | Equivalent | What a screen reader gets |',
		'|---|---|---|---|---|',
	];
	for (const row of audit()) {
		const channels = row.channels.map((c) => `\`${c}\``).join(', ') || '—';
		const note = row.barrier ? `**Barrier:** ${row.barrier.what}` : row.note;
		lines.push(`| Q${String(row.slot).padStart(2, '0')} | ${row.tier} | ${channels} | ${row.equivalence} | ${note} |`);
	}
	return lines.join('\n');
}

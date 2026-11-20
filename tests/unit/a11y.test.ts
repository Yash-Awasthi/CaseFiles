/**
 * Accessibility guardrails (m4.4), checked statically over the markup we ship.
 *
 * A real screen-reader pass needs a browser and a person; these tests catch the
 * mechanical regressions that make that pass impossible — an unlabelled input, an
 * image with no alt text, an audio player a keyboard cannot start, a page without a
 * language. They parse `.astro` sources rather than rendered HTML so they fail in
 * the PR that writes the mistake, not in the audit two weeks later.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

/** Every Astro file we ship — pages, layouts and components, discovered rather than listed. */
function astroFiles(dir: string, acc: string[] = []): string[] {
	for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
		const path = `${dir}/${entry.name}`;
		if (entry.isDirectory()) astroFiles(path, acc);
		else if (entry.name.endsWith('.astro')) acc.push(path);
	}
	return acc;
}
const files = astroFiles('src');

function read(path: string): string {
	return readFileSync(join(ROOT, path), 'utf8');
}

describe('accessibility guardrails', () => {
	it('every image has non-empty alt text', () => {
		const offenders: string[] = [];
		for (const path of files) {
			for (const match of read(path).matchAll(/<img\b[^>]*>/g)) {
				const tag = match[0];
				const alt = /alt=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
				if (!alt || !(alt[1] ?? alt[2])?.trim()) offenders.push(`${path}: ${tag.slice(0, 80)}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('every audio element is keyboard-controllable and not autoplaying', () => {
		const offenders: string[] = [];
		for (const path of files) {
			for (const match of read(path).matchAll(/<audio\b[^>]*>/g)) {
				const tag = match[0];
				if (!/\bcontrols\b/.test(tag)) offenders.push(`${path}: audio without controls`);
				if (/\bautoplay\b/.test(tag)) offenders.push(`${path}: audio autoplays`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('every form control has a label, aria-label, or aria-labelledby', () => {
		const offenders: string[] = [];
		for (const path of files) {
			const source = read(path);
			for (const match of source.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
				const [tag, kind, attrs] = match;
				if (kind === 'input' && /type="hidden"/.test(attrs)) continue;
				if (/aria-label(ledby)?=/.test(attrs)) continue;
				const id = /id="([^"]+)"/.exec(attrs)?.[1];
				const labelled = id !== undefined && new RegExp(`<label[^>]*for="${id}"`).test(source);
				// A label wrapping the control is equally valid HTML, and the pattern most
				// of these forms use.
				const index = match.index ?? 0;
				const open = source.lastIndexOf('<label', index);
				const wrapped = open !== -1 && source.indexOf('</label>', open) > index && source.indexOf('>', open) < index;
				if (!labelled && !wrapped) offenders.push(`${path}: ${tag.slice(0, 90)}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('the document declares a language and a title', () => {
		const layout = read('src/layouts/Layout.astro');
		expect(layout).toMatch(/<html lang="[a-z]{2}(-[A-Z]{2})?"/);
		expect(layout).toMatch(/<title>/);
		expect(layout).toMatch(/name="viewport"/);
	});

	it('keeps body text above WCAG AA contrast on every surface it uses', () => {
		// Contrast against the darkest and the lightest surface the player text sits on.
		const luminance = (hex: string) => {
			const channel = (i: number) => {
				const v = parseInt(hex.slice(i, i + 2), 16) / 255;
				return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
			};
			return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
		};
		const ratio = (a: string, b: string) => {
			const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
			return (hi + 0.05) / (lo + 0.05);
		};

		const css = read('src/styles/global.css');
		const token = (name: string) => /--([a-z-]+):\s*(#[0-9a-f]{6})/i.exec(css.match(new RegExp(`--${name}:\\s*#[0-9a-f]{6}`, 'i'))?.[0] ?? '')?.[2] ?? '';
		for (const name of ['text-muted', 'text-dim', 'accent']) {
			const colour = token(name);
			expect(colour, `--${name} must be a hex colour`).toMatch(/^#[0-9a-f]{6}$/i);
			for (const surface of ['#0a0a0a', '#222438']) {
				expect(ratio(colour, surface), `--${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('uses no text colour below AA on player pages', () => {
		// `text-neutral-500/600` are 4.18:1 and 2.53:1 on near-black — below AA at any
		// size. The design keeps hierarchy through weight, tracking and size instead.
		const offenders: string[] = [];
		for (const path of files.filter((f) => f.startsWith('src/components') || f.startsWith('src/pages/[event]') || f.startsWith('src/layouts'))) {
			const source = read(path);
			// Two of the components are deliberately light "paper" documents; dark text on
			// paper is high contrast, not a failure.
			const paperDocument = /background:\s*#[def]/i.test(source) || /bg-\[#[def][0-9a-f]{5}\]/i.test(source);
			for (const match of source.matchAll(/class="([^"]*)"/g)) {
				const dark = /text-neutral-(500|600|700|800)/.exec(match[1]);
				if (dark && !(paperDocument && /text-neutral-(600|700|800)/.test(dark[0]))) {
					offenders.push(`${path}: ${match[1].slice(0, 80)}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	it('keeps a focus indicator: no outline-none without a focus-visible substitute', () => {
		const offenders: string[] = [];
		for (const path of files) {
			for (const match of read(path).matchAll(/class="([^"]*)"/g)) {
				const classes = match[1];
				if (!classes.includes('outline-none')) continue;
				const hasRing = /focus-visible:|focus:border|focus:ring|focus:bg/.test(classes);
				if (!hasRing) offenders.push(`${path}: ${classes.slice(0, 100)}`);
			}
		}
		expect(offenders).toEqual([]);
	});
});

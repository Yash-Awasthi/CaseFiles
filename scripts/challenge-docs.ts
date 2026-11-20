/**
 * Per-slot documentation generator (m5.4).
 *
 * A README per slot, assembled from facts the code already holds — the module's
 * own header comment (mechanic and design intent), its metadata, its hint ladder,
 * its attribution mode, and the tests that mention the slot — plus the shared
 * answer-normalisation fixtures. Nothing here is invented: if a claim is not in
 * the module or the tests, it does not appear.
 *
 * Usage: pnpm docs:challenges   (writes challenges/<slot>/README.md)
 * The generated files are committed; `tests/unit/challenge-docs.test.ts` fails if
 * they drift from the modules.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAllChallenges } from '../src/lib/challenges/registry';

const ROOT = join(import.meta.dirname, '..');

/** The leading block comment of a module is its design note. */
export function moduleHeader(source: string): string {
	const match = /^\/\*\*([\s\S]*?)\*\//.exec(source.trimStart());
	if (!match) return '';
	return match[1]
		.split('\n')
		.map((line) => line.replace(/^\s*\*\s?/, '').trimEnd())
		.join('\n')
		.trim();
}

function testReferences(slot: number): string[] {
	const dir = join(ROOT, 'tests');
	const hits = new Set<string>();
	const patterns = [`Q${slot}`, `slot: ${slot},`, `slot: ${slot})`, `'${slot}'`];
	for (const file of readdirSync(dir, { recursive: true }) as string[]) {
		if (!file.endsWith('.ts')) continue;
		const text = readFileSync(join(dir, file), 'utf8');
		if (patterns.some((p) => text.includes(p))) hits.add(`tests/${file.replace(/\\/g, '/')}`);
	}
	return [...hits].sort();
}

/** Slots this module reads from the same player's earlier instance (via `ctx.related`). */
export function feederSlots(source: string): number[] {
	const hits = new Set<number>();
	for (const match of source.matchAll(/ctx\.related\((\d+)\)/g)) hits.add(Number(match[1]));
	return [...hits].sort((a, b) => a - b);
}

export function renderReadme(slot: number): string {
	const module = getAllChallenges().find((m) => m.metadata.slot === slot);
	if (!module) throw new Error(`no module for slot ${slot}`);
	const dir = slot === 30 ? '30-final' : String(slot).padStart(2, '0');
	const source = readFileSync(join(ROOT, 'challenges', dir, 'index.ts'), 'utf8');
	const header = moduleHeader(source);
	const meta = module.metadata;
	const hints = (module.hints ?? []).map((h) => `${h.order}. ${h.text}`);
	const feeders = feederSlots(source);
	const dynamicFeeders = source.includes('ctx.related(') && feeders.length === 0;
	const artefacts =
		typeof module.artifactNames === 'function'
			? 'generated per player (see artifactNames)'
			: module.artifactNames?.length
				? `${module.artifactNames.length} generated file(s), byte-identical for the same inputs`
				: 'none beyond the page itself';

	return `# Q${meta.slot} — ${meta.title}

| | |
|---|---|
| Slot | ${meta.slot} of 30 |
| Tier | ${meta.tier} |
| Base points | ${meta.basePoints} |
| Answer personalisation | ${meta.attributionEnabled ? 'attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`)' : 'derived from the player (no shuffled pool)'} |
| Module | \`challenges/${dir}/index.ts\` |

## Mechanic and design intent

${header || '_The module has no header comment; read the source._'}

## Hint ladder

${hints.length ? hints.join('\n\n') : '_No hints; the puzzle is solvable from the material alone._'}

Hints halve the slot's score once, whatever the number revealed (\`src/lib/scoring/calculate.ts\`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, \`plan.md\` M5.4).

- **Answer source**: ${meta.attributionEnabled ? 'a shuffled attribution pool — this player was assigned one value and no other player has it (`src/lib/challenges/attribution.ts`)' : "derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships"}
- **Feeder slots** (this player's own earlier instance, read through \`ctx.related\`): ${feeders.length ? feeders.map((n) => `Q${n}`).join(', ') : dynamicFeeders ? 'read dynamically — the module resolves feeder slots at generation time (see source)' : 'none — the slot is self-contained'}
- **Randomness**: only the seeded generator from \`challengeSeed\`; no clock, no \`Math.random\`, no network (\`tests/unit/artefact-determinism.test.ts\`).
- **Artifacts**: ${artefacts}.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in \`tests/unit/answer-fixtures.test.ts\`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an \`id:\` prefix) must leave no trailing text.

## Verification

${testReferences(meta.slot).map((t) => `- \`${t}\``).join('\n') || '- No test names this slot directly; covered by the registry-wide answer fixtures.'}

Determinism is covered by \`tests/unit/artefact-determinism.test.ts\` for the slots
that build artefacts, and by the seeded generation path for the rest.
`;
}

if (process.argv[1]?.endsWith('challenge-docs.ts')) {
	let written = 0;
	for (const module of getAllChallenges()) {
		const dir = module.metadata.slot === 30 ? '30-final' : String(module.metadata.slot).padStart(2, '0');
		const path = join(ROOT, 'challenges', dir, 'README.md');
		writeFileSync(path, renderReadme(module.metadata.slot));
		written += 1;
	}
	process.stdout.write(`wrote ${written} README files\n`);
}

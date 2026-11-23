# Q27 — Stop Looking for People

| | |
|---|---|
| Slot | 27 of 30 |
| Tier | hard |
| Base points | 450 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/27/index.ts` |

## Mechanic and design intent

Q27 — Stop Looking for People

Mira's notebook v3: the final page. One sentence is legible. The Bureau's scanner
kept what the ink lost: invisible characters threaded through that sentence carry
her last words. Four zero-width characters each stand for two bits (most
significant first, four per ASCII byte); which stands for which is personal. A
fifth, U+FEFF, is scanner noise and carries nothing.

Her last words name a folio of the Ledger. The folio is the answer, unique per
player (attribution-enabled), and is where Q28 opens.

Personalized: the symbol-to-bits mapping, noise positions and the folio.
Q29 contribution: the hidden text ends with ROLES REMAIN, one doctrine line.
Mutable: v3 of Mira's notebook (v1 at Q3, v2 at Q20).

## Hint ladder

1. The surviving sentence is longer than it looks. Paste it into anything that shows code points, and count how many different invisible characters there are and how often each appears.

2. One invisible character is scanner noise. The other four are digits in base four; there are only 24 ways to assign them, and only one turns every group of four into printable ASCII.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: a shuffled attribution pool — this player was assigned one value and no other player has it (`src/lib/challenges/attribution.ts`)
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: none beyond the page itself.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/continuity.test.ts`
- `tests/unit/q27.test.ts`
- `tests/unit/readiness-source-assets.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

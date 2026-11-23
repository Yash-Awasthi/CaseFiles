# Q25 — Three Sources

| | |
|---|---|
| Slot | 25 of 30 |
| Tier | hard |
| Base points | 350 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/25/index.ts` |

## Mechanic and design intent

Q25 — Three Sources

An old photograph from the Bureau's suppressed annex shows "D. REYES" decades
before the 2015 Daniel could exist. No source prints the date. The newspaper in
the picture shows its issue number and weekday, with a thumb over the hundreds
digit; its masthead says it has numbered every day except Sunday since 3 January
1870. The negative sleeve (compressed zTXt, invisible to `strings`) gives month and
year, which picks the one hidden digit that fits. The print stock bounds the year.
The scan's Creation Time (2008) is a trap. This breaks Q24's conviction.

Artifact (served by /{event}/evidence/25/annex-photograph-114.png): grayscale PNG
drawn pixel by pixel, with tEXt and zTXt metadata readable by exiftool.
Personalized: the date (1968–1971, inside Cycle 3), grain and layout from ctx.rng.
Answer: YYYY-MM-DD. It exists only as an issue number in the pixels.

Q29 contribution: the print's reverse carries the stamp TC-III-W (Cycle 3, Witness).
Mutable: no

## Hint ladder

1. The paper in the picture never prints a date, only how it counts itself. Not every metadata chunk in a PNG is plain text.

2. Count publishing days from the masthead date, skipping Sundays. Try each digit under the thumb; only one lands in the month the negative sleeve gives, on the weekday printed beside it.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: 1 generated file(s), byte-identical for the same inputs.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/q25.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/unit/slot-a11y.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

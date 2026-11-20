# Q14 — Before Vale

| | |
|---|---|
| Slot | 14 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/14/index.ts` |

## Mechanic and design intent

Q14 — Before Vale

Vale's own acquisition ledger records Lot 47 in his private shorthand: every
digit shifted by an amount he never wrote down, with letters interleaved.
Trying every shift, exactly one gives a real date, and it predates Vale's birth.
Personalized: date (8) and shift (1-9) via RNG; every pair decodes uniquely
(checked in tests).

Q29 contribution: the interleaved letters spell RECORDS, one doctrine noun.
Mutable: no

## Hint ladder

1. Only the digits carry the date. Vale shifted them all by the same amount; there are only ten amounts to try, and only one gives a real calendar date from before he was born.

2. Drop the letters (they spell a word; keep it for later). Subtract the same number from every digit, wrapping 0 back to 9, then put hyphens after the year and the month.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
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

- `tests/unit/q14.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

# Q20 — Mira Remembered Too

| | |
|---|---|
| Slot | 20 of 30 |
| Tier | hard |
| Base points | 250 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/20/index.ts` |

## Mechanic and design intent

Q20 — Mira Remembered Too

A sealed page of Mira's notebook describes evidence changing between visits and
ends in a symbol cipher: the name she gave the phenomenon. Her key strip was torn
after M, so half the alphabet is missing; the rest falls out of the word shapes
(repeated symbols always hide the same letter). Fixed answer: IT CHANGES WHEN
OBSERVED.

Personalized: the symbol assigned to each letter is shuffled per participant.
Q29 contribution: a second enciphered word in the margin decodes to PEOPLE,
  one doctrine noun.
Mutable: v2 of Q3's notebook (v3 appears at Q27).

## Hint ladder

1. Half the key survived. Decode every symbol you can, then treat the gaps as word shapes: the same missing symbol always hides the same letter.

2. With A to M filled in, the line reads I_ CHA_GE_ _HE_ _B_E__ED. Mira was writing about evidence that behaves differently when someone looks at it.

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

- `tests/unit/q20.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/workers/practice.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

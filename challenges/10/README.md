# Q10 — The Sitter

| | |
|---|---|
| Slot | 10 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/10/index.ts` |

## Mechanic and design intent

Q10 — The Sitter

Doll #6 (Lot 47, VALE-M-1882-047) is compared against the six photographs that
survive from the 1978 Pembridge missing-persons register. Three marks painted on
the doll (a mole, a scar through one eyebrow, the side of the hair parting) match
exactly one photograph; each other photograph differs in exactly one mark.

Artifacts (served by /{event}/evidence/10/{name}):
  doll.svg     — Mira's April 2015 catalogue photograph of the doll
  register.svg — the six 1978 register photographs with their file numbers
Personalized: marks, lineup order, looks and file numbers all come from ctx.rng.
Answer: the matching file number (MP-78-NNNN). It appears only as one of six
labels in the register image, never in page text.

Q29 contribution: the register skips entry 071 (the case number) with no annotation.
Mutable: no

## Hint ladder

1. Hair colour, face shape and skin tone vary between photographs, and the doll is porcelain. Look for marks a maker would only paint if copying a real face.

2. There are three marks: a mole, a pale scar through one eyebrow, and which side the hair is parted. Five photographs differ from the doll in exactly one of them.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: 2 generated file(s), byte-identical for the same inputs.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/continuity.test.ts`
- `tests/unit/q10.test.ts`
- `tests/unit/q28.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/unit/slot-a11y.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

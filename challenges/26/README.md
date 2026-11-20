# Q26 — Daniel Reyes, Again

| | |
|---|---|
| Slot | 26 of 30 |
| Tier | hard |
| Base points | 400 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/26/index.ts` |

## Mechanic and design intent

Q26 — Daniel Reyes, Again

The Bureau personnel archive is numbered P-0001 to P-0400 in order of engagement.
Its search index only shows the 2015 Reyes file, but every file can be opened by
number. Enumerating them turns up six more "REYES, DANIEL" files. Three (1952, 1971,
1994, one per cycle) carry the 2015 man's handwriting, written down by each era's
examiner in a different convention (slope from the horizontal, radians, width over
height). The other three are ordinary namesakes whose metrics differ once converted.
Near-miss names are decoys too. "Daniel Reyes" is not a person. It's a role.

Artifacts (served by /{event}/evidence/26/{name}): index.txt and P-NNNN.txt.
Personalized: the Reyes, namesake and decoy file positions from ctx.rng.
Answer: the four role files; order and separators do not matter.

Q29 contribution: none
Mutable: no

## Hint ladder

1. Every file opens by its number, indexed or not. More than one man in the archive is called Daniel Reyes; the role is in the hand, not the name.

2. Each era's examiner wrote handwriting differently: slope from the horizontal is 90° minus the stroke angle, radians convert to degrees, width/height is the inverse ratio. Keep only files that match the 2015 file on all three measures.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: generated per player (see artifactNames).

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/e2e/caching.spec.ts`
- `tests/unit/artefact-determinism.test.ts`
- `tests/unit/instance-cache.test.ts`
- `tests/unit/q26.test.ts`
- `tests/unit/q28.test.ts`
- `tests/unit/slot-a11y.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

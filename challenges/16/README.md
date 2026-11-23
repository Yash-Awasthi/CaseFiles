# Q16 — There Were Six

| | |
|---|---|
| Slot | 16 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/16/index.ts` |

## Mechanic and design intent

Q16 — There Were Six

The photograph from Q7 is revisited — and has changed. It now shows six
figures where seven existed before, and the EXIF timestamp has been altered.
Attribution-enabled: each participant's altered timestamp is unique, making
copied answers detectable.

Q29 contribution: none (the mutation itself is the observable anomaly —
  participants noting "this changed" is the experience, not a secondary clue)
Mutable: v2 (altered from Q7 v1) — the definitive change is registered here.

## Hint ladder

1. Compare it with the photograph you downloaded at Q7. Count the people.

2. Open the file as text. The XMP block still claims 2008 in two places, but its DateTimeOriginal no longer agrees. Submit that value.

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

- `tests/unit/q16.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/workers/preflight.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

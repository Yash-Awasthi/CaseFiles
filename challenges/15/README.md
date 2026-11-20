# Q15 — Daniel's Explanation

| | |
|---|---|
| Slot | 15 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/15/index.ts` |

## Mechanic and design intent

Q15 — Daniel's Explanation

Daniel provides a memo explaining the impossible date anomaly from Q14.
He edited it in place on the server; his editor (named only in an X-Editor
response header) left the overwritten draft at /case/memo/daniel-reyes.bak. The
draft contradicts the published version: it dates his first meeting with Vale to 2001,
not "late 2013". The meeting date in the draft is the answer.

Attribution-enabled: each participant's draft names a different day of 2001, so a
shared answer identifies its owner. The year stays 2001 for Q24.

Q29 contribution: none (mutation to Q19 is the continuity marker)
Mutable: v1 here (draft in the .bak copy) — filename returns at Q19 with
  content changed (no comment, different sentence).

## Hint ladder

1. The page source is clean this time. Look at what the server says about how the file was written.

2. Editors that save over a file often keep the old copy beside it under a predictable name. Try the memo URL with the usual backup suffixes.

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
- `tests/unit/q15.test.ts`
- `tests/workers/preflight.test.ts`
- `tests/workers/wrap.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

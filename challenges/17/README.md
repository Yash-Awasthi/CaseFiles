# Q17 — The Dead Website

| | |
|---|---|
| Slot | 17 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/17/index.ts` |

## Mechanic and design intent

Q17 — The Dead Website

The Vale collection archive website is marked "defunct." But checking the
HTTP response headers reveals a Last-Modified date well after Mira's 2015
disappearance — someone is still maintaining it.

Attribution-enabled: each participant's Last-Modified date is a unique day in
2018–2019, so a shared answer identifies its owner.

Q29 contribution: none
Mutable: v2 of Q9's archive site — the site was "defunct" at Q9, now updated.

## Hint ladder

1. Whoever keeps the site alive also set its Last-Modified header to agree with the banner. Servers fingerprint files in more than one header.

2. An nginx ETag is two hex numbers joined by a dash: the file's modification time in Unix seconds, then its size in bytes.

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

- `tests/unit/q17.test.ts`
- `tests/workers/preflight.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

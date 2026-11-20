# Q24 — Case Closed

| | |
|---|---|
| Slot | 24 of 30 |
| Tier | hard |
| Base points | 300 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/24/index.ts` |

## Mechanic and design intent

Q24 — Case Closed

All evidence threads converge: motive (protecting the 2001 connection),
means (elevated access, Q21), opportunity (Q22 alibi broken), and Mira's
named fear (Q23). The participant synthesizes and closes the case — wrongly,
as Q25–27 will reveal. Peak false resolution.

The board quotes this player's own Q15, Q22 and Q23 answers, but one of them is
silently miscopied (records change). The Bureau will not file a board that
misquotes its evidence, so the filing needs the name and that exhibit's true value.
Answer: DANIEL REYES / <true value>, personal to each player.

Q29 contribution: none
Mutable: no

## Hint ladder

1. The board was typed from your notes, not from the evidence. Reopen Q15, Q22 and Q23 and check every quoted value against the source itself.

2. Exactly one of the meeting date, the room and the box number differs from its evidence. File the full name and that exhibit's true value.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): read dynamically — the module resolves feeder slots at generation time (see source)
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
- `tests/unit/q24.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

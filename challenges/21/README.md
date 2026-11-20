# Q21 — Access Granted

| | |
|---|---|
| Slot | 21 of 30 |
| Tier | hard |
| Base points | 250 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/21/index.ts` |

## Mechanic and design intent

Q21 — Access Granted

The pattern of changing evidence motivates pivoting to access logs — harder
to alter. A SQL injection on a different endpoint (the audit log table, not
linked from the main UI) surfaces Daniel's elevated access timestamp, proving
he had administrative reach during the critical window.
Fixed answer: 2015-10-03 02:41

Q29 contribution: none
Mutable: no

## Hint ladder

1. Same technique as Q8, different table. The audit log is not linked from the main UI but the endpoint still accepts unsanitized input.

2. The audit table isn't in the primary namespace — try injecting ' UNION SELECT * FROM audit_log WHERE user='daniel.reyes' -- to surface it.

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

- `tests/unit/q21.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

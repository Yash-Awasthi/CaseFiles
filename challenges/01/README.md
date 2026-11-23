# Q1 — The Assignment

| | |
|---|---|
| Slot | 1 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/01/index.ts` |

## Mechanic and design intent

Q1 — The Assignment

The participant's first contact with CASE 71-C. They receive a cold-case
reassignment memo from Blackwood Investigative Bureau addressed to them by
an operational designation. Confirming that designation activates casebook
access and unlocks Q2.

Design intent: the designation (codename) surfaces naturally in the memo's
TO: field — the address the document is written to — not as an explicit
puzzle prompt. The confirmation form asks them to "confirm their designation
to accept the assignment," which reads as a system requirement rather than a
CTF instruction. Participants who read carefully notice it immediately;
those who don't can request a hint.

The designation is reproduced deterministically at Q30 from the same formula.
No separate storage is required. Do NOT modify getCodename() without updating
Q30 as well.

Q29 contribution: none
Mutable: no
attributionEnabled: false — codenames are deterministic by roll number,
  not assigned from a shuffled pool, so the attribution system is not used.

## Hint ladder

1. Your designation appears in the memo header — in the field the document is addressed to.

2. The TO: line of the assignment memo contains your operational designation. Enter it to confirm and proceed.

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

- `tests/e2e/caching.spec.ts`
- `tests/e2e/challenge-play.spec.ts`
- `tests/e2e/challenge.spec.ts`
- `tests/unit/calibration.test.ts`
- `tests/unit/challenge-page-context.test.ts`
- `tests/unit/challenge-registry.test.ts`
- `tests/unit/continuity.test.ts`
- `tests/unit/db-dump.test.ts`
- `tests/unit/q10.test.ts`
- `tests/unit/q12.test.ts`
- `tests/unit/q14.test.ts`
- `tests/unit/q15.test.ts`
- `tests/unit/q17.test.ts`
- `tests/unit/q18.test.ts`
- `tests/unit/q19.test.ts`
- `tests/unit/q28.test.ts`
- `tests/unit/q30.test.ts`
- `tests/unit/readiness-a11y-walk.test.ts`
- `tests/unit/readiness-rehearsal.test.ts`
- `tests/unit/readiness-voices.test.ts`
- `tests/unit/slot-a11y.test.ts`
- `tests/unit/slot-reachability.test.ts`
- `tests/workers/multi-event.test.ts`
- `tests/workers/patterns.test.ts`
- `tests/workers/practice.test.ts`
- `tests/workers/retention.test.ts`
- `tests/workers/submission.test.ts`
- `tests/workers/submit-nojs.test.ts`
- `tests/workers/wrap.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

# Q2 — Eleven Years Cold

| | |
|---|---|
| Slot | 2 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/02/index.ts` |

## Mechanic and design intent

Q2 — Eleven Years Cold

The participant receives Mira Castellan's official disappearance case file.
The file is complete in appearance — professional, institutional, archived.
But the evidence inventory is subtly flagged as potentially incomplete, and
one evidence item (Mira's private notebook) has been suppressed from the
rendered display.

Technique: HTML/page-source inspection (beginner-level).
A system-generated reconciliation comment in the delivered HTML references
the suppressed evidence item by its accession number. The participant
inspects the page source, finds the comment, and submits the accession
number to unlock Q3 (the notebook itself).

The hidden comment exists for an in-world reason: Blackwood's archive
software auto-generates a reconciliation note whenever a record is
suppressed from view. It does not strip these notes from delivered HTML.
This is a realistic representation of institutional software behavior.

Narrative purpose: humanize Mira, establish known facts of her
disappearance, introduce the first discrepancy between visible records and
underlying records, and give the participant a concrete reason to access
her private notebook in Q3.

Q29 contribution: none
Mutable: no
Personalized: no (answer is the same for all participants; token varies for
  anti-cheat parity but does not affect solving)

Answer: EVD-71C-017  (case-insensitive; the private notebook accession ref)

## Hint ladder

1. The evidence inventory is flagged as incomplete. Check what is in the source of this page that is not visible in the rendered record.

2. Archive software sometimes leaves reconciliation notes in generated HTML. Use View Source or browser DevTools to read the full page markup.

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
- `tests/unit/artefact-determinism.test.ts`
- `tests/unit/calibration.test.ts`
- `tests/unit/challenge-page-context.test.ts`
- `tests/unit/continuity.test.ts`
- `tests/unit/instance-cache.test.ts`
- `tests/unit/practice.test.ts`
- `tests/unit/q20.test.ts`
- `tests/unit/q22.test.ts`
- `tests/unit/q23.test.ts`
- `tests/unit/q24.test.ts`
- `tests/unit/q25.test.ts`
- `tests/unit/q26.test.ts`
- `tests/unit/q27.test.ts`
- `tests/unit/q28.test.ts`
- `tests/unit/q29.test.ts`
- `tests/unit/q30.test.ts`
- `tests/unit/readiness-a11y-walk.test.ts`
- `tests/unit/readiness-voices.test.ts`
- `tests/unit/slot-a11y.test.ts`
- `tests/workers/patterns.test.ts`
- `tests/workers/practice.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

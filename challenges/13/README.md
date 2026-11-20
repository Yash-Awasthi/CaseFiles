# Q13 — The Redacted Owner

| | |
|---|---|
| Slot | 13 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/13/index.ts` |

## Mechanic and design intent

Q13 — The Redacted Owner

Daniel's archive contains a PDF with a black rectangle "redacting" an owner
name — but the underlying text layer was never removed, only covered. Raw text
extraction recovers the name. Fixed answer: EDGAR HOLT.

Q29 contribution: none
Mutable: no

## Hint ladder

1. Redaction boxes don't always remove the text underneath — sometimes they only hide it visually.

2. Try extracting the raw text layer from the PDF. Tools like pdftotext or copy-paste from a PDF reader will pass through visually covered text.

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

- `tests/unit/q13.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

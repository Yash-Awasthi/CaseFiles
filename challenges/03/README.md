# Q3 — The Last Notebook

| | |
|---|---|
| Slot | 3 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/03/index.ts` |

## Mechanic and design intent

Q3 — The Last Notebook

The participant receives Mira Castellan's private notebook as a scanned
evidence item (EVD-71C-017, the reference they recovered in Q2).

The notebook scan is rendered as an inline SVG in the page: most of the
text is visible at normal contrast, but the address Mira wrote near the
bottom is in extremely faded ink — barely distinguishable from the paper.

Technique: forensic image inspection.
Two valid solving paths (both use browser DevTools):
  1. Apply a CSS contrast filter to the SVG element:
       filter: contrast(10)
     — makes the faded ink legible.
  2. Inspect the SVG DOM elements directly in the Elements panel:
       the address text nodes are readable as-is.

This technique is meaningfully different from Q2 (HTML comment / View Source).
Q2 required finding hidden markup in the page source; Q3 requires visual
forensic manipulation or DOM inspection of a rendered artifact.

Personalization: Yes — one of 16 address variants via participant RNG.
Each participant's address appears embedded in their SVG rendering;
answers from other participants' pages are useless here.

Mutable: Yes.
  v1 (Q3): first page — address only, early investigative notes.
  v2 (Q20): late page — describes evidence-change phenomenon.
  v3 (Q27): final page — cipher line, Mira's conclusion.

Q29 contribution: "THE" is underlined everywhere it appears in the visible
notebook text. Participants who pay attention may notice the pattern;
it becomes significant at Q29. Do NOT expose this connection in Q3 copy.

Answer: full address string, e.g. "14 Ashwick Road, Pembridge"
  Accepted with or without the comma (normalized, case-insensitive).

## Hint ladder

1. The notebook scan contains text that is present but not clearly visible — look at the lower section of the page near where Mira left instructions.

2. Open browser DevTools and adjust the CSS filter on the scan element. Try: filter: contrast(10). Alternatively, inspect the SVG elements directly in the DOM.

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

- `tests/unit/challenge-page-context.test.ts`
- `tests/unit/practice.test.ts`
- `tests/unit/q30.test.ts`
- `tests/unit/readiness-calibration.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/unit/session-token.test.ts`
- `tests/workers/admin-ops.test.ts`
- `tests/workers/admin.test.ts`
- `tests/workers/auth.test.ts`
- `tests/workers/patterns.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

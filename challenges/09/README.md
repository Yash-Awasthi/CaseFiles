# Q9 — The Catalogue

| | |
|---|---|
| Slot | 9 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/09/index.ts` |

## Mechanic and design intent

Q9 — The Catalogue

The participant accesses the full Vale estate archive after uncovering
Lot 47's anomaly in Q8. The archive is presented as a downloaded ZIP
file browser. A checksum / file-size mismatch in the manifest points
to the doll-and-figures inventory CSV, which contains a suppressed
Lot 47 record not reflected in the manifest's stated byte count. The
hidden record's catalogue reference is the answer, establishing the
Doll #6 lead that Q10 pursues through visual comparison.

Answer: VALE-M-1882-047 — canonical, shared for all participants.
  Format: VALE (estate) · M (Marrow origin) · 1882 (commission year,
  Marrow era, well before Silas Vale's birth in the 1940s) · 047 (lot).

Personalization: downloadRef (BIB-VALE-XXXX) varies per participant.
Attribution: disabled — shared canonical answer, minor anti-cheat via
  download reference only. Making the catalogue ID vary would break the
  causal chain to Q10, which references a single specific doll record.
Q29 contribution: none (Story Bible §17 anomaly table — Q9 not listed).
Mutable: no. The Vale archive website referenced in Q17 (Dead Website)
  is a separate entity; this challenge's archive is a point-in-time download.

## Hint ladder

1. Not every file in the archive matches what the manifest records. One inventory file is larger than stated — the difference suggests something was appended after the manifest was generated.

2. The doll-and-figures inventory CSV is 449 bytes larger than the manifest claims. The extra content is a suppressed record for Lot 47. Its catalogue reference is what you need.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: 7 generated file(s), byte-identical for the same inputs.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/asset-pipeline.test.ts`
- `tests/unit/q09.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

# Q7 — The Seventh Figure

| | |
|---|---|
| Slot | 7 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/07/index.ts` |

## Mechanic and design intent

Q7 — The Seventh Figure

A historical estate photograph from the Vale collection. The printed caption
claims six figures; the photograph contains seven. EXIF inspection reveals
that the image's true location (GPSAreaInformation) is SOVEREIGN AUCTION
HOUSE — not the stated Pembridge Municipal Archive.

Personalized: photoRef (VE-XXXX) and exifDate vary per participant.
Answer is canonical (shared): SOVEREIGN AUCTION HOUSE.

Mutable: returns at Q16 with one fewer figure and an altered EXIF timestamp.
The Q7 public interface is designed so that Q16's module can re-use the same
[slot].astro rendering branch by emitting figureCount: 6 + a new exifDate.

Q29 contribution: none.
Story Bible §20 definitively marks Q7 as having no Q29 anomaly. The Q29
anomaly table (§17) lists exactly ten sources; Q7 is not among them.

## Hint ladder

1. The caption and the image do not agree — count the figures, then examine the embedded metadata.

2. Image files carry embedded technical records beyond what is displayed. Look at the EXIF fields — particularly the GPS area information.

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

- `tests/unit/asset-pipeline.test.ts`
- `tests/unit/assets-pipeline.test.ts`
- `tests/unit/attribution-preflight.test.ts`
- `tests/unit/challenge-progression.test.ts`
- `tests/unit/q07.test.ts`
- `tests/unit/readiness-source-assets.test.ts`
- `tests/workers/sse.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

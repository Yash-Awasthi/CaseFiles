# Q8 — Lot 47

| | |
|---|---|
| Slot | 8 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/08/index.ts` |

## Mechanic and design intent

Q8 — Lot 47

The participant arrives from Q7's auction-house EXIF lead and searches the
Sovereign Auction House legacy catalogue for the Vale estate sale. A normal
search hides Lot 47. A beginner SQL injection surfaces it — revealing an
origin phrase that predates Silas Vale's birth.

Attribution-enabled: each participant's Lot 47 origin phrase is unique (drawn
from a pool of 266 = 19 years × 14 descriptions, all Marrow-era). This makes
copied answers detectable without changing what the participant discovers or
how they discover it.

Personalization: catalogueRef (SAH-VALE-XXXX) varies per participant.
Answer: participant's attributed originPhrase (shared answer space is the pool).

Mutable: no.
Q29 contribution: none (Story Bible §20 table; §17 anomaly list).

## Hint ladder

1. Search boxes that talk directly to a database sometimes trust your input more than they should. Try including SQL syntax in the lot number field.

2. A single quote in the search field reveals the underlying query structure. Injecting ' OR lot_id=47 -- bypasses the listing filter and surfaces the suppressed record.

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

- `tests/unit/q08.test.ts`
- `tests/workers/preflight.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

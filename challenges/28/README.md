# Q28 — The Ledger

| | |
|---|---|
| Slot | 28 of 30 |
| Tier | hard |
| Base points | 500 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/28/index.ts` |

## Mechanic and design intent

Q28 — The Ledger

Following "follow the names", the investigator opens the Ledger at the folio Mira
left in Q27 (the player's own Q27 answer; any other folio is refused). It tracks
the same five roles through every cycle since 1871. Most cells are blank, and the
Ledger only says how many rows reconcile, never which.
The Ledger only prints the current row once the earlier rows are rebuilt from
names found across the case — two of them this player's own answers (their Q10
register file and their Q11 suppressed owner), one their own codename.

The rebuilt table reveals Cycle 6, whose open role carries a reference in the
same TC-<cycle>-<role> format as the stamp on Q25's photograph. That reference
is the answer (attribution-enabled: unique per player).

Validation of the table happens in POST /{event}/ledger; this module only holds
the expected cells. Cells compare case- and punctuation-insensitively.
Q29 contribution: the Ledger's unsigned marginal doctrine, with its nouns burned out.
Mutable: fills the gap left in Q11's provenance chain.

## Hint ladder

1. Mira told you where the Ledger opens. Every blank is a name you have already met, in a registry, a heritage page, a redaction, your own earlier answers, the person who reported Mira missing, and a stamp read by its role code.

2. TC-III-W on the 1960s photograph means Cycle 3, Witness: the man labelled on its reverse. Mira was both Subject and Investigator of her cycle. A Successor is whoever inherits the file next.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: a shuffled attribution pool — this player was assigned one value and no other player has it (`src/lib/challenges/attribution.ts`)
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): Q10, Q11, Q27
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
- `tests/unit/q28.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

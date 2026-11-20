# Q12 — Daniel Reyes

| | |
|---|---|
| Slot | 12 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/12/index.ts` |

## Mechanic and design intent

Q12 — Daniel Reyes

The previous owner from Q11 is only reachable through Daniel Reyes's private
archive portal. The portal uses weak/reused credentials — Daniel's own contact
message reveals them. Once in, the archive listing shows the relevant filename.
Personalized: archive filename derived from RNG.

Q29 contribution: none
Mutable: filename returns as Q19 with altered content.

## Hint ladder

1. Daniel says the password is in his subject line. The relay shows mail exactly as it travelled, headers included.

2. A header of the form =?UTF-8?B?…?= is an RFC 2047 encoded word: the part between the last two question marks is base64.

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
- `tests/unit/q12.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

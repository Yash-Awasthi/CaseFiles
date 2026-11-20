# Q19 — The Same File

| | |
|---|---|
| Slot | 19 of 30 |
| Tier | hard |
| Base points | 250 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/19/index.ts` |

## Mechanic and design intent

Q19 — The Same File

The voicemail from Q18 prompts a re-check of Daniel's archive. The file
MEMO-published.html now has different content from what was retrieved at Q15 —
same filename, different hash, one sentence altered. Fixed answer: the changed
sentence (the new version now omits Daniel's "engaged by solicitors" claim
and instead says he has "no direct knowledge of the acquisition timeline").

Q29 contribution: none
Mutable: v2 of Q15's MEMO-published.html.

## Hint ladder

1. Your Q15 page still quotes what the published memo used to claim about when he was engaged. Find where the memo made that claim.

2. The opening paragraph was rewritten. Submit its new first sentence.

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

- `tests/unit/q19.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

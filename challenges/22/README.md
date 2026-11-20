# Q22 — The Alibi

| | |
|---|---|
| Slot | 22 of 30 |
| Tier | hard |
| Base points | 250 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/22/index.ts` |

## Mechanic and design intent

Q22 — The Alibi

Daniel says he was on the overnight coach when MEMO-published.html was
overwritten at 02:41 (Q21). The estate's door controller exports swipes by card
number only, and the card register holds a trap: his first card was reported
lost, so the card that moves that night is the replacement. The room he badged
into before 02:41 and out of after it breaks the alibi.

Artifacts (served by /{event}/evidence/22/{name}): access-log.csv, card-register.csv.
Personalized: card numbers, staff, patrol times and the room, all from ctx.rng.
Answer: the room name, which appears only as one door among many in the log.

Q29 contribution: none
Mutable: no

## Hint ladder

1. The log has no names. Find Daniel in the card register first, and read every column of his rows.

2. His first card was reported lost; the replacement is the one that moves that night. Find the door it opens before 02:41 and leaves after it.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: 2 generated file(s), byte-identical for the same inputs.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/q22.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

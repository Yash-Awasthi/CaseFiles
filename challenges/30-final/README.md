# Q30 — The Subject

| | |
|---|---|
| Slot | 30 of 30 |
| Tier | capstone |
| Base points | 600 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/30-final/index.ts` |

## Mechanic and design intent

Q30 — The Subject

The final terminal. After Q29 the interface strips Blackwood branding and shows
a THE CONTINUITY shell holding the current record, sealed: its first line is
printed in clear, the whole record is given as hex XORed with a repeating key
shorter than that line. The clear line is the crib that recovers the key.

Unsealed, the record names the SUBJECT, the participant's own codename (assigned
silently at Q1, visible only in small UI chrome), and the WITNESS: the man
currently answering to "Daniel Reyes", whose real name appears nowhere else.
Answer: SUBJECT / WITNESS. Neither half can be guessed for the other.

The codename is derived from getCodename(rollNumber), the same formula as Q1.
Personalized: key, key length and the current Daniel's name, from ctx.rng.
Q29 contribution: none (this IS the payoff)
Mutable: no

## Hint ladder

1. The record is sealed with a short key used over and over. You already have the start of the plaintext.

2. XOR the clear first line against the first bytes of the hex to get the key stream, find where it repeats, then unseal the rest. One of the names is your own Q1 codename.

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
- `tests/unit/q30.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

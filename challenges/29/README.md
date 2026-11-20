# Q29 — Anomaly Synthesis

| | |
|---|---|
| Slot | 29 of 30 |
| Tier | hard |
| Base points | 550 |
| Answer personalisation | attribution map (assigned from a shuffled pool; see `src/lib/challenges/attribution.ts`) |
| Module | `challenges/29/index.ts` |

## Mechanic and design intent

Q29 — Anomaly Synthesis (the meta)

The correlation board points at ten details set aside during the case but does
not repeat them; players go back to the solved pages and recover them:
  Q14 RECORDS · Q18 NAMES REMAIN · Q20 PEOPLE · Q27 ROLES REMAIN restore the
  burned nouns of Q28's marginal doctrine;
  Q3 THE · Q5 TC- path · Q6 .cts · Q10 missing entry 071 · Q25 TC-III-W point
  at who keeps it.
A terminal command checks a reconstructed doctrine and, when right, shows the
initials it is signed with and a countersign enciphered (Vigenère) under the
keeper's full name. Naming the system is the key; the countersign in clear is
the answer, unique per player (attribution-enabled).
Mutable: no

## Hint ladder

1. Solved pages stay open. Four of the ten fill the burned nouns in the Ledger note; the doctrine has five lines, and the terminal checks all five.

2. The countersign is a Vigenère cipher keyed with the keeper's full name, letters only. The initials, the TC prefix on the robots.txt path and the photograph stamp, and the word Mira underlined give you that name.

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

- `tests/unit/continuity.test.ts`
- `tests/unit/q29.test.ts`
- `tests/unit/q30.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

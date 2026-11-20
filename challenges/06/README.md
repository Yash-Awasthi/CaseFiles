# Q6 — The Directory

| | |
|---|---|
| Slot | 6 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/06/index.ts` |

## Mechanic and design intent

Q6 — The Directory

The participant follows the Ashwick Trades Directory lead from Q5's hidden
workshop article. The directory is a historical index of commercial contacts
in the Pembridge district, assigned sequential identifiers (D-001 onwards).

The visible index shows several entries around a gap — one entry has been
suppressed from the public listing. Its ID is inferrable from the sequence.
The participant navigates directly to /{event}/directory/{hiddenEntryId}
and finds the suppressed contact detail: AUGUSTUS VALE, listed under the
Vale House estate in Pembridge's Northern Quarter.

Technique: IDOR / sequential entry enumeration.
Participant flow:
  1. Arrive from Q5's workshop article (Ashwick Trades Directory lead).
  2. See the visible directory entries; notice a gap in the sequence.
  3. Navigate to /{event}/directory/{hiddenEntryId}.
  4. Read the suppressed entry: contact name = AUGUSTUS VALE.
  5. Note the .cts document reference (Q29 anomaly — incidental at Q6).
  6. Submit "Augustus Vale".

Personalization: Yes — the hidden entry ID varies per participant (cosmetic).
  The canonical contact name (AUGUSTUS VALE) is shared. Anti-cheat: each
  participant's hidden path is at a different D-XXX, making URL-sharing
  across participants ineffective.

Mutable: No.

Q29 contribution: the suppressed entry's document reference has a .cts
  extension — an anomalous format from the BPHA digitisation project.
  Incidental at Q6, significant at Q29.

Connection → Q7: The suppressed entry reveals Augustus Vale at Vale House,
  Northern Quarter, Pembridge. The participant's next step is to locate a
  historical photograph of the Vale estate and inspect it for provenance data.

Answer: AUGUSTUS VALE (case-insensitive, exactMatch).

## Hint ladder

1. The entry identifiers in the directory are sequential. Notice which number is absent from the visible listing.

2. Try adjacent numbers to the ones visible. The path /{event}/directory/D-XXX may return a suppressed record.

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

- No test names this slot directly; covered by the registry-wide answer fixtures.

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

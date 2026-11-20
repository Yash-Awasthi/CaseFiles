# Q4 — The Estate Record

| | |
|---|---|
| Slot | 4 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/04/index.ts` |

## Mechanic and design intent

Q4 — The Estate Record

The participant searches the Pembridge Municipal Land Registry using the
address recovered from Mira's notebook (EVD-71C-017) in Q3.

The registry returns one matching property record: a digitised 1889
transfer deed for a workshop lot in the Ashwick Industrial Quarter.
The deed's filename contains a personalized accession reference
(e.g. "estate-record-REG-4271-pembridge-1889.pdf"). That same accession
number appears in a registry index printed at the foot of the deed, where
it maps to the registered owner of record: JOSIAH MARROW.

Technique: filename reading + registry table lookup (beginner-fair).
Two valid reading paths:
  1. Extract the accession number from the filename shown in the deed
     reference section, locate it in the registry index → JOSIAH MARROW.
  2. Scan the registry index first, cross-reference against the
     accession number in the filename → same result.

Personalization: Yes — the accession number suffix varies per participant
  (cosmetic). Surrounding registry entries adjust to keep the layout
  realistic. The answer (JOSIAH MARROW) is fixed for all participants.

Mutable: No.
Q29 contribution: None.

Connection forward (Q5): Josiah Marrow's name, once identified, leads the
participant to investigate his workshop history — the property archive is
incomplete, and a forgotten subpage is discoverable via robots.txt (Q5).

Answer: JOSIAH MARROW
  Accepted: "josiah marrow", "JOSIAH MARROW", "Josiah Marrow"
  Rejected: "marrow", "josiah", "REG-NNNN"

## Hint ladder

1. The document filename shown in the deed reference is not decorative — it contains an accession number. Find that number elsewhere in the record.

2. The registry index at the foot of the deed maps accession numbers to registered names. Match the filename's accession number to its entry.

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

- `tests/unit/q26.test.ts`
- `tests/workers/patterns.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

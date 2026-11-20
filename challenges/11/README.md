# Q11 — VERIFIED

| | |
|---|---|
| Slot | 11 of 30 |
| Tier | medium |
| Base points | 150 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/11/index.ts` |

## Mechanic and design intent

Q11 — VERIFIED

The participant accesses a provenance-verification portal for Doll #6.
The portal displays a prominent "VERIFIED" badge and an apparently complete
ownership chain. However, the verification scope controlling what records
the provenance endpoint returns is read from the browser's localStorage.

Manipulating the `prov_clearance` key from "standard" to "full" and
re-querying the endpoint reveals a suppressed intermediate owner whose
record was excluded from the standard verification scope.

The suppressed owner's entry names D. Reyes as the archive access contact,
creating the lead that causes Q12.

Vulnerability isolation:
  - The `prov_clearance` localStorage key is intentionally trusted by the
    /{event}/provenance/q11 endpoint for which fictional records to return.
  - It cannot bypass authentication, progression, or real platform security.
  - Only fictional provenance records are exposed through this mechanism.

Personalization: recordRef (cosmetic) + ownerName (answer, from pool of 15).
Q29 contribution: none — confirmed §17 anomaly table.
Mutable: the Q28 Ledger later shows the suppressed owner in the historical
  role table (subtler variant — fills a gap rather than contradicting).

## Hint ladder

1. The "VERIFIED" badge reflects what the portal chooses to include in its verification scope — not necessarily what the underlying archive contains.

2. The portal's verification scope is stored in your browser's localStorage. Inspect the application storage in DevTools and consider what happens when that value changes.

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

- `tests/unit/continuity.test.ts`
- `tests/unit/q11.test.ts`
- `tests/unit/q28.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

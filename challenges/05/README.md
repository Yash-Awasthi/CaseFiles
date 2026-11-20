# Q5 — The Workshop

| | |
|---|---|
| Slot | 5 of 30 |
| Tier | easy |
| Base points | 100 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/05/index.ts` |

## Mechanic and design intent

Q5 — The Workshop

The participant follows the Josiah Marrow lead from Q4 onto the wider web.
A search for Marrow's name surfaces one surviving resource: an abandoned
local-history website, "Pembridge Local Heritage", assembled by a retired
school librarian (E. Holt) around 2003–2008.

The visible site mentions Marrow briefly but offers no workshop details.
The participant must check what the site tells automated crawlers to avoid —
the robots.txt file. Inside it, a disallowed path (with a BPHA- archival
prefix, explained in-world as a digitisation project tag) points to a page
that was removed from the site's navigation but never deleted.

That hidden page is a full workshop article identifying the business name.

Technique: robots.txt / hidden-path discovery (beginner-fair).
Participant flow:
  1. Arrive from Q4's Josiah Marrow lead.
  2. Explore the local-history site (at /{event}/archive/).
  3. Notice workshop details are absent from the site's navigation.
  4. Request /{event}/archive/robots.txt.
  5. Read the Disallow path: /BPHA-{archiveToken}-workshop/
  6. Navigate to /{event}/archive/BPHA-{archiveToken}-workshop/
  7. Read the workshop article; identify the business name.
  8. Submit "Ashwick Figureworks".

Personalization: Yes — archiveToken (4-digit) varies per participant,
  making the BPHA path unique per participant. The canonical answer
  (ASHWICK FIGUREWORKS) is shared across all participants.
  Personalization is cosmetic anti-cheat only.

Mutable: No.

Q29 contribution: The BPHA- prefix in the robots.txt Disallow is the
  locked Q5 secondary anomaly. In-world reason: Bremwick-Pembridge Heritage
  Archive digitisation project (c. 2004), mundane at Q5. At Q29, this
  prefix is shown to recur across challenges in an impossible pattern.

Connection → Q6: The workshop article references the Ashwick Trades
  Directory, where Marrow's client records were indexed with sequential
  identifiers beginning at D-001. That directory is the Q6 entry point.

Answer: ASHWICK FIGUREWORKS (case-insensitive, exactMatch).

## Hint ladder

1. Check what the Pembridge Local Heritage site tells automated crawlers not to visit — the robots.txt file may list paths excluded from the site's navigation.

2. Disallowed doesn't mean deleted. Request the path listed in the Disallow directive and read the page it returns.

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
- `tests/workers/admin.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.

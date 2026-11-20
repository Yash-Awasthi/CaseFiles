# Answer model per slot

Which slots answer the same for everyone, which answer per player, and what stops a
copied answer from being worth anything. Measured from `challenges/*/index.ts`
(`privateData.answer` and where its value comes from), not from prose.

Generated for m1.3.1. Re-measure with:

```bash
grep -n "privateData: {" -A3 challenges/*/index.ts | grep -E "answer" | sed 's/.*privateData: {//'
```

## The three mechanisms

| Mechanism | What it means | Slots |
|---|---|---|
| **Attribution** | The engine assigns each participant a *unique* answer from a pool (deterministic bijection of the answer space onto roll numbers). A copied answer is provably someone else's, and the ownership map names them. | 8, 15, 16, 17, 27, 28, 29 |
| **Derivation** | The answer is computed from this participant's own seed or from their own earlier answers, so two players rarely see the same value. Copying is possible but usually useless or wrong. | 1, 3, 10, 11, 12, 14, 18, 22, 23, 24, 25, 26, 30 |
| **Fixed** | The answer is one constant string for every player. | 2, 4, 5, 6, 7, 9, 13, 19, 20, 21 |

`CHALLENGE-AUDIT.md` "Known limits" lists the fixed slots as 2, 4-7, 9, 13, 19 and 21;
Q20 (`PLAINTEXT = 'IT CHANGES WHEN OBSERVED'`) was missing from that list and is added here.

## Per-slot table

| Slot | Title | Mechanism | Answer source (file:line) | Copied answer works? | Decision |
|---|---|---|---|---|---|
| 1 | The Assignment | Derivation | `getCodename(rollNumber)` (`challenges/shared/codenames.ts:70`) | No — it is the copier's own designation | keep |
| 2 | Eleven Years Cold | Fixed | `SUPPRESSED_EVIDENCE_REF = 'EVD-71C-017'` (`challenges/02/index.ts:83`) | **Yes** | keep fixed, detect |
| 3 | The Last Notebook | Derivation | RNG choice of 16 addresses (`challenges/03/index.ts:108`) | Sometimes — 16 outcomes | keep |
| 4 | The Estate Record | Fixed | `'JOSIAH MARROW'` (`challenges/04/index.ts:111`) | **Yes** | keep fixed, detect |
| 5 | The Workshop | Fixed | `'ASHWICK FIGUREWORKS'` (`challenges/05/index.ts:98`) | **Yes** | keep fixed, detect |
| 6 | The Directory | Fixed | `'AUGUSTUS VALE'` (`challenges/06/index.ts:137`) | **Yes** | keep fixed, detect |
| 7 | The Seventh Figure | Fixed | `AUCTION_HOUSE = 'SOVEREIGN AUCTION HOUSE'` (`challenges/07/index.ts:71`) | **Yes** | keep fixed, detect |
| 8 | Lot 47 | Attribution | `ctx.attributionAnswer` (`challenges/08/index.ts:111`) | No — ownership map names the owner | keep |
| 9 | The Catalogue | Fixed | `CATALOGUE_ID = 'VALE-M-1882-047'` (`challenges/09/index.ts:63`) | **Yes** | keep fixed, detect |
| 10 | The Sitter | Derivation | file number of the matching marks (`challenges/10/index.ts:132`) | No — the portrait differs per player | keep |
| 11 | VERIFIED | Derivation | RNG choice of 15 owners (`challenges/11/index.ts:86`) | Sometimes | keep |
| 12 | Daniel Reyes | Derivation | RNG credential/filename (`challenges/12/index.ts:66-71`) | No | keep |
| 13 | The Redacted Owner | Fixed | `'EDGAR HOLT'` (`challenges/13/index.ts:65`) | **Yes** | keep fixed, detect |
| 14 | Before Vale | Derivation | RNG choice of `PRE_VALE_DATES` (`challenges/14/index.ts:77`) | Sometimes | keep |
| 15 | Daniel's Explanation | Attribution | `ctx.attributionAnswer` | No | keep |
| 16 | The Altered Photograph | Attribution | `alteredTimestamp` from `ctx.attributionAnswer` | No | keep |
| 17 | The Dead Website | Attribution | `ctx.attributionAnswer` | No | keep |
| 18 | For You | Derivation | RNG templates + `ctx.related(11)` (`challenges/18/index.ts:80-106`) | No | keep |
| 19 | The Same File | Fixed | the one altered sentence (`challenges/19/index.ts:63`) | **Yes** | keep fixed, detect |
| 20 | Mira Remembered Too | Fixed | `PLAINTEXT = 'IT CHANGES WHEN OBSERVED'` (`challenges/20/index.ts:29`) | **Yes** | keep fixed, detect |
| 21 | Access Granted | Fixed | `'2015-10-03 02:41'` (`challenges/21/index.ts:71`) | **Yes** | keep fixed, detect |
| 22 | The Alibi | Derivation | RNG room + register + log (`challenges/22/index.ts:75`) | No | keep |
| 23 | Mira's Last Recording | Derivation | RNG 4 digits (`challenges/23/index.ts:75`) | Weak — 1/9000 | keep |
| 24 | Case Closed | Derivation | player's own earlier answers, one miscopied (`challenges/24/index.ts:114`) | No | keep |
| 25 | Three Sources | Derivation | derived date (`challenges/25/index.ts:122`) | No | keep |
| 26 | Daniel Reyes, Again | Derivation | RNG file numbers (`challenges/26/index.ts:143`) | No | keep |
| 27 | The Folio | Attribution | `ctx.attributionAnswer` (folio) | No | keep |
| 28 | The Ledger | Attribution | `ctx.attributionAnswer` (`challenges/28/index.ts:131`) | No | keep |
| 29 | Anomaly Synthesis | Attribution | `ctx.attributionAnswer` | No | keep |
| 30 | The Subject | Derivation | `codename / witness` (`challenges/30-final/index.ts:108`) | No | keep |

## Why the ten fixed answers stay fixed

Each fixed answer *is* a story fact the player is meant to establish, and every
artefact around it is already per-player (evidence files, portraits, logs). Making
the extracted name per-player would fork the casebook, the Continuity ending and the
Q29 fragments that quote these answers, for no gain in detection.

The plan's alternative for these slots — "keep fixed and accept sharing, but make
sharing detectable" — is what is implemented (m1.3.3):

- every submission is persisted with its normalized answer (`submissions`), so an
  identical answer from two players on a fixed slot is a recorded fact;
- `getAdminOverview().sharedAnswers` lists those collisions per slot with both
  rolls (the admin page renders them under "Shared answers on fixed slots") and
  never auto-punishes. Covered by `tests/workers/shared-answers.test.ts`. A
  collision is evidence for a human, because a shared fixed answer is also what a
  discussion in the hallway looks like.

What is *not* done, and why: adding a derived element to each fixed answer
(m1.3.2) would change 10 puzzle answers, 10 module tests and the casebook prose in
one pass, on a game that currently passes 615 tests. That change is deferred until
detection data from a real event shows whether the sharing hole is actually used.
It is recorded as a deliberate deferral in `plan.md` §5, not an omission.

## Invariants this table relies on

- Answers never reach the browser: `getPublicChallengeData()` projects
  `publicData` only, and `tests/unit/challenge-coverage.test.ts` re-derives all
  3,480 participant × slot pairs asserting no `privateData` and no `answer` key.
  `tests/unit/public-projection.test.ts` adds the three checks that matter for a
  live event: no forbidden key at any depth, no *other* participant's personalised
  answer in this participant's payload, no assigned attribution answer on an
  attribution slot. What it deliberately does **not** assert is that the answer
  string is absent: slot 4's registry index is a five-row lookup whose point is
  picking the right row, and slot 1 prints the player's own codename, so both
  carry the answer in `publicData` by design. The threat here is another player's
  answer, not one's own.
- Attribution slots are 8, 15, 16, 17, 27, 28, 29 — one source, pinned by
  `tests/unit/attribution-source.test.ts`.
- Answer comparison is normalised once, in `src/lib/validation/answer.ts`.

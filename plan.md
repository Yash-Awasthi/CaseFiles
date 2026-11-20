# plan.md — CaseFiles: remaining work

Everything that can be built, tested and documented from a codebase is done and
verified. What is left needs a person, a budget or a recording booth — not a PR.
Completed subtasks have been removed from this file (the earlier rule was that done
tasks stay; that rule is retired, and `git log --follow plan.md` is the archive,
including the 89 finished subtasks with their `verified-here:` proof lines).

Last full verification: `pnpm verify` green (89 test files, 846 tests, `astro check`
0 errors, build ok, client-bundle scrub clean), `pnpm exec playwright test` 31
passed, `check:migrations` 9 folders no drift, `replay:scrub` clean, `cost:check`
$0.00. Re-run `pnpm verify` after any change.

---

## 1. Recorded and licensed assets — `[W]`

The pipeline for these exists and is tested (`src/lib/assets/pipeline.ts`,
`pnpm assets:make`, `pnpm assets:plan`, `pnpm assets:check`): a manifest entry with
holder, licence, reference and expiry is enough to make an asset publishable, and
`assertPublishable` refuses it otherwise. What is missing is the source material.

- [ ] Record Q18 voicemail and Q23 tape (two voices); keep the Morse and the >3 kHz
      spectrum text mixed by code.
- [ ] Photograph or licence the black-and-white plates: Q7 (seven figures), Q16 (six
      figures, altered), Q10 doll plus six 1978 portraits, Q25 1960s group.
- [ ] Scan Mira's notebook pages for Q3, Q20, Q27; keep the faded-ink and torn-key
      logic in code.
- [ ] Voice actor or licensed TTS for two characters.
- [ ] Photo rights for the period plates.

`docs/ASSET-RIGHTS.md` lists every slot that currently renders procedurally and what
the replacement must contain.

## 2. Live-event readiness — `[E]`

- [ ] On-call: one named person per event window, escalation contact, comms template
      for players. Names, numbers and the roster window are not code.
- [ ] Game-day rehearsal with 50 real users before the next real event; record every
      fault. The automated substitutes (`pnpm load:live`, `pnpm rehearse`) cover load
      and state transitions, not humans.
- [ ] Penetration test booking. The five target areas are already asserted in
      `tests/workers/security-selfpentest.test.ts`; `docs/PENTEST-SELF.md` lists what
      the external tester still has to cover and the four gaps the self-test names.

## 3. Decisions with a cost attached — `[E]`

- [ ] Cloudflare paid plan decision if SSE cost exceeds the free tier during a
      195-player event. The model is in `docs/COST.md` (`pnpm cost:check`).

## 4. Calibration and accessibility confirmations — `[D]`

Not blocking a launch, and not doable alone:

- [ ] 20 real players per tier band, then `pnpm calibrate --slug <slug>` — the tooling
      reports medians against `TIER_BANDS` and the ramp tolerance; the numbers must
      come from real solves, and `--simulate` output is labelled SIMULATED for that
      reason.
- [ ] A screen-reader user walk of Q18 and Q23, the two slots whose clue exists only
      as sound or as pixels (`docs/ACCESSIBILITY-PER-SLOT.md`).

## 5. Deliberately deferred

Recorded as decisions, not omissions:

- Answer personalisation for slots 2, 4–7, 9, 13, 19, 21 — the themed rendering is
  the reward for a solve; personalising the answer would flatten it. See
  `deviation:` note in `docs/ANSWER-MODEL.md`.
- CI timing check — the local numbers are in `docs/PERF.md`; CI runners differ, so the
  figure stays `needs-verify:` until it is measured on the runner.

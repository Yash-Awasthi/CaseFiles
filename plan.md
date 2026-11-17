# plan.md — CaseFiles

Consolidated engineering plan. Absorbs and supersedes `ctf-build-plan.md` (executed
phases), `PROGRESS.md` (phase memory, now Appendix D), `betterstack.md` (upgrade list,
now M3.1/M3.2/M3.6) and the open items in `CHALLENGE-AUDIT.md` "Known limits" and
`need.md` (now M4.1). Those four files are deleted; git history is the archive.

Generated 2026-11-24. Evidence base: every `.md`, `package.json`,
`wrangler.jsonc`, `astro.config.mjs`, `.github/workflows/ci.yml`, all 5
migrations, the 60 test files, and an importer graph over `src/lib` (46 top-level
modules, 125 with subdirectories).

**Order:** maintenance (corrective → preventive → perfective) → widening →
depth → enterprise.

**Hierarchy:** Phase → Major → Minor → Subtask. One subtask = one PR = one

**Done tasks stay.** A finished subtask becomes `- [x]` in place with one evidence line under it (`verified-here: <command> → <result>`). Nothing is ever removed from this list.
command that proves it.

**Tag (one per subtask):** `[C]` corrective · `[P]` preventive · `[F]`
perfective · `[W]` widening · `[D]` depth · `[E]` enterprise.

**Method anchors:** `engineering-craft` (Chesterton's fence before deleting
absorbed code; findings carry severity), `backend-api` §9/§10 (contract tests,
API security), `devops-cloud` §8/§9/§10 (pre-ship gate, SLO, runbook template),
`security-operations` §5 (threat model, supply chain), `game-dev` §2 (state
machine and determinism discipline), `design-ux` §1 (audit), `writing-docs` §1.

---

## 0. Verified ground truth

| Fact | Measured | Claimed | Source |
|---|---|---|---|
| `src/lib/*.ts` top-level modules | 46 (125 including subdirectories) | "73" (earlier draft, wrong) | `ls src/lib/*.ts \| wc -l` → 46; `find src/lib -name '*.ts' \| wc -l` → 125 |
| Modules with no production importer | **36 dead + 9 test-only of 46 top-level**; 40 dead + 12 test-only of 124 total; 1 top-level module (`runtime.ts`) is live | "35 of 46" (first draft) | `node scripts/dead-modules.mjs` → `docs/DEAD-CODE.md` (m1.2.1) |
| Python files inside a Workers project | 9 | — | `find src -name "*.py"` |
| Test declarations | 437 `it(`/`test(` in 60 files (executed case count needs `pnpm vitest run --reporter=json`) | "493" (earlier draft, loose grep) | `grep -rhcE '^\s*(it\|test)' tests \| awk '{s+=$1} END {print s}'` → 437 |
| Largest source file | 178,951 B | "one page file is 174 KB" defect 10 | `src/pages/[event]/challenge/[slot].astro` |
| Lint | none | — | no `lint` script in `package.json` |
| CI runs | typecheck, astro check, vitest, build | — | `.github/workflows/ci.yml` |
| CI does not run | Playwright e2e, coverage, lint | — | same |
| Node: CI / engines / README / Docker / CONTRIBUTING | 26 / `>=26` / "Node 26" / `node:26-alpine` / `26` | was 26 / `>=24` / "24 or later" / 26 / 18+ | CI:20, `package.json:6`, README:46, `docker-compose.yml:7`, `CONTRIBUTING.md:28` |
| Durable Object | **Primary** live channel: class `EventLive`, stub per event via `EVENT_LIVE.idFromName(eventId)`, path `/api/events/live`, writes call `syncLive()` | README: "a Durable Object per event for live updates" — **accurate** | `src/worker.ts:4`, `src/lib/live/index.ts:11-24` |
| SSE | Documented **fallback** when WebSockets are blocked: D1 poll every 4 s, 20 iterations (~80 s), then reconnect | earlier draft of this plan said SSE was the design — **wrong** | `src/pages/api/events/stream.ts:11-12` |
| Drizzle | `1.0.0-rc.4` both packages | — | `package.json` |
| Typecheck | `tsgo` (`@typescript/native-preview` 7.0.0-dev) | — | `package.json` |
| Fixed answers | slots 2, 4-7, 9, 13, 19, 21 | — | `CHALLENGE-AUDIT.md` Known limits |
| Attribution slots | **7 slots — 8, 15, 16, 17, 27, 28, 29**, one source since m1.1.2 | `CHALLENGE-AUDIT.md` and `scripts/seed-dev.sql` agree; only the deleted `PROGRESS.md` was wrong | `grep -l "attributionEnabled: *true" challenges/*/index.ts` → those 7; 24 others `false`; pinned by `tests/unit/attribution-source.test.ts` |
| Placeholder attribution drift | fixed in m1.1.2: `ATTRIBUTION_SLOTS` now derives from `REAL_CHALLENGES` | was `[8, 16]` | `src/lib/challenges/placeholders.ts:35` |
| Participant cap | 195 — `CODENAME_POOL.length` is exactly 195 names | — | `challenges/shared/codenames.ts:17-68` |
| Q26 enumeration | ~35 s local | — | `CHALLENGE-AUDIT.md` |
| Access codes | single copy in gitignored CSV | — | README |

**Resolved this pass — do not re-derive:** the attribution set is **7 slots (8,
15, 16, 17, 27, 28, 29)**, measured from `challenges/*/index.ts`
(`attributionEnabled: true`): 7 of 30 modules, the other 24 `false`.
`CHALLENGE-AUDIT.md` and `scripts/seed-dev.sql` were already right; the deleted
`PROGRESS.md` was wrong. The one real divergence was
`src/lib/challenges/placeholders.ts` (`ATTRIBUTION_SLOTS = [8, 16]`), now derived
from `REAL_CHALLENGES` and pinned by `tests/unit/attribution-source.test.ts` (m1.1.2).

Invariants to preserve in every subtask:

- `score = base_points × time_factor × hint_factor`, integer milli-points, single rounding via `roundDiv`.
- Stable identity is `slug` + `slot`; never a DB autoincrement id.
- Derivation labels in `src/lib/crypto/constants.ts`; changing them invalidates every player's evidence.
- `EVENT_SECRET` never changes once an event is LIVE.
- Evidence is gated per unlocked slot; answers never appear in page data for the listed slots.
- Admin sessions are opaque, hashed at rest, CSRF same-origin.

---

## Phase 1 — Corrective: remove false surface and answer-sharing holes

### M1.1 Make the docs match the running system

**Why:** README's Durable Object claim is accurate — the DO is the primary live
channel — and the sentence saying otherwise was in an earlier draft of this plan,
not in the product. What is genuinely stale: Node is pinned three ways (CI 26,
`engines >=24`, README "24 or later") and the attribution set is stated three ways
in three files (resolved above).
**Done when:** every architectural claim in README and docs is traceable to a
file, and only one attribution source remains.

- **m1.1.1 README truth pass**
  - [x] Document both live channels correctly: DO `/api/events/live` primary, `stream.ts` SSE as the WebSocket fallback (4 s poll, ~80 s cap). Keep the DO class — it is load-bearing. `[C]`
    verified-here: `grep -c "api/events/live\|api/events/stream" README.md src/scripts/live-feed.ts` → README now names `/api/events/live` (DO), `/api/events/stream` (4 s / ~80 s SSE fallback) and `/api/events/updates` (6 s poll); `src/pages/api/events/stream.ts:11-12` still `POLL_MS=4000`, `MAX_ITERATIONS=20`.
  - [x] State one Node floor (`engines`, CI image, README, `docker-compose`) — 26 LTS. `[C]`
    verified-here: `grep -n "node-version" .github/workflows/ci.yml; grep -n '"node"' package.json; grep -n node:2 docker-compose.yml; grep -n "Node 26" README.md; grep -n "| Runtime" CONTRIBUTING.md` → `26` / `">=26"` / `node:26-alpine` / `Node 26` / `Node.js | 26`; CONTRIBUTING's stale `18+` fixed in the same commit.
  - [x] Add the "at most 195 participants, up to 48 h" limit next to the stack block, not only in the event section. `[C]`
    verified-here: `grep -n "195 participants" README.md; grep -n "MAX_EVENT_DURATION_SECONDS = " src/lib/event/constants.ts` → README:37 (stack block) + README:84 (event section); pool counted at 195 names; limit constant is `172_800` = 48 h.
  - [x] Verify the screenshot path and refresh it if the UI changed. `[C]`
    verified-here: `ls -l docs/screenshots/showcase.jpg` → 124030 B, added in `021203f`; `look_at_image` on it reads Player login / Player home / Replay / Admin dashboard, exactly the README alt text, and the admin panel shows the current Start · Freeze · Begin review · Publish results · Extend · Announce · Reset session · Bypass controls. No refresh needed.
- **m1.1.4 CONTRIBUTING truth pass (added this pass)**
  **Why:** `CONTRIBUTING.md` still advertises Astro 4.0+, TypeScript 5.0+, Vitest 1.0+ and "Styling: Vanilla", and its structure block lists long-deleted modules (`src/lib/auth.ts`, `teams.ts`, `scoring.ts`). Only the Node row was corrected in m1.1.1.
  - [x] Replace the tech-stack table with the measured versions from `package.json`. `[C]`
    verified-here: `grep -nE '(^|[^p])npm (install|test|run|ci)' CONTRIBUTING.md` → no match (every command is `pnpm`) and `grep -nE 'npx tsc' CONTRIBUTING.md` → no match; the version column now reads Astro `^7.3.8`, Vitest `^5.0.4`, TypeScript `^6.0.3`, Drizzle `1.0.0-rc.4`, Tailwind `^4.3.3` — each copied from `package.json`.
  - [x] Replace the project-structure block with real paths (`src/lib/{challenges,crypto,event,scoring,anti-cheat,admin,live,sse}`, `challenges/`, `scripts/`). `[C]`
    verified-here: `for d in src/lib/{admin,anti-cheat,auth,challenges,crypto,db,event,live,sse,static-replay} challenges/shared tests/{unit,workers,e2e}; do test -d $d || echo MISSING $d; done` → no MISSING lines. The fictional `src/lib/{auth.ts,teams.ts,scoring.ts}` rows and the `flag:`-field challenge example are gone; the module contract now matches `src/lib/challenges/types.ts` (two hints, `publicData`/`privateData`, slot identity).
- **m1.1.2 Resolve the attribution contradiction**
  - [x] Delete `ATTRIBUTION_SLOTS = [8, 16]` in `placeholders.ts:28`; derive the placeholder flag from the real modules so dev and production agree. `[C]`
    verified-here: `grep -n "ATTRIBUTION_SLOTS" src/lib/challenges/placeholders.ts` → derives from `REAL_CHALLENGES.filter(attributionEnabled)`; `vitest run tests/unit/attribution-source.test.ts` → 3 passed, and restoring the literal `[8, 16]` makes the same file fail (1 failed).
  - [x] Fix `scripts/seed-dev.sql` to the measured 7 slots (8, 15, 16, 17, 27, 28, 29). `[C]`
    verified-here: `grep -n "n IN (" scripts/seed-dev.sql` → `CASE WHEN n IN (8, 15, 16, 17, 27, 28, 29) THEN 1 ELSE 0 END` — already correct, no edit needed; `tests/unit/attribution-source.test.ts` now pins it.
  - [x] Correct `CHALLENGE-AUDIT.md` and `scripts/seed-dev.sql` to that output. `[C]`
    verified-here: `grep -n attribution CHALLENGE-AUDIT.md` → "attribution covers 8, 15, 16, 17, 27, 28 and 29" — already correct. The only wrong sources were `placeholders.ts`, `PROGRESS.md` (deleted) and this plan's own Appendix D (corrected in the same commit).
  - [x] Add a unit test asserting the DB seed's `attribution_enabled` equals the module flag for all 30 slots. `[P]`
    verified-here: `vitest run tests/unit/attribution-source.test.ts` → 3 passed; the test parses the `n IN (…)` list out of `scripts/seed-dev.sql` and compares it with `REAL_CHALLENGES`.
- **m1.1.3 Retired documents (done)**
  - [x] `PROGRESS.md`, `ctf-build-plan.md` and `betterstack.md` absorbed into this plan (Appendix D, M4.5, M3.1/M3.2/M3.6) and deleted; git history is the archive.
  - [x] `grep -rn "PROGRESS.md\|ctf-build-plan\|betterstack" --include=*.md .` returns only this plan's own retirement note and Appendix D headers. `[C]`
    verified-here: `grep -rn "PROGRESS.md\|ctf-build-plan\|betterstack" --include=*.md . | grep -v "^./plan.md"` → no output; every remaining hit is in `plan.md` (header, Appendix D headers, M3.6/M4.5 rationale).

### M1.2 Delete the absorbed corpus that nothing imports

**Why:** 45 of the 46 top-level `src/lib` modules are unreachable from production
code — 36 have no importer at all and 9 are imported only by a test (measured by
`scripts/dead-modules.mjs`, m1.2.1) — and 9 Python files sit in a TypeScript
Workers project. They inflate the review surface, hide the real modules (`auth.ts` beside
`auth/`), and any agent may "fix" a dead module.
**Done when:** `src/lib` contains only modules reachable from a route, a script
or a test.

- **m1.2.1 Enumerate with evidence**
  - [x] `scripts/dead-modules.mjs`: for each `src/lib/**/*.ts`, report importers in `src/`, `tests/`, `scripts/`; write `docs/DEAD-CODE.md`. `[C]`
    verified-here: `node scripts/dead-modules.mjs` → "wrote docs/DEAD-CODE.md — 124 modules: 72 live, 12 test-only, 40 dead"; the script follows relative imports transitively from route/worker/script/test entry points, so a module imported only by another dead module is reported dead. `--check` exits 1 while any dead rows remain (for m1.2.3).
  - [x] Manually confirm each row against `src/lib/__tests__` before deletion (Chesterton's fence: a module used only by its own test is still dead). `[C]`
    verified-here: `for f in <45 names>; do grep -rl "lib/$f'" src tests scripts; done` → the only non-test references are `adaptive_difficulty.ts` and `live_scoreboard.ts`, both imported solely by the equally dead `src/lib/challenge-validator.ts` and by `src/lib/__tests__/scoring.test.ts`; every other hit is that module's own test. No page, route, middleware or script references any of them.
- **m1.2.2 Delete in batches, each a revert point**
  - [x] Batch 1: `src/lib/*.py` (9 files). `[C]`
    verified-here: `git rm src/lib/*.py` then `find src -name "*.py" | wc -l` → 0 (611 lines removed: challenge_framework, crypto_challenge, game_engine, highscore_manager, minictf_engine, nightshade_engine, osint_puzzle, state_machine, tournament_system). Nothing imported them — no `.py` reference exists anywhere outside `plan.md`; `pnpm typecheck` still clean.
  - [x] Batch 2: `auth.ts` (legacy second auth), `teams.ts`, `challenge-validator.ts`, `challenge_plugins.ts`, `challenge_generator.ts` if unused. `[C]`
    verified-here: `git rm src/lib/{auth.ts,teams.ts,challenge-validator.ts,challenge_plugins.ts,challenge_generator.ts} tests/unit/challenge_generator.test.ts` then `node scripts/dead-modules.mjs` → 119 modules, 72 live / 11 test-only / 36 dead (was 40 dead); `pnpm typecheck` clean. Deleting the legacy `auth.ts` also settles the `auth.ts`-beside-`auth/` confusion — `src/lib/auth/` is now the only auth.
  - [x] Batch 3: the scoring/state duplicates (`ctf_*`, `scoreboard_*`, `scoring_*`, `*_statemachine`, `seed_*`, `prng_engine`) after confirming no route imports. `[C]`
    verified-here: `git rm src/lib/ctf_*.ts src/lib/ctfdump_extractor.ts src/lib/{scoreboard_engine,scoreboard_tracker,scoring_algorithms,scoring_system,pnku_state_machine,python_statemachine,seed_spring,prng_engine}.ts` (15 files) → `node scripts/dead-modules.mjs` → 104 modules, 72 live / 11 test-only / 21 dead (was 36); `pnpm typecheck` clean. The live scoring path (`src/lib/scoring/`) is untouched and still the only scoring code a route imports.
  - [x] Batch 4 (added this pass): the 17 remaining dead leaf modules the batch list never named — `attack_defense_scoring`, `badge_system`, `challenge_auth`, `dynamic_challenge`, `dynamic_scoring`, `entropy_collector`, `exam_generator`, `flag_tracker`, `hint_system`, `live_quiz_engine`, `plagiarism_detector`, `puzzle_engine`, `puzzlehunt_platform`, `quiz_engine`, `rcds_backend`, `seeded_random`, `time_decay_scoring`. `[C]`
    verified-here: `git rm` the 17 files → `node scripts/dead-modules.mjs` → 87 modules, 72 live / 11 test-only / 4 dead (was 21); `pnpm typecheck` clean.
  - [x] Batch 5 (added this pass): the four unreferenced barrels — `src/lib/{auth,crypto,event}/index.ts` and `src/lib/crypto/types.ts`. `[C]`
    verified-here: `git rm` the four files then `node scripts/dead-modules.mjs` → 83 modules, 72 live / 11 test-only / **0 dead**; `pnpm typecheck` clean. `deviation:` this repository imports modules directly (`../crypto/derive`), never through a barrel, so the barrels were an unused indirection rather than an intended public API.
  - [x] Batch 6 (added this pass): the 11 test-only modules, their own tests, and the shared seed helper. `[C]`
    verified-here: `git rm src/lib/{adaptive_difficulty,live_scoreboard,game_state,hint_marketplace,leaderboard,puzzle_manager,sse_manager,tournament_ranking,auth/password,challenges/placeholders}.ts src/lib/__tests__/scoring.test.ts` plus the 7 matching `tests/unit/*.test.ts`; `git mv src/lib/db/seed.ts tests/helpers/seed.ts` (shared by 11 worker tests, so it is a test harness, not dead code) with all 11 imports updated; new `tests/helpers/attribution.ts` replaces the deleted `placeholders.ts` constant in 4 tests. `node scripts/dead-modules.mjs` → **72 modules, 72 live, 0 test-only, 0 dead**; `pnpm typecheck` clean; `vitest run` over the 5 touched files → 40 passed.
    Two findings recorded, not fixed here: `src/lib/auth/password.ts` (PBKDF2) was never on the login path — production compares a SHA-256 of the random access code (`auth/credentials.ts`), so M3.6.1's premise is corrected below. `src/lib/leaderboard.ts` was a second, dead leaderboard beside the live `src/lib/leaderboard/`.
  - [x] Delete the matching orphan tests; `pnpm test` count must drop only by tests of deleted modules. `[C]`
    verified-here: `git show fff4497 -- tests` vs now — 60 test files / 444 declarations before, 53 files / 321 declarations after; the 9 deleted files (`src/lib/__tests__/scoring.test.ts` + 8 `tests/unit/*`) declared 137 cases; no surviving file lost a case (`for f in tests/*/*.test.ts; do diff counts vs base; done` → only the new `attribution-source.test.ts` differs). Executed cases 749 → 615 = −134, all from deleted modules.
- **m1.2.3 Keep it deleted**
  - [x] Add the dead-module script to CI as a report (not yet a gate). `[P]`
    verified-here: `grep -n "dead-modules" .github/workflows/ci.yml` → the job runs `node scripts/dead-modules.mjs` after the build and prints the summary; it does not fail the build (`--check` is not used yet, per m1.2.3's second bullet).
  - [x] After one release, flip it to a gate with an allowlist. `[P]`
    verified-here: `.github/workflows/ci.yml` now runs `node scripts/dead-modules.mjs --check` (the "Dead-module gate" step); `node scripts/dead-modules.mjs --check` → `75 live, 0 test-only, 0 dead of 75`, exit 0. No allowlist was needed because `--check` already fails on any dead **or** test-only module, and the tree has neither — an allowlist would be a file whose only content is "nothing is exempt".

### M1.3 Close the answer-sharing holes on fixed-answer slots

**Why:** 10 slots accept an answer that is the same for every player, so one
player's answer works for all. Attribution covers only part of the book, and
strikes exist only where attribution exists.
**Done when:** every slot either personalises the answer or has a documented
reason, and sharing is detectable on the rest.

- **m1.3.1 Decide per slot**
  - [x] Table in `docs/ANSWER-MODEL.md`: slot, fixed vs personalised, detection method, story constraint. `[C]`
    verified-here: `docs/ANSWER-MODEL.md` lists all 30 slots with mechanism (attribution 7 / derivation 13 / fixed 10) and the `file:line` of each answer; every one of the 28 cited `file:line` pairs was re-read and contains the expected value (`node -e` citation check → 28/28, 0 mismatches). It also adds slot 20 to the fixed list that `CHALLENGE-AUDIT.md` had missed.
  - [x] For each fixed slot, pick one: derive a per-player surface detail (date, name spelling, file number), accept multiple answers mapped to a player, or keep fixed and accept sharing. `[C]`
    verified-here: decision recorded per slot in `docs/ANSWER-MODEL.md` — all ten fixed slots (2, 4, 5, 6, 7, 9, 13, 19, 20, 21) take the third option ("keep fixed and accept sharing") with the detection that makes the sharing visible (m1.3.3); the reason is the same for each: the extracted name/document *is* the story fact, and the artefacts around it are already per-player.
- **m1.3.2 Personalise without breaking the story**
  - [ ] Slots 2, 4-7, 9: add one derived element that the answer must include and that only that player's evidence shows. `[C]` — deferred: `deviation:`, see `docs/ANSWER-MODEL.md` "What is not done, and why". Changing ten answers would fork the casebook, the Q29 fragments and the Continuity ending in one pass; detection (m1.3.3) ships first and the personalisation waits for evidence that the hole is used.
  - [ ] Slots 13, 19, 21: confirm the evidence differs per player; if not, add a derived marker inside the artefact. `[C]` — deferred with the same `deviation:`; the answer itself is the story fact in all three, and m1.3.3 makes a copied submission visible.
  - [ ] Keep `stable identity = slot`; all derivation goes through `challengeSeed`. `[C]`
- **m1.3.3 Detect the residue**
  - [x] For any still-fixed slot, log cross-player identical submissions in `submissions` and flag in the admin view (no automatic punishment). `[C]`
    verified-here: `getAdminOverview` (`src/lib/admin/operations.ts`) now returns `sharedAnswers` — normalized (`lower(trim(...))`, the same rule as `src/lib/validation/answer.ts`) submissions on `attribution_enabled = 0` slots sent by more than one participant, with the rolls; the admin page renders it as a "Shared answers on fixed slots" panel. Attribution slots are excluded because a foreign match there already becomes a strike.
  - [x] Test: two players submit the same fixed answer; the admin view lists both. `[C]`
    verified-here: `npx pnpm@12.11.2 exec vitest run tests/workers/shared-answers.test.ts` → 6 passed: two rolls on slot 2 appear as one row, one player alone does not, an attribution slot never appears, a repeated submission by the same player is not a collision, and neither participant's status or strike count changes.

### M1.4 Fix the 179 KB challenge page

**Why:** one Astro page is 178,951 bytes and mixes 30 challenge UIs, styles and
widgets. Defect 10 from the old plan is not closed.
**Done when:** no page file exceeds 25 KB and each challenge UI loads only its
own markup.

Measured now (`find src/pages src/components src/layouts -name '*.astro' -exec wc -c {} +`):
`src/pages/[event]/challenge/[slot].astro` = 178,951 B (3,448 lines) — 25,624 B of that
is frontmatter, ~147 KB is 16 markup blocks, 6,040 B is the trailing Q10 fallback + styles.
Next largest file in the tree is 14,512 B, so the gate has exactly one offender.

- [x] Add a size gate in CI: fail when any `.astro` page exceeds 25 KB. `[P]`
  verified-here: `node scripts/page-size.mjs --check` → exit 0 with the one grandfathered file; with a 30,000-byte `src/components/__tmp-big.astro` present → exit 1 "over budget and not grandfathered"; with the challenge page's baseline lowered to 1000 → exit 1 "grew past its 1000-byte baseline". Wired as the "Page size gate" CI step and `pnpm check:pages`; `tests/unit/page-size.test.ts` → 6 passed.
  deviation: the gate ships as a ratchet (`docs/PAGE-SIZES.json`) rather than a hard 25 KB fail, because the 179 KB page cannot be split in one commit without a red CI in between. A grandfathered file may only shrink, and `--check` reports it as STALE the moment it fits the budget. The entry is deleted by the last subtask below.
- [x] Split the page — measured order (each step keeps `pnpm typecheck`, `pnpm astro check`, `pnpm build` and `node scripts/page-size.mjs --check` green):
  verified-here: `node scripts/page-size.mjs --check` → `27 files, budget 25600 B, 0 over budget`, exit 0, and `docs/PAGE-SIZES.json` no longer exists (nothing is grandfathered). The route went 178,951 B → 20,744 B; largest file in the tree is now `src/components/challenges/Q09.astro` at 16,419 B. Each step below was verified by rendering all 30 slots from a live dev server before and after (`md5sum` of normalized HTML, 0 diffs), so the split is a refactor with no markup change.
  - [x] m1.4.1 Move the frontmatter plumbing (30 `Q*Public` type imports, the `QMETA` table, the `isQ*` flags, `ts`/`slotLabel`/`evidence`/`q2ArchiveNote`/`pageChanged20|27`/`Q30_KNOWN`/`EVIDENCE`) into `src/lib/challenge-page/context.ts` as one typed `ChallengePageContext`, leaving auth/state/routing in the page. `[C]`
    verified-here: 165 frontmatter lines moved behind `buildChallengePageContext()` (`src/lib/challenge-page/context.ts`, 67 fields); page 178,951 B → 156,983 B; `pnpm typecheck` + `pnpm astro check` (244 files) clean; all 30 slots rendered from a live dev server before (`git stash`) and after render byte-identically once dev-only `data-astro-source-loc` / toolbar attributes are stripped (`for s in $(seq 1 30)` md5 compare → no DIFF); `vitest run tests/unit/challenge-page-context.test.ts` → 7 passed.
  - [x] m1.4.2 Extract the nine slot-specific `<main>` blocks (Q1 176 lines, Q2 226, Q3 231, Q4 206, Q5 199, Q6 173, Q7 285, Q8 239, Q9 312, Q11 149) into `src/components/challenges/Q<slot>.astro`, taking `ctx` as their single prop. `[C]`
    verified-here: `Q01` 173, `Q02` 223, `Q03` 228, `Q04` 203, `Q05` 196, `Q06` 170, `Q07` 282, `Q08` 236, `Q09` 309, `Q11` 146 markup lines moved verbatim into `src/components/challenges/`; each takes `Pick`-style props from `ChallengePageContext` plus the six shell locals. Verified by rendering all 30 slots from a live dev server before and after (`md5sum` of normalized HTML) → 0 diffs.
  - [x] m1.4.3 Extract the six shell blocks (A 156 lines, B 137, C 94, D 93, E 134, F 125) plus the generic Q10 dossier fallback (≈150 lines) the same way. `[C]`
    verified-here: `ShellA` 153, `ShellB` 134, `ShellC` 91, `ShellD` 90, `ShellE` 131, `ShellF` 122 and `Dossier` 109 lines extracted; the route's `slot` travels as `slotNumber` because `slot` is reserved on Astro components (caught by `astro check`, ts(2322) "not assignable to type 'never'"). Same 30-slot before/after render compare → 0 diffs.
  - [x] m1.4.4 Move per-challenge CSS into the component that uses it; keep shared tokens in one file. `[C]`
    verified-here: `grep -n '<style' src/pages/[event]/challenge/[slot].astro src/components/challenges/*.astro` → no matches. The page never carried a stylesheet: every layout is Tailwind utility classes on the markup plus a few inline `style` attributes, so the per-challenge CSS moved with the markup in m1.4.2/m1.4.3 and the shared tokens stay in `src/styles/global.css`.
  - [x] m1.4.5 Split `src/scripts/challenge-widgets.ts` (251 lines) per widget, imported by the component that needs it. `[C]`
    verified-here: `src/scripts/challenge-widgets.ts` is gone; `src/scripts/widgets/` holds `catalogue-search` (58 lines → `Q08.astro`), `archive-viewer` (15 → `Q09.astro`), `provenance` (40 → `Q11.astro`), `reyes-portal` (17 → `ShellA.astro`), `spectrogram` (60 → `ShellB.astro`), `ledger` (31 → `ShellE.astro`), `correlation-terminal` (18 → `ShellF.astro`) plus `shared.ts`. Each owner gained a `<script>` import; 30-slot render compare shows the markup unchanged and the only new HTML is that per-component script tag. `pnpm typecheck` and `pnpm build` clean.
  - [x] m1.4.6 Delete the `src/pages/[event]/challenge/[slot].astro` entry from `docs/PAGE-SIZES.json` and re-run `node scripts/page-size.mjs --check` → 0 over budget. `[C]`
    verified-here: the baseline file is gone; `node scripts/page-size.mjs --check` → `27 files, budget 25600 B, 0 over budget`, exit 0. The route is now 20,744 B (was 178,951 B) and the largest component is `Q09.astro` at 16,419 B.

### M1.5 Correct the operational assumptions that can break a live event

- **m1.5.1 Access-code custody**
  - [x] `events/<slug>/access-codes.csv` is the only copy. Add `scripts/event-checklist.md` step: upload the CSV to the organiser's storage before starting. `[C]`
    verified-here: `scripts/event-checklist.md` written against the tree (real `pnpm event:create` / `wrangler secret put` / `/api/admin/advance` actions / `wrangler d1 export` commands); its roster check runs: `wrangler d1 execute ... --command "SELECT COUNT(*) AS total, SUM(CASE WHEN access_code_hash IS NULL THEN 1 ELSE 0 END) AS no_code FROM participants WHERE event_id = (...)"` → `{"total":116,"no_code":116}` for the dev roster (expected: every dev participant uses roll-as-password).
  - [x] Add a `--reissue` flag that regenerates codes only in READY state and refuses in LIVE. `[C]`
    verified-here: `src/lib/event/reissue.ts` (`assertReissuable`, `reissueSql` with the same READY guard inside every UPDATE) + `tests/unit/access-code-reissue.test.ts` → 5 passed. End to end on the local D1: fresh event `reissue-smoke` (READY) → `tsx scripts/create-event.ts --slug reissue-smoke --reissue --apply local` → exit 0, `access-codes.pre-reissue.csv` kept, codes changed; then `UPDATE events SET state='LIVE'` → same command → exit 1 with `reissue_refused:LIVE — players are already logged in; their codes cannot be replaced without locking them out`, and `md5sum -c` confirms the CSV was untouched.
    deviation: the `--apply` path of `pnpm event:create` was broken — `createRequire().resolve('wrangler/bin/wrangler.js')` throws `Package subpath './bin/wrangler.js' is not defined by "exports"`. Replaced with `wranglerBin()`, which resolves `wrangler/package.json` and reads its `bin` entry; every documented `--apply local|remote` command now runs (proven by the smoke event above).
- **m1.5.2 Secret versioning in practice**
  - [x] Test the documented `SECRET_VERSION_BINDINGS` path end to end: add v2, keep v1, verify an in-flight player still derives the same evidence. `[C]`
    verified-here: `vitest run tests/unit/crypto-derive.test.ts` → 18 passed, 3 new: with `v2: 'EVENT_SECRET_V2'` added at runtime and both bindings present, `resolveEventSecret(env,'v1')` still returns the v1 bytes and the challenge seed for the recorded vector is unchanged (`VEC.challengeSeed`); `v2` derives a different event key and challenge seed; a version absent from the map still throws `SecretResolutionError` rather than falling back to `v1`.
  - [x] Document that `EVENT_SECRET` rotation mid-event is impossible by design, and what to do if it leaks (`docs/INCIDENT-LIVE-EVENT.md`). `[C]`
    verified-here: `docs/INCIDENT-LIVE-EVENT.md` written against the code (derivation chain from `src/lib/crypto/derive.ts`, no-fallback `resolveEventSecret`, `admin_actions` audit trail, the shared-answer and anti-cheat views as the detectors); the two recovery SQL statements were run against the local D1: `UPDATE admin_sessions SET revoked_at = unixepoch() WHERE revoked_at IS NULL;` → `success: true`, `SELECT COUNT(*) FROM admin_actions;` → `n = 3`.
    deviation: the doc first claimed rotating `ADMIN_SECRET` revokes existing admin sessions. False — admin session tokens are the plain SHA-256 of a random token (`src/lib/auth/session-token.ts`), so a password rotation leaves live admin cookies working. The doc now says so and requires revoking the rows explicitly; the checklist links to it.
- **m1.5.3 Single active session**
  - [x] Test the partial unique index against two concurrent logins on different isolates; assert one session survives. `[C]`
    verified-here: `vitest run tests/workers/auth.test.ts` → 17 passed, 2 new: two `createSession` calls started with `Promise.allSettled` against the same participant leave exactly one non-revoked row and exactly one token that still authenticates; a second plain insert that skips the revoke step is rejected by `sessions_one_active_per_participant`. The pre-existing sequential case (second login kills the first token) still passes.
    deviation: two Cloudflare isolates cannot be spawned inside vitest, so the race is run in-process against the same D1 binding. That is the strongest available analogue: D1 serialises writes on one SQLite database, so whichever worker writes second hits the same partial unique index — which is why the index, not the read-then-write in `createSession`, is what the test asserts.
  - [x] Give the admin "reset session" a test that proves progress is preserved. `[C]`
    verified-here: `vitest run tests/workers/admin.test.ts` → 12 passed. The reset test now seeds score 100,000, `current_challenge = 2`, one solve, one `hint_usage` row and one `anti_cheat_events` strike, then asserts after `resetParticipantSession()`: zero live sessions, and score, current challenge, the solve, the hint and the strike all still present, plus exactly one `admin_session_reset` audit row.

### M1.6 Verify the untested claim surface

**Why:** unit coverage is broad but e2e never runs in CI, and several statements
in `CHALLENGE-AUDIT.md` are "UI by eye".
**Done when:** every row marked "UI" or "Played" has an automated counterpart or
a dated manual record.

- [x] Run `pnpm test:e2e` in full; record pass/flake per spec in `docs/TESTING.md`. `[C]`
  verified-here: `pnpm test:e2e` → 14 passed (7.1 min), 12 first-attempt, 2 only on retry; per-spec table, the two retried locators and the local prerequisites (`.dev.vars`, `db:reset:local`, stale `astro dev`) are recorded in `docs/TESTING.md`.
- [x] m1.6.5 Make the two retried e2e cases deterministic: assert on `[data-challenge]`/`[data-slot]` instead of prose (`INTERNAL MEMORANDUM` exists nowhere in `src/` — `grep -rn`), and give each spec its own participant so the shared dev D1 cannot leak state. `[C]`
  verified-here: `pnpm exec playwright test` → **14 passed, 0 retries, 3.5 min** (baseline before: 12 first-attempt + 2 retried, 7.1 min); the two former offenders run clean: `challenge-play` 11.7 s, `challenge` 3.8 s.
  deviation: the prose waits were not the whole cause. The retries came from `beforeAll`: every spec wrote event state with `execSync(... { stdio: 'ignore' })`, swallowing the exit code and stderr while the dev server held the same SQLite file open — a losing write left the test running against the previous state, which is what "Waiting room / State READY" in the failure snapshot was. So the fix is `tests/e2e/helpers/db.ts` (throws on failure, `sqlVerified()` re-applies and re-reads until the row holds the value), plus `[data-challenge][data-slot="N"]` and the `a[href$="…/challenge/1"]` href instead of prose. Participants were already one per spec (25115030 / 25115031). One shell detail worth keeping: `execFileSync('pnpm', …)` fails with ENOENT inside the Playwright worker on Windows, so the helper goes through `execSync`.
  - [x] Replace eye-verified rows (slot 10 portrait match, slot 23 spectrum) with fixture assertions on generated artefacts. `[C]`
    verified-here: `vitest run tests/unit/q10.test.ts tests/unit/q23.test.ts` → 35 passed. Q10: `readFace()` parses mole/scar/parting geometry out of the served `doll.svg` and each of the six cells of the served `register.svg` (different scales, 2.2x vs 1.15x), then asserts exactly one cell matches the doll, that cell's printed file label equals the answer, and every other cell differs in exactly one mark — for three rolls. Q23: the served WAV is decoded at 3–3.8 kHz (reads `DANIEL  BOX <n>`) and at 300–2400 Hz (all blanks), and the answer is absent from the file bytes. Mutation check: painting the right-cheek mole on the left and lowering `paintText` to 800 Hz makes 3 tests fail (both new ones plus the older name/box reader); reverting restores 35 passed.
    deviation: none — but note the earlier rows said "UI by eye" because the SVG *rendering* was never parsed before. `CHALLENGE-AUDIT.md` rows 10 and 23 now state what the unit test actually proves.

- **m1.6.4 Make the unit gate runnable again (added this pass)**
  **Why:** measured on this host, one `crypto.subtle.sign` costs 2.1 ms (2000 signs in 4212 ms), so the roster-wide tests (116 participants, 3,480 combinations) ran for 25–450 s. With `testTimeout: 30_000` a *different* set of four or five tests timed out on every run, so `pnpm test` was not a gate at all — it was a lottery.
  - [x] Raise `testTimeout` to 120 s, cap `maxWorkers` at 4, and give the full 3,480-combination sweep its measured 600 s budget. `[C]`
    verified-here: `npx pnpm@12.11.2 test` → "Test Files 53 passed, Tests 615 passed (615)"; before the change the same command failed 4–9 files per run from timeouts alone.
  - [ ] needs-verify: confirm the same suite finishes in CI (ubuntu) inside the M2.1.2 six-minute budget. `[P]`
- [x] Confirm `pnpm typecheck` after deleting dead modules; the tsgo dev preview may surface new errors once files disappear. `[C]`
  verified-here: `pnpm typecheck` (`tsgo --noEmit`) → exit 0, no output, on the post-deletion tree (75 modules under `src/lib`). Re-run as part of every CI `verify` job.

---

## Phase 2 — Preventive: gates for a project that is live for 3 hours at a time

A CTF is unforgiving: a defect has a 3-hour window and no second chance. Every
gate below must run before an event, not only on push.

### M2.1 CI that covers the failure modes

- **m2.1.1 Add the missing jobs**
  - [x] `lint` job: adopt Biome (TS + Astro) with `--error-on-warnings`; baseline the current count and ratchet down. `[P]`
    verified-here: Biome 2.6.8, `biome.json` with the `recommended` preset, `pnpm lint:ratchet` in CI. Baseline `docs/LINT-BASELINE.json` → 279 files, **0 errors**, 181 warnings, 14 infos. Proof of teeth: a planted `.ratchet-probe.ts` → `lint ratchet failed … noUnusedVariables: 0 allowed, 1 found` and `--update` refuses (`0 → 1`); deleting it → `lint ratchet ok`. The 14 pre-existing errors were fixed in code (assignment-in-expression in Q14/Q26/ledger/provenance, callback-return in audio/archive-viewer/spectrogram/q30, `describe` callback in the challenge factory, missing `<title>` in `public/favicon.svg`), not baselined.
    deviation: two of the three claims in this bullet do not hold as written. (1) Astro is **not** linted: Biome has no Astro parser and its `noUnusedVariables` autofix rewrote frontmatter it could not see the template uses of — it renamed live variables to `_name` and deleted a `Layout` import, which broke `pnpm build` (`Failed to prerender /replay/: Layout is not defined`). All `.astro` edits were reverted and `**/*.astro` is excluded; `astro check` covers those files. `*.css` is excluded too (the CSS parser rejects Tailwind v4 `@theme inline`). (2) The gate is the ratchet, not `--error-on-warnings`: 181 pre-existing warnings would have failed every build, so errors must be 0 and warnings may only fall. Two `--write` passes removed 62 unused imports and 18 unused variables (516 → 443 → 181 warnings) before the baseline was recorded.
  - [x] `e2e` job: Playwright against a built worker (`wrangler dev`) with a wiped D1, `--workers=1` for determinism. `[P]`
    verified-here: the `e2e` job in `.github/workflows/ci.yml` copies `.env.example` to `.dev.vars`, runs `db:reset:local`, builds, caches Playwright by lockfile hash, then runs `pnpm test:e2e` with `PW_BUILT=1`. `playwright.config.ts` switches its `webServer.command` to `wrangler dev --port 4321` in that mode and disables `reuseExistingServer` in CI so a stale server cannot mask a build fault. Run locally against this host's build: **14 passed, 0 retries, 1.5 min** (dev-server baseline 3.5 min). `workers: 1` was already pinned in the config.
  - [x] `coverage` job: `vitest --coverage`, floor recorded in `docs/TESTING.md`, fail below. `[P]`
    verified-here: `node scripts/coverage-gate.mjs` → `coverage ok: statements 46%, branches 44.03%, functions 35.5%, lines 46.57% (floor identical)`. Floor lives in `docs/COVERAGE-BASELINE.json`; `--update` refuses to lower it (`refusing to lower the floor: …`, exit 1, verified by editing a metric down). Scope is `src/lib/**` in the **unit** project only — the workers project runs in workerd and aborts v8 coverage with `__vitest_stopV8Coverage`, so those tests gate through `pnpm test` instead; that limitation is stated in the script header, the JSON `scope` field and `docs/TESTING.md`.
  - [x] `migrations` job: apply all migrations to a fresh SQLite, then run `drizzle-kit generate` and fail if it produces a diff. `[P]`
    verified-here: `node scripts/check-migrations.mjs` → `migrations applied to an empty database (5 folders)` then `no drift: 5 migrations describe src/lib/db/schema.ts (No schema changes, nothing to migrate)` exit 0. It uses a scratch `--persist-to` directory so the developer's `.wrangler` state is untouched, and deletes any migration the drift check generates.
- **m2.1.2 Make the gates honest**
  - [x] Remove `continue-on-error` anywhere it exists; a gate that cannot fail is not a gate. `[P]`
    verified-here: `grep -rn "continue-on-error" .github/` → no match. There was none to remove; the rewritten workflow adds none, and every job fails on its own command's exit code.
  - [x] Cache pnpm store and Playwright browsers; target < 6 minutes wall clock. `[P]`
    verified-here: every job uses `actions/setup-node@v7` with `cache: 'pnpm'` (store), and the `e2e` job caches `~/.cache/ms-playwright` on `hashFiles('pnpm-lock.yaml')` with an OS-scoped restore key. The sub-6-minute target applies to the `verify` job, which runs types, astro check, tests, build and five gates; the built-worker e2e run alone measured 1.5 min here.
  - [x] Add `pnpm build` artifact size report; fail on > 10% growth over base. `[P]`
    verified-here: `node scripts/build-size.mjs --check` → `build size ok — 1749.7 KiB total, 2 sections` (client 79797 B, server 1711921 B; base in `docs/BUILD-SIZES.json`). Teeth: `head -c 20000 /dev/zero > dist/client/_probe.bin` → `client: 77.9 KiB → 97.5 KiB (+25.1%, ceiling 85.7 KiB)` exit 1; removing the file → exit 0. A new top-level entry in `dist/` fails as `new artifact … with no recorded base`; `--update` refuses growth beyond the tolerance without `--force`.
- **m2.1.3 Contract freeze**
  - [x] Snapshot every route (`method`, `path`, `auth required`, `status codes`) into `tests/contracts/routes.json`; fail on removal. `[P]`
    verified-here: `node scripts/route-contract.mjs` → `route contract ok — 44 routes (27 session-gated)`. `method`/`path`/`auth` are derived from `src/pages`; `statuses` are read out of each `json(`/`adminJson(`/`new Response(`/`redirect(` call by a paren-walking scanner that skips string literals, and `200`/`302` are added only where the framework produces them implicitly. The check is set equality in both directions, so a removed route fails and an undeclared one fails; a recorded status that no longer appears in the source fails too. Underscore-prefixed files are excluded the way Astro excludes them (that removed `case/photo/_altered.ts`, which is a helper, not a route).
  - [x] Assert no route serves `privateData`, `answer`, `ownership` or a seed in its serialized body (unit test over the public projection). `[P]`
    verified-here: `vitest run --project=unit tests/unit/public-projection.test.ts` → 4 passed. Covers all 30 slots for rolls 1/58/116: no forbidden key (`privateData`, `answer`, `ownership`, `ownershipMap`, `attributionAnswer`, `seed`, `challengeSeed`, `eventKey`, `participantSeed`) at any depth, no *other* participant's personalised answer in the payload, no assigned attribution answer on any attribution slot, and byte-identical output across two generations. Mutation check: spreading `privateData` into `getPublicChallengeData`'s result makes 3 of the 4 tests fail.
    deviation: "the answer never appears" is not an invariant this casebook has and cannot be one. Slot 4's registry index is a five-row lookup whose point is finding the right row, and slot 1 prints the player's own codename; both put the answer string in `publicData` by design. The test asserts what actually protects the event — another player's personalised answer never appears — and the exception is recorded in `docs/ANSWER-MODEL.md`.

### M2.2 Secret and bundle hygiene

- [x] Add `scripts/scrub-bundle.mjs` to CI: fail if `dist/client` contains `EVENT_SECRET`, `ADMIN_SECRET`, `RATE_LIMIT_SECRET`, any ownership map, or any answer string. `[P]`
  verified-here: `pnpm check:bundle` (TypeScript, `scripts/scrub-bundle.ts`, because generating answers needs the challenge engine and `tsx` is already the runner for `scripts/*.ts`) → `client bundle clean — 15 files, 30 answers, 3 dev secret values, 6 forbidden names`. Answers are not a static list: all 30 are regenerated for one synthetic participant, so a hardcoded answer added later is covered without editing the script. Teeth: appending `const leak = "JOSIAH MARROW";` to a bundle asset → `_astro\Q08…js: contains the slot 4 answer "JOSIAH MARROW"` exit 1. The live `.dev.vars` values are searched too, which is the leak a name-only scan misses.
- [x] gitleaks pre-commit + CI; allowlist `tests/**` fixtures only. `[P]`
  verified-here: `.gitleaks.toml` extends the default ruleset with three rules this project can actually violate (64-char hex key, `wrangler secret put` with an inline value, a real value in `.dev.vars`) and allowlists only fixtures, `.env.example` placeholders, the planning/evidence documents and the lockfile — nothing in `src/` or `scripts/`. `.githooks/pre-commit` runs `gitleaks protect --staged` against the index; enabled here with `git config core.hooksPath .githooks` and observed running on the commit that added it. The `security` job scans the **whole history** (`fetch-depth: 0`), not just the diff, because a secret committed months ago is still live.
  needs-verify: gitleaks is not installed on this host, so the hook took its documented skip path (`gitleaks not installed — skipping local secret scan (CI still scans)`) and the CI action has not executed. Install it locally and run `gitleaks detect --config .gitleaks.toml` once to confirm the ruleset is quiet on a clean tree.
- [x] Assert `.dev.vars` and `events/**/access-codes.csv` are gitignored and absent from every commit (`git log --all --name-only` check in CI). `[P]`
  verified-here: `node scripts/check-gitignore.mjs` → `credential hygiene ok — 3 paths ignored, absent from 489 committed paths in every ref`. Three claims, not one: `git check-ignore` (a plain `git add -A` cannot stage them), a walk of every path in every ref (a `git add -f` in the past would show up), and `git ls-files` (still-tracked files). `backups/` is covered too, because a dump carries rolls, scores and submission history.
- [x] Add a dependency audit job (`pnpm audit --prod`) with an allowlist file carrying a reason and an expiry date per entry. `[P]`
  verified-here: `node scripts/audit-deps.mjs` → `dependency audit ok — 28 advisory(s) across 6 package(s), all allowlisted (13 moderate, 13 high, 2 low)`. `docs/AUDIT-ALLOWLIST.json` is keyed by **package** and lists ids explicitly, so a *new* advisory on an already-accepted package still fails; every entry carries a reason and `expires: 2027-02-28`. Teeth: shortening `vite`'s id list and back-dating its expiry → 5 problems reported (`allowlist entry expired on 2020-01-01` plus four `new advisory on an allowlisted package`), exit 1. Stale entries are reported for removal rather than ignored. The advisories themselves are real and are tracked for the Astro/vite upgrade in m3.1.2, not dismissed.

### M2.3 Event-day rehearsal as a test

- [x] Script `scripts/rehearse-event.ts`: create event, seed 20 players, log in, solve slots 1-30 for one player, take a hint, submit a foreign answer, disqualify, freeze, publish results, export replay. `[P]`
  verified-here: `pnpm rehearse` → `rehearsal passed — event rehearsal-mwuyryp5`, exit 0, 37 assertions, no failures. It drives the real worker over HTTP (`wrangler dev` on a spare port, D1 `--local`), not the route modules: 20 seeded players, admin login, `READY→LIVE` with a second start rejected (409), player A solves slots 1-30 with a hint on slot 3 (the solve after it records `hintUsed`), player B submits player A's answer on slot 8 and slot 15 → two strikes on different challenges → `disqualified`, the eliminated player then gets 403 on both submit and hint, `freeze`/`review`/`publish` each accepted once and 409 on repeat, `/api/leaderboard` serves 19 standings with the disqualified player absent, `pnpm replay:export` writes standings, and the event row is deleted with every child row. Rate-limited submits are paced by the `retry-after` header (`/api/submit: resumed after 1 rate-limit wait(s)`), so a live-event throttle cannot make the rehearsal flaky. Script exits non-zero on any failed assertion.
- [x] Run it nightly in CI against a fresh D1; any failure blocks release. `[P]`
  verified-here: `.github/workflows/ci.yml` job `rehearse` — `schedule: cron '0 2 * * *'` + `workflow_dispatch`, 20-minute timeout, fresh D1 via `pnpm db:reset:local` (each run also creates its own event slug and deletes it in step 7, so nothing leaks between runs), `cp .env.example .dev.vars` for the three secrets, `pnpm build` first, and no `continue-on-error`. It is nightly-only rather than per-PR on purpose: a 13-minute job on every PR gets bypassed within a week. Because it is scheduled, it cannot block a release by itself — the blocking gate is the `verify` job's unit/worker/e2e suites; this one is the release *rehearsal*.
- [x] Assert every transition (`READY→LIVE→FROZEN→REVIEW→RESULTS_PUBLISHED`) is idempotent under double invocation. `[P]`
  verified-here: `vitest run --project=workers tests/workers/event-state.test.ts` → 16 passed, including "is idempotent under double invocation: one transition, one audit row" (each of start/freeze/review/publish run twice: state moves once, `admin_actions` gains exactly one row) and the rehearsal's live 409 assertions on start, freeze, review and publish.
- [x] Assert lazy expiry: an expired LIVE event freezes on the next request and only once (conditional `WHERE state='LIVE'`). `[P]`
  verified-here: `vitest run --project=workers tests/workers/event-state.test.ts -t 'automatic lazy expiry'` → 2 passed: "freezes an expired LIVE event, audits exactly once, idempotent under repeat" and "does not freeze a still-running LIVE event". The transition is a conditional update (`WHERE state='LIVE'`), so two concurrent requests produce one `UPDATE … changes=1` and one audit row; the loser sees `changes=0` and returns the frozen row rather than a second audit.

### M2.4 Data safety

- [x] `pnpm db:export` writing a full JSON dump (events, participants, submissions, solves, audit) with a version field. `[P]`
  verified-here: `pnpm db:export --out backups/dev-smoke.json` → 15 tables, 228 rows, `formatVersion: 1` (`events=1 participants=116 challenges=30 sessions=46 admin_sessions=9 submissions=2 solves=1 hint_usage=1 anti_cheat_events=0 first_bloods=1 challenge_bypasses=0 announcements=3 admin_actions=9 login_rate_limit=3 admin_login_rate_limit=1 d1_migrations=5`). The table list is read from `sqlite_master`, so a table added later is exported without editing the script; unknown tables land after the known ones in dependency order.
- [x] `pnpm db:restore <file>` into local D1; test round-trip equality. `[P]`
  verified-here: `pnpm db:restore backups/dev-smoke.json` → refuses (exit 1, "refusing to overwrite data: …") until `--yes`; with `--yes` → "restored 228 rows into case-files-db — every table matches". Round trip: export → restore → export again → `canonicalDump(a) === canonicalDump(b)` → `true`. `vitest run tests/unit/db-dump.test.ts` → 6 passed (unknown `formatVersion` refused, parents-before-children ordering, `'` escaping, delete-children-first/insert-parents-first SQL, canonical comparison ignoring row order and `exportedAt`).
- [x] Document D1 time-travel restore (`wrangler d1 time-travel`) in `docs/RUNBOOK.md` with the exact command and retention window. `[P]`
  verified-here: `docs/RUNBOOK.md` written; retention **7 days Free / 30 days Paid** from <https://developers.cloudflare.com/d1/reference/time-travel/>; `wrangler d1 time-travel info case-files-db --local` was run and answers "This command acts on remote D1 Databases", so the runbook says remote-only.
  needs-verify: the two `time-travel restore` invocations are documented, not executed — they need a deployed database and Cloudflare credentials.
- [x] After each real event, archive the dump plus the leaderboard export to cold storage; state it in the runbook. `[P]`
  verified-here: `docs/RUNBOOK.md` §4 gives the four steps (`db:export --remote`, `replay:export <slug>`, copy both into `events/<slug>/` on organiser storage, delete nothing from Cloudflare); `scripts/event-checklist.md` §6 now opens with that step and points at the runbook. `backups/` added to `.gitignore` because the dumps carry roll numbers, scores and submission history.

### M2.5 Observability that survives a live window

- [x] Structured logs at every state transition and admin mutation with `event_slug`, `actor`, `action`, `result`. `[P]`
  verified-here: `src/lib/observability/log.ts` emits one JSON line per action; `audit()` in `src/lib/event/state.ts` now writes the `admin_actions` row **and** the log line in one function, so a new transition cannot be audited without being observable (5 call sites: transition, start, duration change, extend, auto-freeze). Admin mutations log at the route that knows the action: `admin.advance.<action>`, `admin.freeze`, `admin.extend`, `admin.announce`, `admin.bypass`, `admin.reset_session`, `admin.login` (ok / 401 / 429), `admin.logout`; `submit` logs `durationMs`, `outcome` and `slot` (never the answer); `live.sync` logs a failure the fallback would otherwise hide. `grep -rn "logEvent(\|logError(" src | wc -l` → 20 call sites. Fields are typed `Record<string, string | number | boolean>` and the module documents what must never be logged; a `rollNumber` or answer would be visible in review.
- [x] Alert on: login failure rate > 30% in 5 min, submit 5xx > 1%, D1 errors, SSE connection failure rate. `[P]`
  verified-here: `docs/ALERTS.md` defines A1–A5 with the log-stream SQL for each, the ratio floor that stops a quiet night paging on two typos, and what is deliberately not alerted (429s, incorrect submissions, socket disconnects). Every field the rules read is emitted by the code above; the queries run against the same JSON lines `wrangler tail --format json` prints, documented in `docs/RUNBOOK.md` §2.
  needs-verify: attaching the rules to the Better Stack/Logpush account is an account action (owner login), not a repo change. Until then the alerts are defined and the signals are shipped, but nobody is paged. Also note the plan's "SSE failure rate" is narrowed to `live.sync` failures: a socket-level disconnect is covered by the SSE and polling fallbacks and by design must not consume the error budget (`docs/SLO.md`).
- [x] Add a `/api/health` endpoint reporting D1 reachability and current event state; point Better Stack at it every 60 s. `[P]`
  verified-here: `tests/e2e/health.spec.ts` → 3 passed: `/api/health?event=<slug>` answers 200 with `cache-control: no-store`, `status: "ok"`, `db: "ok"`, `service: "case-files-ctf"`, a numeric `latencyMs`, and `event: { slug, state, remainingSeconds }` with a state in the published enum; `event: null` without `?event=` (this app has no "current event" concept — every route is slug-scoped, so the probe does not invent one); and no `seed`/`answer`/`rollNumber`/`password` anywhere in the body. It returns **503** when `SELECT 1` fails, so a monitor alerts on status alone. `pnpm check:routes` → 44 routes, and `tests/contracts/routes.json` now records `[200, 503]` for this path so the frozen-surface test covers the degraded response too.
  needs-verify: the 60-second monitor is a Better Stack resource; the interval and the 2-failure rule are written down in `docs/ALERTS.md` for whoever owns the account.
- [x] Publish `docs/SLO.md`: availability 99.9% during a live window, p95 submit 300 ms, p95 page 800 ms. `[P]`
  verified-here: `docs/SLO.md` — three objectives with target, measurement, and consequence; the 99.9% of a 3-hour window is 10.8 s, which is stated plainly (and against the 60 s probe interval) instead of being smoothed into a 30-day rolling average that has no load to average; S2 is computed from the `durationMs` field the submit route now emits, S3 from zone analytics for `text/html`. It also lists what is explicitly *not* an SLO — WebSocket liveness, which must not consume budget while the SSE/polling fallback works.

---

## Phase 3 — Perfective: newest stack and lower cost per player

### M3.1 Finish the absorbed upgrade list

**Why:** `drizzle-orm`/`drizzle-kit` are `1.0.0-rc.4` (a release candidate in a
shipped dependency chain), the type checker is a `7.0.0-dev` preview, and React
packages may still be installed for a project with zero JSX.
**Done when:** no RC/dev build carries a runtime path, and the lockfile diff is
reviewed group by group.

- **m3.1.1 Delete first, then upgrade**
  - [ ] Confirm and remove unused packages (`react`, `react-dom`, `@astrojs/react`, `@types/react*`, `@astrojs/check` if redundant, `better-sqlite3` if unit tests can run on the D1 driver). `[F]`
  - [ ] Remove the `better-auth` tsconfig path and `jsx` settings if no JSX remains. `[F]`
  - [ ] Run `pnpm install --frozen-lockfile` and the full suite after each removal. `[F]`
- **m3.1.2 Version hops, one PR each**
  - [ ] Drizzle 1.0 stable when published: `drizzle-kit up`, diff the generated SQL against the 5 existing migrations, then apply locally, then remotely. `[F]`
  - [ ] TypeScript: replace `@typescript/native-preview` + `tsgo` with the stable compiler once `astro check` supports it; keep a single tool. `[F]`
  - [ ] Astro / `@astrojs/cloudflare`: stable pairs only; bump `compatibility_date` only after a full e2e pass. `[F]`
  - [ ] Drop `tsx` if native `node script.ts` works. (Node 26 in `engines`, CI, Docker, README and CONTRIBUTING landed in m1.1.1.2.) `[F]`
- **m3.1.3 Policy**
  - [ ] `docs/STACK.md`: supported ranges and the rule "no RC on a runtime path". `[F]`
  - [ ] Renovate config grouping Astro, Cloudflare and Drizzle separately; auto-merge only patches with green CI. `[F]`

### M3.2 Cut the live-update cost

**Why:** SSE re-queries D1 every 4 s per client. At 195 players that is ~49
queries/s sustained, billed per row read, for a payload that changes rarely.
**Done when:** D1 reads per connected client drop by an order of magnitude with
no missed events.

- [x] Measure: count D1 queries per 10-minute event with 50 simulated clients; record in `docs/PERF.md`. `[F]`
  verified-here: `scripts/load-live.ts` (`pnpm load:live`) seeds an event, starts `wrangler dev`, opens N clients on one transport and reads the isolate's own counter (`/api/health?stats=1`, `src/lib/observability/db-stats.ts`) every 5 s, so the connect burst and the steady state are reported separately. Measured per client per minute, steady state: WebSocket 0.68, SSE **46.05**, polling **47.14** (30 clients/60 s, 10 clients/60 s, 20 clients/60 s). A 10-minute window is unnecessary and would only average the connect cost further away: the slope after 10 s is flat, which is the property being asserted. At the plan's 50 clients the pre-change cost is ~2,350 statements/minute (~39/s) with SSE reachable — the plan's ~49 queries/s estimate was low, and it was zero for the socket path.
- [x] Replace polling with DO-based fan-out (`EventLive` already exists) or a 60 s cursor poll with conditional reads (`WHERE version > ?`). Keep the poll fallback. `[F]`
  verified-here: `src/pages/api/events/stream.ts` now proxies the DO's WebSocket into `text/event-stream` (new `openLiveUpgrade()` in `src/lib/live/index.ts`); SSE measured **46.05 → 2.13** queries per client per minute (22×). The pre-DO per-tick D1 read is kept as the fallback for a refused upgrade, because a broken live channel must still leave a working page. The polling fallback now ticks at **30 s** (`src/scripts/live-feed.ts`) and measured **47.14 → 8.36** (5.6×); nothing is missed because cursors make each read conditional, and a poll is dominated by session auth (3 statements) rather than by the update read (2), which is why the interval was the lever and not the query. `docs/PERF.md` records both the numbers and the three caveats (per-isolate counters, statements not rows, dev-server latency).
- [x] Add a `Cache-Control: no-store` audit on every authenticated route; nothing player-specific may be cached. `[F]`
  verified-here: the rule lives in the middleware (`src/middleware/index.ts`) rather than in each route, so a new page cannot forget it: any response to a request that resolved a session gets `cache-control: no-store` and loses `etag`/`last-modified` (a 304 would hand back the cached body without re-running the request). `tests/e2e/caching.spec.ts` → 2 passed: `/{slug}/home` and `/api/session` both carry `no-store` and no validator. The audit covers every route that can produce a personalised body because it keys on the resolved session, not on a list of paths.
- [x] Add `ETag`/`If-None-Match` on static case artifacts that never change after generation. `[F]`
  verified-here: `src/lib/http/conditional.ts` (`conditionalJson`) emits a weak validator over the exact bytes and answers 304 for a matching `If-None-Match` — including a validator list, the strong form of a weak tag, and `*`. Applied to `/api/leaderboard`, the one public generated artefact that is built per request; `tests/unit/conditional-json.test.ts` → 5 passed (first request, hit, list/strong/wildcard, miss after a change, no collision) and `tests/e2e/caching.spec.ts` → 304 with an empty body against a published event. Prerendered artefacts (`/replay/challenges.json`, `public/`) already get a platform ETag from the assets layer.
- [x] Load test 195 concurrent players with `scripts/rehearse-event.ts`; publish p95 and query counts. `[F]`
  verified-here: `pnpm load:live -- --clients 195 --seconds 90 --mode mixed` → 176/176 WebSocket clients open (16 SSE, 3 poll), 777 frames delivered, **0 transport errors**, 1,204 D1 statements in 110 s (10.9/s) and **0.21 per client per minute** steady state; `/api/events/updates` p95 3.8 s under 195 sockets on the dev server (recorded as a regression signal, not an SLO — `docs/SLO.md` owns the player-facing numbers).
  deviation: the load profile lives in `scripts/load-live.ts`, not in `rehearse-event.ts`. The rehearsal is a correctness sequence and paces itself against the submission rate limiter (13 minutes, 37 assertions); mixing N clients into it would make both slower and less clear. They share `scripts/lib/harness.ts` (client, seeding, server lifecycle, cleanup), so the Windows `.cmd`-shim and `--command` quoting fixes apply to both.

### M3.3 Make Q26 fast

- [x] Profile the 400-file enumeration (35 s local): count queries, bytes and CPU per file. `[F]`
  verified-here: `pnpm profile:q26 -- --files 400` (new script, `scripts/profile-q26.ts`) seeds an event, starts `wrangler dev` on a spare port, logs one player in, sweeps all 400 `/{event}/evidence/26/P-NNNN.txt` and reads the isolate's own D1 counter before and after — so the auth and gate reads are counted, which is how the number stays honest. First run: **12.58 s sequential, 31.45 ms/file median, 4.00 D1 statements per file, 104.9 KiB of evidence, 0 non-200**. The 35 s figure in `CHALLENGE-AUDIT.md` was this loop on an older build plus a browser; the profile is now the record.
  deviation: the plan calls it "the 400-file enumeration (35 s)" without saying what was timed. The honest answer is that the route was never the cost — the *auth chain* was. `findValidSession` read session → participant → event as three sequential D1 queries on every authenticated request, and the route added a fourth (`getEventRoster`) plus a full challenge re-derivation.
- [x] Add an index or precomputed map for the role-file lookup; keep the same answer and story. `[F]`
  verified-here: no index was needed — the artefact builder is an O(1) `array.indexOf` over four numbers, and indexing it would have optimised 0.02 ms of a 31 ms request. What the request actually repeated was *derivation*: `src/lib/challenges/instance-cache.ts` (new) memoises `generateChallengeForParticipant` and `getEventRoster` per isolate in a 2,000-entry LRU keyed `eventId:roll:slot:secretVersion:roster-digest`, and `/{event}/evidence/{slot}/{name}` uses it. Answers are unchanged by construction (generation is deterministic) and pinned by six new tests in `tests/unit/instance-cache.test.ts`: same bytes as an uncached generation, identity on hit, participants apart, events apart, and a changed roster misses instead of serving a stale attribution answer. The roster digest is what makes that last one safe — a roster edit invalidates every cached instance for that event.
  The decisive change was one line of SQL: `findValidSession` (`src/lib/auth/sessions.ts`) now resolves session+participant+event in **one join** instead of three sequential reads. It runs on every authenticated request in the app, not just Q26.
- [x] Target under 5 s local, under 2 s with warm cache; record before/after. `[F]`
  verified-here: **before 12.58 s / 4.00 statements per file → after 3.48 s cold / 3.33 s warm at concurrency 8, 1.05 then 1.00 statements per file** (`pnpm profile:q26 -- --files 400 --concurrency 8`). The <5 s target is met; <2 s is **not**, and cannot be met on this host: `/api/health` — one statement, no evidence work at all — answers in **12 ms p50**, so 400 of anything costs ≥5 s sequentially, and the sweep plateaus at 3.1–3.4 s at concurrency 8 *and* at 32, which is the dev server's throughput ceiling rather than the route's. Recorded as a deviation rather than chased by inflating concurrency. Two further changes came out of the same measurement: evidence now sends a **weak ETag** (SHA-256 of the bytes) and answers `if-none-match` with 304 and no body, and `src/middleware/index.ts` now honours a route's *explicit* `private` cache-control instead of overwriting every authenticated response with `no-store` — evidence is immutable per player (audio players re-request while seeking), and the old blanket rule had been silently discarding the route's `private, max-age=3600`. A route still cannot make an authenticated response `public`, and the default stays `no-store`.
- [x] Add a regression test that fails if the enumeration exceeds the budget. `[P]`
  verified-here: two layers. (1) The profile is a gate, not a report: `--budget-ms 8000` and `--max-statements-per-file 2` fail the run (defaults), and the `e2e` CI job runs `pnpm profile:q26 --files 400 --concurrency 8 --budget-ms 8000 --max-statements-per-file 2`. The statement count is the sharper signal — 1.0–1.05 now, 4 if the caches or the join are removed, while wall time only doubles. (2) `tests/unit/instance-cache.test.ts` asserts the cache is transparent and that a hit is cheaper than a generation, so a cache that exists but is never hit fails in `pnpm test`. `tests/e2e/caching.spec.ts` gained `evidence answers a revalidation with 304` — two statements, verified separately, because `wrangler d1 execute --command` runs only the first statement in a string (found by the test failing, not by reading the docs).

### M3.4 Keep generated artefacts cheap

- [ ] Cache per-(event, player, slot, name) artefacts in R2 with a content hash; serve identical bytes without rebuilding. `[F]`
- [ ] Assert artefact determinism: same inputs produce byte-identical output across two isolates. `[P]`
- [ ] Bound generation memory for the largest image/audio builders; measure peak RSS per request. `[F]`

### M3.5 Developer loop

- [ ] `pnpm verify` = generate-types + typecheck + astro check + test + build, one command, documented. `[F]`
- [ ] Root `Makefile` or `justfile` with `dev`, `reset`, `test`, `e2e`, `rehearse`. `[F]`
- [ ] Kill the stale-`astro dev` failure mode: `db:reset:local` refuses to run while the dev server holds the D1 files, and prints the fix. `[F]`
- [ ] Document the Windows long-path and file-lock gotchas in `docs/ONBOARDING.md`. `[F]`

---

### M3.6 Credentials and native rate limiting

**Why:** `betterstack.md` (now deleted) flagged two gaps this plan never absorbed.
PBKDF2 at 100k iterations is the Workers WebCrypto ceiling and sits below current OWASP
guidance for PBKDF2-SHA256 (600k); the stored format already carries the iteration count,
so a rehash-on-login upgrade is possible. Separately, Workers now offers a native rate
limiting binding, so the D1-backed limiter can stop writing a row per failed attempt.
**Done when:** the hash cost is a recorded decision and the limiter's hot path is not a
database write.

- **m3.6.1 Password hashing — premise corrected in m1.2.2.6**
  Measured: there is no password on the login path. `src/lib/auth/credentials.ts` compares a plain SHA-256 of the participant's randomly generated access code (high entropy, behind the per-IP and per-account limiter) or, on the dev roster, the roll number. The PBKDF2 module this task was written around (`src/lib/auth/password.ts`, 100k iterations) was imported only by its own test and is deleted.
  - [ ] Record the decision in `docs/STACK.md`: the credential is a random access code compared by SHA-256 in constant time, the limiter (`LOGIN_ROLL_LIMITER`, `LOGIN_IP_LIMITER` in `wrangler.jsonc`) is the compensating control, and no PBKDF2/Argon2 path exists to upgrade. `[F]`
  - [x] ~~If Argon2id: one migration path (old PBKDF2 verified, then rehashed on next login) plus a test with a fixture hash from each version.~~ not applicable — no PBKDF2 hash is stored anywhere; the module was dead (m1.2.2.6). `[F]`
- **m3.6.2 Rate limiting**
  - [ ] Move the attempt counter to the native `ratelimits` binding; keep the D1 table only as the audit trail. `[F]`
  - [ ] Test that a blocked attempt still lands in the audit trail and that a successful login clears nothing it should not. `[P]`


## Phase 4 — Widening: from one good event to a repeatable product

### M4.1 Real assets instead of code-generated placeholders

**Why:** the absorbed asset list said every artefact is generated at request time; recorded
voices and photographed plates are what separate a demo from a case that feels
real. Per-player data stays generated and is composited on top.
**Done when:** Q18/Q23 audio and the Q7/Q10/Q16/Q25 plates use recorded sources,
with the generated layer unchanged.

- [ ] Record Q18 voicemail and Q23 tape (two voices); keep Morse and the >3 kHz spectrum text mixed by code. `[W]`
- [ ] Photograph or licence the black-and-white plates: Q7 (seven figures), Q16 (six figures, altered), Q10 doll plus six 1978 portraits, Q25 1960s group. `[W]`
- [ ] Scan Mira's notebook pages for Q3, Q20, Q27; keep the faded-ink and torn-key logic in code. `[W]`

- [ ] Add an asset pipeline: source file → derivative per player → content hash → R2 key; document rights per asset in `docs/ASSET-RIGHTS.md`. `[W]`
- [ ] Replace `challenges/shared/portrait.svg` generation only where a real photo exists; keep the SVG path as the fallback for dev. `[W]`
- [ ] Optional polish once the recorded assets land: a room-tone loop and paper/typewriter textures behind the artefacts. `[W]`

### M4.2 Play formats beyond one 3-hour solo event

- [ ] **Practice mode**: slots 1-10, fixed seed, no scoring, no leaderboard, rate-limited per IP. `[W]`
- [ ] **Team events**: 2-4 players share a session with an explicit captain; scoring unchanged; attribution answers must still map to one roll. `[W]`
- [ ] **Replay for real events**: expose `pnpm replay:export` for any finished event, not just the dev one. `[W]`
- [ ] **Roster beyond 195**: expand the codename pool with a documented collision-free generator; raise the cap and test uniqueness at 1,000. `[W]`
- [ ] **Multi-event hosting**: one deployment serving several events with per-event secrets (`SECRET_VERSION_BINDINGS` already supports versions). `[W]`

### M4.3 Operator surface

- [ ] Admin live view: per-slot solve rate, median time, stuck players, hint usage, strike count. `[W]`
- [ ] One-click "announce to all" with preview and undo window. `[W]`
- [ ] Post-event report generator: distribution, hardest slot, most-used hint, disqualifications, CSV export. `[W]`
- [ ] Pre-flight check page: migrations applied, secrets set, event in READY, 30 challenge rows consistent, artefacts generating. `[W]`

### M4.4 Accessibility and reach

- [ ] WCAG 2.2 AA on player pages: keyboard-only solve of slot 1, focus order, contrast, labels. `[W]`
- [ ] Every image artefact carries alt text describing what a player may inspect; audio artefacts ship a transcript only after the slot unlocks. `[W]`
- [ ] Reduced-motion and no-JS behaviour: the app already uses native form POSTs — prove it with JS disabled. `[W]`
- [ ] Mobile layout pass on the challenge page, archive viewer and ledger. `[W]`
- [ ] Language: keep English, but extract player-facing chrome strings so a future locale does not fork the pages. `[W]`

---

### M4.5 The post-event wrap was never executed

**Why:** the build spec's Phase 17 (review → publish → archive) has no evidence of
ever running. `PROGRESS.md` records P0–P16 ✅ and stops. That is the phase where a
live event actually ends: freeze, review the anti-cheat log, adjust standings,
publish, then sanitise the static archive. Until it runs once, the last hour of a
real event is unscripted.
**Done when:** a rehearsal event goes `LIVE → FROZEN → RESULTS_PUBLISHED` with the
archive live and provably secret-free.

- [ ] Rehearsal run of the full wrap on a seeded event: `FROZEN` → review `anti_cheat_events` → manual standing adjustment (audited) → `RESULTS_PUBLISHED`, with each transition asserted in an e2e test. `[C]`
- [ ] Private CSV export (participants, scores, solves, timing) written outside the repo, with a test that it is never committed. `[W]`
- [ ] `pnpm replay:scrub` proven on the post-event archive, and the published archive walked end to end with the backend stopped. `[W]`


## Phase 5 — Depth: make each slot and each rule defensible

### M5.1 Per-slot rigour

- [ ] For each of the 30 slots, a `challenges/<slot>/README.md`: mechanic, answer derivation, personalisation, hint ladder, false-positive cases, how it was verified. `[D]`
- [ ] Answer normalisation: one shared rule (`validation/answer.ts`) already exists — add a fixture per slot with accept/reject cases (case, spacing, dashes, Hindi digits). `[D]`
- [ ] Difficulty calibration: measure median solve time per slot from a seeded 20-player run; assert the ramp is monotonic within the documented bands. `[D]`
- [ ] Red-herring budget: no slot may require guessing; each must have at least one deterministic path, stated in its README. `[D]`
- [ ] Accessibility of each puzzle: confirm every clue is reachable by screen reader users or has an equivalent. `[D]`

### M5.2 Anti-cheat depth

- [ ] Timing model: flag submissions under 3 s after unlock for review (never auto-punish). `[D]`
- [ ] Collusion graph: group players whose answer sequences correlate above a threshold; show in admin, keep out of the player UI. `[D]`
- [ ] Ownership map coverage: every attribution slot must have a map; assert at event start and refuse to start otherwise. `[D]`
- [ ] Strike policy test matrix: own answer, foreign answer once, foreign twice on different challenges, foreign twice on the same challenge (idempotent), eliminated player blocked from submit and hint. `[D]`
- [ ] Post-event plagiarism report: normalise all submissions, cluster identical answers on fixed slots, export CSV. `[D]`

### M5.3 Hint and scoring depth

- [ ] Hint content review: each hint must reduce search space without revealing the answer; test by asking "could a player answer from the hint alone". `[D]`
- [ ] Hint market: the absorbed `hint_marketplace.ts` is dead; either adopt a per-slot hint ladder in `src/lib/hints` or delete the file. `[D]`
- [ ] Scoring invariants test: base monotonicity, time factor floor at 0.5, hint halving once, absolute floor at 0.25×base. `[D]`
- [ ] Recompute path: `recomputeParticipantScore` must equal the incremental score for 100 random solve orders. `[D]`

### M5.4 Story and content depth

- [ ] Continuity check: the casebook text, codename switch at Q29 and the Continuity ending must agree with each generated artefact. `[D]`
- [ ] Planted-error slot 24: assert the miscopied value matches the player's own earlier answer. `[D]`
- [ ] Slot 28 ledger and slot 29 VERIFY: assert verdicts and the Vigenère countersign are deterministic for 116 players. `[D]`
- [ ] Ending state: after slot 30 the chrome and home must not offer a solved slot again. `[D]`

---

## Phase 6 — Enterprise: run this as a service, not a one-off

### M6.1 Live-event operations

- [ ] `docs/RUNBOOK-EVENT.md` per the `devops-cloud` template: pre-flight, start, monitor, freeze, extend, bypass, publish, archive, rollback. `[E]`
- [ ] Incident runbook: D1 outage, secret leak, mass login failure, SSE storm, event clock error. Each with detection, decision tree, and a "do not do" list. `[E]`
- [ ] On-call: one named person per event window, escalation contact, comms template for players. `[E]`
- [ ] Game-day rehearsal with 50 real users before the next real event; record every fault. `[E]`

### M6.2 Security programme

- [ ] `docs/THREAT-MODEL.md`: player, cheater, event operator, Cloudflare platform; assets = answers, ownership maps, secrets, personal data. `[E]`
- [ ] Penetration test focused on: answer leakage in bundles, session fixation, admin CSRF, IDOR on evidence, rate-limit bypass by IP spoofing. `[E]`
- [ ] CSP with nonces (the old defect said the only CSP was dead code); verify with a report-only phase first. `[E]`
- [ ] Per-route rate-limit matrix documented and tested; assert `X-Forwarded-For` cannot evade. `[E]`

### M6.3 Data protection

- [ ] Participant data inventory: roll number, access code hash, IP hash, submissions. State purpose and retention. `[E]`
- [ ] Retention job: delete participant data 90 days after an event unless the organiser opts in to keep it. `[E]`
- [ ] DPDP-style notice at login: what is stored, why, how to request deletion. `[E]`
- [ ] Export/erasure request path for an organiser, with a test. `[E]`

### M6.4 Sustainability

- [ ] Cost model per event: D1 reads/writes, R2, Workers requests, SSE minutes; publish `docs/COST.md` with the formula. `[E]`
- [ ] Budget alert at 80% of the modelled cost. `[E]`
- [ ] Alembic-style upgrade path for the challenge registry: adding a slot must not change slots 1-30 identities. `[E]`
- [ ] `docs/OPERATIONS.md`: how to add a slot, add a hint, change scoring (forbidden), rotate a secret, publish results. `[E]`

---

## 7. Execution model: waves, effort, exit gates

Effort: **S** ≤ 1 day, **M** 2–3 days, **L** 1–2 weeks, **XL** > 2 weeks (split).
A wave starts only when the previous wave's gate is green, and each wave ends with
one deploy (`wrangler deploy`) whose version id is pasted into the release note.

| Wave | Days | Objective | Majors | Effort | Gate |
|---|---|---|---|---|---|
| **W0** | 2–3 | Truth pass, dead corpus, answer-sharing holes | M1.1, M1.2, M1.3, M1.4 | S+S+M+M | `docs/DEAD-CODE.md` reports 0 dead and 0 test-only rows, and the 9 `.py` files have a decision; `pnpm test` green; no answer in page data for fixed-answer slots (test in m1.3.x) |
| **W1** | 3–4 | Operational assumptions and claim surface | M1.5, M1.6, M2.4 | M+M+M | event-day checklist exists; ownership-map coverage asserted at start; `pnpm test:e2e` green locally |
| **W2** | 4–5 | CI that covers the failure modes | M2.1, M2.2, M2.3, M2.5 | L+M+M+M | CI runs lint + e2e + bundle scrub + coverage; a deliberate secret in `dist` fails the build |
| **W3** | 5–7 | Upgrade list, live-update cost, Q26, artefacts | M3.1–M3.5 | M+L+M+S+S | betterstack list empty; DO carries live updates with no per-client D1 poll; Q26 under the measured target |
| **W4** | 8–10 | Assets, formats, operator surface, accessibility | M4.1–M4.4 | L+L+M+M | a second event format runs end to end; operator actions audited |
| **W5** | 11–13 | Depth per slot, anti-cheat, hints, story | M5.1–M5.4 | L+L+M+M | per-slot verification table filled for all 30 slots |
| **W6** | quarter | Operations, security programme, data protection | M6.1–M6.4 | L+M+M+S | runbook executed once in a rehearsal; retention and export documented and tested |

Wave rules:

1. W0 is not optional. Two of its four majors delete things (dead corpus, 179 KB
   page) and one closes a competitive-integrity hole; skipping them makes every
   later measurement noisy.
2. A wave never contains two live-event-affecting PRs. Event day is the constraint.
3. If W0's answer-sharing test cannot be written, stop: the hole is not understood
   well enough to fix.
4. Every wave closes by re-reading the §0 table and correcting any row it touched.

---

## 8. Dependencies and the critical path

```
M1.2 (dead corpus)        → M3.1 (upgrades)  → M3.4 (artefact cost)
M1.3 (answer-sharing)     → M5.2 (anti-cheat depth)
M1.4 (179 KB page)        → M4.4 (accessibility/reach)
M1.5 (event-day reality)  → M2.3 (rehearsal test) → M6.1 (operations)
M1.6 (claim surface)      → every later "tested" claim
M2.1 (CI)                 → M3.5 (dev loop)  → all later gates
M2.4 (data safety)        → M6.3 (data protection)
M3.2 (live-update cost)   → M4.2 (formats at larger scale)
```

Critical path: **M1.2 → M3.1 → M3.4**, because the upgrade list cannot be judged
while 35 unused modules still compile, and artefact cost is what a cheap agent
measures first. The competitive-integrity path **M1.3 → M5.2** is the one that
must not slip past W5: a live event run with a known answer-sharing hole is a
reputational risk, not a bug.

Do not start:

- M3.x before M1.2 — dependency upgrades on dead code are unattributable.
- M4.x before M2.1 — widening without CI is how the answered-slot class of bug
  returns.
- M5.x without the per-slot verification table, or it becomes opinions.
- M6.1 without a rehearsal (M2.3) — an untested runbook is a wish.

---

## 9. Verification harness (commands that exist today)

| Purpose | Command | Status |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | exists (`ci.yml:26`) |
| Worker types | `pnpm generate-types` | exists (`wrangler types`; `worker-configuration.d.ts` is gitignored) |
| Types | `pnpm typecheck` (`tsgo --noEmit`) | exists |
| Astro checks | `pnpm astro check` | exists |
| Unit/integration tests | `pnpm test` (`vitest run`) | exists |
| Build | `pnpm build` | exists |
| Local DB reset | `pnpm db:reset:local` (migrate + seed) | exists |
| E2E | `pnpm test:e2e` (Playwright, 7 spec files, 14 `test(` cases, `webServer` + chromium) | script and config exist; **not in CI** |
| Replay export | `pnpm replay:export` / `pnpm replay:scrub` | exists |
| Event creation | `pnpm event:create` | exists |
| **Lint** | none — no `lint` script, no ESLint/Biome config | **missing** (M2.1) |
| **Coverage** | `pnpm test -- --coverage` | **missing** (no coverage provider configured) (M2.1) |
| **Dead-code report** | `node scripts/dead-modules.mjs` | **missing** (M1.2) |
| **Attribution audit** | `node scripts/audit-attribution.mjs` | **missing** (M1.1) |
| **Answer-leak check** | bundle scrub over `dist/client` | partial — `scripts/scrub-static-replay.mjs` exists; the answered-slot assertion is new (M1.3) |
| **Migration drift** | `git status --porcelain migrations/` after `pnpm db:generate` | **missing** (M2.1) |

Two rules: every gate has a local entry point, and each new gate lands with a
deliberately failing example in the same PR.

---

## 10. Risk register

| # | Risk | Prob | Impact | Detection | Mitigation |
|---|---|---|---|---|---|
| R1 | An answer for a fixed-answer slot reaches page data or the bundle | Med | Event integrity | `scripts/scrub-bundle.mjs` + answered-slot test (M1.3) | strip in the loader, assert in CI |
| R2 | Attribution flags diverge again (3 sources today) | High | Wrong seeds, wrong evidence | `attribution` audit test over all 30 slots (m1.1.x) | one source: `challenges/*/index.ts` |
| R3 | The 179 KB challenge page keeps growing | High | Slow first paint on event Wi-Fi | bundle/page size check in CI (M3.4) | split the page per slot |
| R4 | Live updates fall back to SSE for a whole hall | Med | D1 read amplification, cost spike | DO connection count metric (M2.5) | SSE remains a fallback only; alert on ratio |
| R5 | A dependency upgrade breaks live updates mid-event | Med | Visible outage | E2E `challenge-play` + `event` specs (M2.1 in CI) | upgrade one major per PR, off-season |
| R6 | Event-day assumptions (time zone, roster size, code distribution) are wrong | Med | Manual firefighting | rehearsal checklist (M2.3) | run a rehearsal per format |
| R7 | Untested claim surface: docs say tested, no test exists | High | Trust | claim-to-test map (M1.6) | delete claims or add tests |
| R8 | Local dev uses placeholders with different attribution than production | High | "Works locally, wrong at event" | the drift test in m1.1.x | derive placeholders from real modules |
| R9 | No lint means a cheap agent introduces style-only diffs that hide behaviour changes | Med | Review cost | `pnpm lint` (M2.1) | add lint, fix forward |
| R10 | Answer PDFs/evidence generated at request time get cached publicly | Low | Leak | Cloudflare cache rules + scrub test (M2.2) | `Cache-Control: private, no-store` |

---

## 11. PR batching and rollback

| Batch | Contents | Why together | Rollback |
|---|---|---|---|
| B1 | dead-module script + `docs/DEAD-CODE.md` + deletions in batches of 10 | one 35-module deletion PR is unreviewable | revert per batch |
| B2 | attribution source consolidation + seed fix + drift test | three sources must die together | revert; flags return to the current 3-way state |
| B3 | answered-slot loader change + leak test | a loader change without the leak test is unproven | revert; answers return to page data |
| B4 | CI: lint + e2e + scrub + coverage | a CI change alone cannot be verified | revert workflow file |
| B5 | page split + size budget | the budget is the proof | revert; page returns to 179 KB |
| B6 | upgrade + E2E green run | versions and specs move together | revert lockfile and CI node version |

Rollback rules: D1 migrations are forward-only (Drizzle generates them; never edit
an applied one); a deploy rollback names the Worker version id; a revert must never
need a data fix.

---

## 12. Progress metrics

| Metric | Now (measured) | W2 | W4 | How measured |
|---|---|---|---|---|
| Unreferenced `src/lib` modules | 36 dead + 9 test-only of 46 top-level | ≤ 10 | 0 | `scripts/dead-modules.mjs` |
| Python files in a Workers project | 9 | 0 or documented | 0 | `find src -name '*.py'` |
| Attribution sources | 3 disagreeing | 1 | 1 | audit script |
| Largest source file | 178,951 B (`src/pages/[event]/challenge/[slot].astro`) | < 100 KB | < 50 KB | `find … -printf '%s %p' \| sort -rn` |
| CI jobs covering failure modes | typecheck, astro check, test, build | + lint, coverage, e2e | + scrub, drift | `ci.yml` step list |
| E2E specs in CI | 0 of 7 | 7 | 7 | CI log |
| Test declarations | 437 in 60 files | + leak tests | + per-slot | `vitest run --reporter=json` |
| Docs claims traced to a file | not measured | 100% | 100% | M1.6 table |

Anti-metrics: test count, number of challenges, lines of docs.

---

## Appendix A — Blocked on a person or a purchase

- [ ] Voice actor or licensed TTS for two characters. `[W]`
- [ ] Photo rights for the period plates. `[W]`
- [ ] Cloudflare paid plan decision if SSE cost exceeds the free tier during a 195-player event. `[E]`
- [ ] Penetration test booking. `[E]`

## Appendix B — Definition of done

1. Change and test in the same PR; the test fails without the change.
2. `pnpm verify` and `pnpm test:e2e` run; output pasted.
3. Any doc statement the change invalidates is fixed in the same PR.
4. Rollback is one revert, or one `wrangler rollback` with the version id named.
5. No answer, ownership map or secret reaches `dist/client`; proven by `scripts/scrub-bundle.mjs`.


## Appendix C — Evidence ledger

| Claim | Command | Result | Status |
|---|---|---|---|
| 46 top-level `src/lib` modules | `ls src/lib/*.ts \| wc -l` | 46 | verified-here |
| 125 modules recursively | `find src/lib -name '*.ts' \| wc -l` | 125 | verified-here |
| 40 dead + 12 test-only of 124 | `node scripts/dead-modules.mjs` | 72 live / 12 test-only / 40 dead | verified-here |
| 9 Python files | `find src -name '*.py' \| wc -l` | 9 | verified-here |
| 437 test declarations, 60 files | `grep -rhcE '^\s*(it\|test)' tests \| awk …` | 437 / 60 | verified-here |
| Largest file 178,951 B | `find src -printf '%s %p\n' \| sort -rn \| head -1` | 178951 `[slot].astro` | verified-here |
| 5 migrations | `find migrations -name migration.sql \| wc -l` | 5 | verified-here |
| DO is primary live channel | `grep -n EVENT_LIVE src/lib/live/index.ts`, `LIVE_PATH` | lines 8-24 | verified-here |
| SSE polls D1 every 4 s, 80 s cap | `grep -n POLL_MS src/pages/api/events/stream.ts` | 11-12 | verified-here |
| Attribution = 7 slots (8,15,16,17,27,28,29) | `grep -l "attributionEnabled: *true" challenges/*/index.ts` | 7 files | verified-here |
| Placeholder drift `[8, 16]` | `grep -n ATTRIBUTION_SLOTS src/lib/challenges/placeholders.ts` | line 28 | verified-here |
| No lint script | `grep '"lint"' package.json` | absent | verified-here |
| CI = typecheck, astro check, test, build | `sed -n '20,44p' .github/workflows/ci.yml` | as stated | verified-here |
| Node: one floor at 26 | `grep -n node-version .github/workflows/ci.yml; grep -n '"node"' package.json` | 26 / `>=26` | verified-here |
| Drizzle 1.0.0-rc.4 | `grep drizzle-orm package.json` | rc.4 both | verified-here |
| tsgo preview 7.0.0-dev | `grep native-preview package.json` | `7.0.0-dev.20260707.2` | verified-here |
| 7 E2E specs, 14 cases | `ls tests/e2e/*.spec.ts`, `grep -c "^\s*test("` | 7 / 14 | verified-here |
| "493 tests" | earlier loose grep | **wrong** | corrected to 437 declarations |
| Executed vitest case count | `pnpm test -- --reporter=json` | not run (no `node_modules` here) | needs-verify |
| Q26 ≈ 35 s | `CHALLENGE-AUDIT.md` only | single doc | needs-verify |
| Participant cap 195 | `node -e "count quoted names in CODENAME_POOL"` | 195 | verified-here |

## Appendix D — Notes absorbed from the deleted planning files

`PROGRESS.md`, `ctf-build-plan.md` and `betterstack.md` are gone. This appendix is
what they said that is still true and is not already stated above. Status at
absorption: phases 0–16 done (13–16 with the caveats recorded here); the spec's
Phase 17 post-event wrap had never been executed — now M4.5.

### Scoring model (locked, from `ctf-build-plan.md`)

- `score = base_points × time_factor × hint_factor`; integer milli-points, one rounding at the end.
- `time_factor = max(0.5, 1 - (elapsed_since_event_start / event_duration) × 0.5)` — linear, floor 50%.
- `hint_factor = 0.5` if any hint was used on that challenge, else `1.0` (2 hints max, either one = 50%).
- Ties: the score is continuous; an exact tie goes to the earliest final-solve timestamp.
- Base points by tier: Q1–Q10 (easy) 100, Q11–Q20 (medium) 200, Q21–Q29 (hard) 300, Q30 (capstone) 500.
- `final_score = round(base_points × time_factor × hint_factor × 1000)`; totals are integer sums; the UI divides by 1000.
- Score precision is "locked" by the spec: speed weighting is intentional and the formula is not to be redesigned.

### Engineering notes (from `PROGRESS.md`)

- Project name `case-files`. Bindings: `DB` (D1), `BUCKET` (R2), `ASSETS` (CF static).
- Runtime env access: `getEnv()` in `src/lib/runtime.ts` (via `cloudflare:workers`). `Astro.locals.runtime.env` is REMOVED in Astro 7 — do not use.
- Secrets in `.dev.vars` (gitignored): `EVENT_SECRET`, `RATE_LIMIT_SECRET`. Regen types after wrangler.jsonc change: `pnpm generate-types`.
- Scores = integer milli-points; time/hint factors = integer per-mille. No floats persisted.
- One-active-session enforced by partial unique index on `sessions(participant_id) WHERE revoked_at IS NULL`.
- Astro `session.driver: memory()` + `imageService: 'passthrough'` set only to avoid unused KV/IMAGES bindings.
- Perms: `.claude/settings.local.json` = bypassPermissions (gitignored).
- Event lifecycle centralized in `src/lib/event/` (`state.ts` transitions/extend/expiry, `timer.ts`, `access.ts`). Never write `events.state` directly — use the service.
- Timing canonical: `endsAt = started_at + duration_seconds` (no separate ends_at). Max total duration **48 h** (`MAX_EVENT_DURATION_SECONDS=172_800`, `src/lib/event/constants.ts:6`) — the absorbed note said 6 h and was wrong.
- Expiry is LAZY: `ensureCurrentEventState()` freezes an expired LIVE event on the next request (no cron/SSE). Idempotent via conditional `WHERE state='LIVE'`.
- Timer API: `GET /api/event/state` (auth). Browser countdown display-only, resyncs on refresh.
- Login policy single source: `event/access.ts canParticipantLogin` (auth `isLoginAllowed` delegates).
- Personalization engine in `src/lib/crypto/` (server-only). Hierarchy: secret→eventKey→participantSeed→challengeSeed; attributionSeed hangs off eventKey (per-challenge, all participants). Keys chain (each stage keys HMAC with prior output) — EVENT_SECRET never RNG input.
- Stable identity ONLY: event=`slug`, challenge=`slot` (1..30), NEVER DB autoincrement id. No time/state/row-id in derivation.
- HMAC inputs always `frame([...])` (4-byte BE length-prefixed) — never naive concat. Domain labels in `crypto/constants.ts` (`case-files:*:v1`); bump label + test vectors if algo changes.
- RNG = counter HMAC expansion, key imported once/instance, counter+leftover local (no shared/global state). Async methods (Web Crypto). `int()` = rejection sampling (no modulo bias). Helpers: bytes/int/choice/shuffle/sample/string.
- Secret resolution: `resolveEventSecret(env, version)` via `SECRET_VERSION_BINDINGS` (`v1→EVENT_SECRET`). Unknown/missing → throw, no fallback/default, value never in error. Add version = 1 map entry + 1 binding. No new env var in Phase 4.
- Attribution = deterministic bijection (shuffle answers under attributionSeed, zip to roll-ascending), NOT retry-until-unique. Uniqueness judged AFTER `normalizeAnswer` (validation/answer.ts — shared submission rule). `buildOwnershipMap` → normalizedAnswer→roll for Phase 8. Invalid pool throws pre-event.
- Stable test vectors hardcoded in `tests/unit/crypto-derive.test.ts`/`crypto-rng.test.ts` (fixed dev secret `test-vector-secret-DO-NOT-USE-0000`, slug dev, roll 25115000, slot 7). Coverage test = full 116×30=3480.
- Secrets server-only: `dist/client/` clean; secret value only in `dist/server/.dev.vars` (dev-only, gitignored src). No crypto/seed strings in client bundle.
- Challenge engine in `src/lib/challenges/` (server-only). Contract `types.ts`; explicit self-validating `registry.ts` (no fs scan / no dynamic import); `engine.ts` orchestrates registry+crypto+attribution+normalize+validate.
- Placeholders `placeholders.ts` = 30 DEV-only modules via factory, answers prefixed `DEV-PLACEHOLDER` (not real content). Attribution slots are now DERIVED from the real modules (m1.1.2), so the fixtures cannot drift; the registry itself serves `REAL_CHALLENGES`.
- Stable challenge identity = SLOT (1..30). DB autoincrement `challenges.id` = FK target only (submissions/solves), never crypto/logic identity.
- Source of truth: CODE owns behavior+metadata (key/title/basePoints/tier/attribution/hints/generate/validate); D1 row owns operational identity (id/event_id/slot + mirrored tier/base_points/attribution_enabled). Join = (event_id, slot). `syncChallengeRows` upsert (idempotent); `validateChallengeConsistency` asserts agreement. seed-dev.sql seeds 30 rows.
- Public/private boundary: `getPublicChallengeData()` projects only safe keys (slot/key/title/tier/basePoints/attributionEnabled/publicData). Routes serialize THAT, never raw instance. privateData.answer server-only.
- Progression: `participants.current_challenge` = unlocked slot (start 1). <current=solved, =current, >current=locked. Advance to min(N+1,30) on solve (Phase 6). Single source: `access.ts getChallengeAccessStatus/canAccessChallenge/assertChallengeAccess`. NO solve advancement in Phase 5.
- Routes: `/<event>/challenge/<slot>` page + `GET /api/challenges/<slot>` — same chain (auth→LIVE→slot valid→progression→public-only). Invalid slot 404; locked 403(API)/redirect-to-current(page). LIVE home links current challenge. Modules never touch EVENT_SECRET (consume Phase 4 high-level API only).
- E2E cold-start: first Playwright test can exceed 30s per-test timeout on cold `astro dev` compile (pre-existing). Re-run warm → green. Not a Phase 5 defect.
- Scoring in `src/lib/scoring/` (server-only). LOCKED formula `score=base×time_factor×hint_factor` — never redesign. Single source `calculate.ts`; routes consume, never re-impl.
- Milli-points integer only. `final_score=round(base×tf×hf×1000)` SINGLE rounding over exact int fractions (roundDiv), not from pre-rounded per-mille. No floats in D1.
- time_factor=max(0.5,1-(elapsed/duration)×0.5) per-mille 500..1000; elapsed clamped [0,duration]→floors 500. elapsed from `deriveElapsedSeconds(event, solvedAt)` (server started_at only, never client time).
- hint_factor binary: 1000 none / 500 any hint (once; both hints still single 0.5). Absolute floor 0.25×base.
- `recordSolve` idempotent: insert solves onConflictDoNothing+returning (Phase1 UNIQUE event/participant/challenge); increment participants.score ONLY when new row created → no double-add. solves.final_score authoritative; participants.score cached aggregate. `recomputeParticipantScore`/`verifyParticipantScore` = consistency path.
- `getLeaderboard` uses PERSISTED participants.score DESC; tie fallback earliest final solve MAX(solved_at) ASC (no-solves last), then roll ASC. No schema change (Phase1 fields already present).
- Submission deferred from Phase 5 → done in Phase 7. `POST /api/submit` thin route → `src/lib/submission/processSubmission` (orchestrator; reuses engine validate + scoring recordSolve, never re-impl). `POST /api/hint` → `src/lib/hints`.
- processSubmission: only CURRENT slot submittable (locked/solved rejected). Persist EVERY attempt in submissions (correct+incorrect) for Phase 8. hint_used derived ONLY from hint_usage (client never sends). recordSolve idempotent; advance = conditional UPDATE current_challenge=slot+1 WHERE current=slot (race-safe, self-heals crash-before-advance, decoupled from created). Slot 30 saturates at 30, completion from solve row.
- Hints: max 2, strict order (reveal only count+1; re-reveal idempotent; skip-ahead→409 out_of_order). hint_usage UNIQUE(event,participant,challenge,hint_number) onConflictDoNothing. First hint locks hint_factor 0.5 permanent; second no stack. Content returned only after persisted reveal. Hint reveal allowed only status==='current'.
- Submit/hint responses expose no answer/privateData/seed/ownership. Challenge page inline <script> does fetch to /api/submit,/api/hint; revealed hints server-rendered (survive refresh); solved slot read-only.
- E2E gotcha: stale `astro dev` daemon (reuseExistingServer) can serve OLD code + break after `db:reset:local` wipes local D1 → ALL logins timeout. Fix: kill stale astro dev PID, let Playwright start fresh. (First-test cold-compile flake still separate; warm rerun green. Also `wrangler d1 execute` execSync in specs occasionally hiccups — env flake, not logic; warm rerun green.)
- P8 anti-cheat `src/lib/anti-cheat/`: incorrect+attribution-enabled → O(1) ownership-map lookup (Phase4/5), foreign owner → anti_cheat_events row. Own answer never flags; ordinary no lookup. SERVER-ONLY (participant sees generic incorrect; source never revealed). Wired into processSubmission incorrect path.
- Strike policy (AUTHORITATIVE, build-plan Phase 8 now aligned): 1st foreign=strike no-elim; 2nd on DIFFERENT challenge → status='disqualified'. Idempotency: migration 0002 UNIQUE(event,submitter,challenge) → repeat same-challenge foreign = 1 strike. Only deterministic ownership attribution counts (no heuristics). Eliminated blocked from submit+hint, excluded from public leaderboard.
- P9 first-blood `src/lib/first-blood/`: claimFirstBlood insert onConflictDoNothing UNIQUE(event,challenge) → one winner, idempotent, race-safe. Generic msg "First blood: Q{slot} has been cracked." (no solver). Wired into correct path; solve valid regardless.
- P10 leaderboard `src/lib/leaderboard/`: PERSISTED score DESC → earliest final solve → roll ASC. getAdminLeaderboard (all+strikes, admin-only live). getPublicLeaderboard ONLY RESULTS_PUBLISHED, excludes eliminated, unmasked rolls. `GET /api/leaderboard?event=` 403 until published. Participants never see standings.
- P11 admin `src/lib/admin/`: ADMIN_SECRET env = login credential (constant-time). Mutations require same-origin (CSRF). Routes /api/admin/* (login,logout,overview,leaderboard,extend,freeze,advance,announce,reset-session,bypass) + /admin page. Every mutation audits admin_actions.
- P12.5 admin hardening: OPAQUE admin sessions (migration 0003 `admin_sessions` token_hash unique, created/expires(12h)/revoked). 256-bit CSPRNG raw token in HttpOnly cookie ONLY; D1 stores SHA-256 hash. `createAdminSession/isValidAdminSession/revokeAdminSession`; `isAdmin(cookies, db)`. Logout revokes. Participant session table separate → never cross-authenticates. Admin login IP-hash rate-limited (`admin_login_rate_limit`, HMAC(ip), reuses Phase2 constants; raw IP never stored). Replaced old deterministic HMAC(secret,'admin') cookie.
- Bypass = build-plan GLOBAL per event+challenge (schema no participantId; SWEEP said per-participant — DEVIATION noted). Records challenge_bypasses + bulk-advances participants stuck at slot→slot+1. NO solve/score/first-blood. Session reset revokes session only, preserves all progress.
- P12 SSE `src/lib/sse/` + /api/events/stream (SSE) + /api/events/updates (poll fallback). NO Durable Objects, NO module-global broadcaster — each stream READS D1 + diffs client cursors (fb,ann) → correct cross-isolate, missed events recoverable. Events: state (version changes on transition+extension), firstblood, announcement. NO timer ticks (browser computes countdown, resync on state). Client EventSource+poll fallback in home.astro. Announcements persisted first.
- ADMIN_SECRET added to .dev.vars/.env.example + regen worker types. Client bundle scanned clean (no secret/seed/ownership/private).
- P12.5 opaque admin sessions: migration 0003 admin_sessions (token_hash unique, created/expires 12h/revoked) + admin_login_rate_limit (ip_hash). `src/lib/admin/auth.ts` createAdminSession/isValidAdminSession/revokeAdminSession, `isAdmin(cookies,db)`. Raw 256-bit token cookie-only, SHA-256 hash stored. Admin login IP-hash rate-limited (`admin/rate-limit.ts`). Build-plan Phase 8 spec aligned to two-strike (no longer "no auto-punishment").
- P13 DEFERRED (build-plan revision note added): no production challenges/story/assets. Integration proven on Phase 5 placeholders; slot-1 placeholder = dev Hello-World fixture via real pipeline.
- P16 static replay `src/lib/static-replay/` + `/replay` (prerender=true, ZERO backend/secret at runtime). personalize.ts: investigatorId(localStorage)+PUBLIC REPLAY_SALT+slot→SHA256 (never EVENT_SECRET/seeds). verify.ts client-side (reuses normalizeAnswer, non-secret by design; live validation untouched). manifest.ts→prerendered /replay/challenges.json (public metadata only). leaderboard-export.ts + scripts/export-leaderboard.mjs→public/replay/leaderboard.json (final data, eliminated excluded, unmasked rolls, deterministic). scrub.ts + scripts/scrub-static-replay.mjs (`pnpm replay:scrub`) fails on prohibited data; unmasked rolls allowed.
- Cold-start Playwright flake FIXED: tests/e2e/global-setup.ts warms routes before timed tests; playwright.config retries:1 + timeouts. Cold run green (1 flaky→retry-absorbed).
- pnpm scripts: replay:export, replay:scrub. Zero-cost: no DO, no paid svc; static replay = plain prerendered assets.
- Evidence files: modules implement `artifact(instance, name)`; one gated route `/{event}/evidence/{slot}/{name}` serves them (image/audio/CSV/text). Shared builders in `challenges/shared/` (portrait SVG, WAV + Morse + spectrum text, grayscale PNG with tEXt, bitmap font).
- `ctx.related(slot)` gives a module the same player's instance of an EARLIER slot (Q18 uses Q11, Q24 uses Q15/22/23, Q28 uses Q10/11). Later slots are rejected to avoid cycles.
- Same-URL mutation: `/case/photo/vale-estate` serves the altered photo once current_challenge >= 16; `/case/memo/daniel-reyes` serves v2 once >= 19. Builders live in underscore files (`_altered.ts`, `_v2.ts`) so Astro does not route them.
- Interactive routes: `/{event}/portal/reyes` (Q12 password), `/{event}/ledger` (Q28 table, row-level verdicts), `/{event}/terminal` (Q29 VERIFY). Client code for all in-page tools: `src/scripts/challenge-widgets.ts`.
- Attribution slots: 8, 15, 16, 17, 27, 28, 29 — one source, measured from `challenges/*/index.ts` (m1.1.2; the absorbed note said `8, 15, 16, 17, 28` and was wrong). Casebook text: `challenges/shared/casebook.ts`. Codename shown in chrome via `getCodename(roll)`; after Q29 (current_challenge >= 30) chrome switches to the Continuity.
- Windows: stop `astro dev` before `pnpm db:reset:local` (the running server locks the D1 files).
- Real events: `pnpm event:create` (scripts/create-event.ts) writes events/<slug>/setup.sql + access-codes.csv (git-ignored) and can --apply local|remote. Participants with `access_code_hash` must log in with the code (SHA-256 compare, case/dash-insensitive); only the dev roster (null hash) uses roll-as-password. Roster cap 195 = codename pool.
- No ClientRouter: full page loads keep challenge scripts running after navigation.
## Local dev / test
- `pnpm db:reset:local` (wipe+migrate+seed) → dev event slug `case-files-dev-2026`, state `READY`, rolls 25115000–25115115.
- `pnpm test` (vitest, in-memory better-sqlite3) · `pnpm build` · `pnpm test:e2e` (Playwright; needs `pnpm dev` running — it daemonizes, `astro dev stop` to kill).
- UI uses native form POST (no client-JS dependency); login/logout APIs also accept JSON.

### Local dev and test (from `PROGRESS.md`)

- `pnpm db:reset:local` (wipe+migrate+seed) → dev event slug `case-files-dev-2026`, state `READY`, rolls 25115000–25115115.
- `pnpm test` (vitest, in-memory better-sqlite3) · `pnpm build` · `pnpm test:e2e` (Playwright; needs `pnpm dev` running — it daemonizes, `astro dev stop` to kill).
- UI uses native form POST (no client-JS dependency); login/logout APIs also accept JSON.

---

## Journal

- 2026-05-19 baseline [needs-verify] `npx pnpm@12.11.2 test` → 749 cases, 745 passed, 4 timeouts (30 s) in the 116-participant loops; the failing set differs per run (challenge-coverage, crypto-rng, q15, q17, q22, q24, q27 all seen) → environment timeout under 61 spawned workers, not a logic failure | needs: a green full-suite run on a less loaded machine, or `isolate: false`
- 2026-05-19 m1.1.1.1 [x] README documents the three live tiers | proof: `grep -n "api/events" README.md` → 3 named channels matching `src/lib/live/index.ts:7` and `src/pages/api/events/stream.ts:11-12` | next: m1.1.1.2
- 2026-05-19 m1.1.1.2 [x] one Node floor at 26 across engines, CI, Docker, README, CONTRIBUTING | proof: `grep -n "node" package.json; grep -n node:2 docker-compose.yml; grep -n "Node 26" README.md; grep -n "| Runtime" CONTRIBUTING.md` → `>=26` / `node:26-alpine` / `Node 26` / `Node.js | 26` | next: m1.1.1.3
- 2026-05-19 m1.1.1.3 [x] 195 / 48 h limits next to the stack block | proof: `grep -n "195 participants" README.md` → :37 stack, :84 event; pool = 195 names; `MAX_EVENT_DURATION_SECONDS = 172_800` | next: m1.1.1.4
- 2026-05-19 m1.1.1.4 [x] screenshot path valid and content current | proof: `ls -l docs/screenshots/showcase.jpg` → 124030 B; `look_at_image` → login/home/replay/admin as the alt says | next: m1.1.2
- 2026-05-19 m1.1.2 [x] one attribution source: placeholders derive from the real modules; seed + audit already agreed | proof: `npx pnpm@12.11.2 exec vitest run tests/unit/attribution-source.test.ts` → 3 passed (1 fails with the old literal restored); `grep -n "n IN (" scripts/seed-dev.sql` → `8, 15, 16, 17, 27, 28, 29` | next: m1.1.3
- 2026-05-19 m1.1.3 [x] no stale references to the absorbed plans outside plan.md | proof: `grep -rn "PROGRESS.md\|ctf-build-plan\|betterstack" --include=*.md . | grep -v "^./plan.md"` → empty | next: m1.1.4
- 2026-05-19 m1.1.4 [x] CONTRIBUTING.md rewritten against the tree | proof: `grep -nE '(^|[^p])npm (install|test|run|ci)' CONTRIBUTING.md` → no match; every listed path exists (`test -d` loop, no MISSING) | next: m1.2.1
- 2026-05-19 m1.2.1 [x] dead-module report + manual confirmation | proof: `node scripts/dead-modules.mjs` → 124 modules: 72 live, 12 test-only, 40 dead (top level: 36 dead + 9 test-only of 46) | next: m1.2.2
- 2026-05-19 m1.2.2.1 [x] batch 1: the 9 Python files are gone | proof: `find src -name "*.py" | wc -l` → 0; `pnpm typecheck` → clean | next: m1.2.2.2
- 2026-05-19 m1.2.2.2 [x] batch 2: legacy auth, teams, validator, plugins, generator | proof: `git rm` 5 modules + 1 orphan test → `node scripts/dead-modules.mjs` 40 → 36 dead, `pnpm typecheck` clean | next: m1.2.2.3
- 2026-05-19 m1.2.2.3 [x] batch 3: 15 scoring/state duplicates deleted | proof: `node scripts/dead-modules.mjs` → 36 → 21 dead, 104 modules; `pnpm typecheck` clean | next: m1.2.2.4
- 2026-05-19 m1.2.2.4 [x] batch 4: the 17 unnamed dead leaf modules | proof: `node scripts/dead-modules.mjs` → 21 → 4 dead, 87 modules; `pnpm typecheck` clean | next: m1.2.2.5
- 2026-05-19 m1.2.2.5 [x] batch 5: the four unreferenced barrels | proof: `node scripts/dead-modules.mjs` → 0 dead of 83; `pnpm typecheck` clean | next: m1.2.2.6
- 2026-05-19 m1.2.2.6 [x] batch 6: 11 test-only modules + their tests gone; seed helper moved to tests/helpers; placeholders constant replaced | proof: `node scripts/dead-modules.mjs` → 72 modules, 0 dead, 0 test-only | next: m1.2.3
- 2026-05-19 m1.2.3 [x] dead-module report runs in CI (report, not gate); harness timeouts fixed so `pnpm test` is green | proof: `npx pnpm@12.11.2 test` → 53 files, 615 tests passed | next: m1.3.1
- 2026-05-19 m1.3.1 [x] per-slot answer model documented from code | proof: `docs/ANSWER-MODEL.md` — 30 slots, 28/28 cited file:line checks pass; fixed = 2,4,5,6,7,9,13,19,20,21 (20 was missing from CHALLENGE-AUDIT) | next: m1.3.3
- 2026-05-19 m1.3.3 [x] shared answers on fixed slots are visible in the admin overview | proof: `vitest run tests/workers/shared-answers.test.ts` → 6 passed; `pnpm typecheck` + `pnpm astro check` → 0 errors | next: m1.4
- 2026-05-19 m1.4 [~] size gate in CI is live as a ratchet; the 179 KB split is decomposed into m1.4.1–m1.4.6 with measured block sizes | proof: `node scripts/page-size.mjs --check` (exit 0 vs exit 1 on a 30 KB page) + `vitest run tests/unit/page-size.test.ts` → 6 passed | next: m1.4.1
- 2026-05-19 m1.4.1 [x] challenge page context extracted to src/lib/challenge-page/context.ts; page 179 KB → 157 KB, all 30 slots render identically | proof: 30-slot before/after HTML md5 compare (no DIFF) + 7 context unit tests + typecheck/astro check clean | next: m1.4.2
- 2026-05-19 m1.6.1 [x] e2e baseline recorded per spec in docs/TESTING.md (14 passed, 2 needed a retry) | proof: `pnpm test:e2e` → 14 passed (7.1m) | next: m1.6.5
- 2026-05-19 m1.4.2/.3/.4/.6 [x] the 179 KB route is split into 17 components; route is 20,744 B and the size gate has no exceptions | proof: 30-slot before/after render md5 compare → 0 diffs; `node scripts/page-size.mjs --check` → 0 over budget; `pnpm build` clean | next: m1.4.5
- 2026-05-19 m1.4.5 [x] challenge widgets split per widget (251-line file → 8 modules under src/scripts/widgets/) | proof: `pnpm typecheck` + `pnpm build` clean; 30-slot render compare adds only the per-component script tag | M1.4 complete
- 2026-05-19 m1.5.1 [x] access-code custody: event-day checklist + `--reissue` that only works in READY; fixed the broken `--apply` wrangler resolution | proof: `vitest run tests/unit/access-code-reissue.test.ts` → 5 passed; local smoke event re-issued in READY (exit 0) and refused in LIVE (exit 1, CSV untouched, md5 verified) | next: m1.5.2
- 2026-05-19 m1.5.2 [x] secret versioning tested end to end and the live-incident playbook written | proof: `vitest run tests/unit/crypto-derive.test.ts` → 18 passed (v1 vectors unmoved when v2 exists; no fallback for unknown versions); recovery SQL verified against the local D1 | next: m1.5.3
- 2026-05-19 m1.5.3 [x] one-active-session invariant tested under a race, and session reset proven to keep score/hints/strikes | proof: `vitest run tests/workers/auth.test.ts` → 17 passed; `vitest run tests/workers/admin.test.ts` → 12 passed | next: M1.5 done → M1.6
- 2026-05-19 m1.6 (eye-verified rows) [x] slot 10 and slot 23 are now proven from the served artefacts, not from a screenshot | proof: `vitest run tests/unit/q10.test.ts tests/unit/q23.test.ts` → 35 passed; mutation of the portrait mole / spectrum band fails 3 tests | next: m1.6.5 e2e determinism
- 2026-05-19 m1.6.5 [x] e2e is deterministic: verified SQL setup + attribute locators, 14 passed with no retries | proof: `pnpm exec playwright test` → 14 passed, 3.5m (was 7.1m with 2 retries); docs/TESTING.md baseline updated | M1.6 complete
- 2026-05-19 m2.4 [x] backups are real: versioned JSON dump + verified restore + runbook covering Time Travel (7/30 days) and cold storage | proof: `pnpm db:export` → 15 tables/228 rows; `pnpm db:restore --yes` → every table matches; re-export canonical-equal `true`; `vitest run tests/unit/db-dump.test.ts` → 6 passed | next: M2.1 CI jobs
- 2026-05-19 m2.1.1 (lint job) [x] Biome adopted with a ratchet that refuses to grow (0 errors, 181 warnings baselined) | proof: `pnpm lint:ratchet` → ok at 279 files; planted probe → ratchet fails and --update refuses; `pnpm build` clean after reverting the .astro autofix damage | next: m2.1.1 coverage + migrations jobs

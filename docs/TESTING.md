# Testing — what runs, what it proves, what is flaky

Measured on this host (Windows, Node 26.8.1) on 2026-05-19, at commit
`m1.3.3`/`m1.4` (M1.2 rewrite). Every number below comes from a command in this
file; nothing here is estimated.

## The gates

| Gate | Command | Measured state |
| --- | --- | --- |
| Types | `pnpm typecheck` (`tsgo --noEmit`) | 0 errors |
| Astro | `pnpm astro check` | 244 files, 0 errors, 0 warnings |
| Unit + worker | `pnpm test` (`vitest run`) | 55 files, 627 tests, green |
| Unit coverage | `pnpm check:coverage` | statements 46% / branches 44.03% / functions 35.5% / lines 46.57% — the floor in `docs/COVERAGE-BASELINE.json` |
| Build | `pnpm build` | server built in ~21 s |
| Dead modules | `node scripts/dead-modules.mjs --check` | 75 modules, 75 live, 0 dead, 0 test-only |
| Page size | `pnpm check:pages` | 27 `.astro` files, 0 over the 25 KB budget, no exceptions |
| Build size | `pnpm check:size` | 1749.7 KiB total (client 77.9, server 1671.8), floor in `docs/BUILD-SIZES.json` |
| Client bundle | `pnpm check:bundle` | 15 files, 30 generated answers, 3 dev secret values, 0 hits |
| Route contract | `pnpm check:routes` | 44 routes, 27 session-gated, set equality with `tests/contracts/routes.json` |
| Schema | `pnpm check:migrations` | 5 migrations apply to an empty SQLite and describe `src/lib/db/schema.ts` exactly |
| Credential hygiene | `pnpm check:hygiene` | 3 paths ignored and absent from 489 committed paths in every ref |
| Dependencies | `pnpm check:audit` | 28 advisories across 6 packages, all allowlisted with an expiry in `docs/AUDIT-ALLOWLIST.json` |
| Lint | `pnpm lint:ratchet` (Biome) | 279 files, 0 errors, 181 warnings — exactly the baseline in `docs/LINT-BASELINE.json` |

Vitest timeouts are a measured 120 s per test with `maxWorkers: 4`: one
`crypto.subtle.sign` costs ~2.1 ms here, so the roster-wide sweeps (116
participants × 30 slots = 3,480 combinations) take 25–450 s. A 30 s timeout made
`pnpm test` a lottery (m1.6.4).

## Lint (m2.1.1)

Biome 2.6.8 with the `recommended` preset, `pnpm lint`, gated in CI by
`pnpm lint:ratchet` against `docs/LINT-BASELINE.json`.

The baseline is a ratchet, not an allowance: `--check` fails when any rule fires
more often than recorded, and `--update` refuses to raise a number (`--force` is
the documented escape hatch). Verified by planting `.ratchet-probe.ts` with one
unused variable:

```text
lint ratchet failed (280 files scanned):
  lint/correctness/noUnusedVariables: 0 allowed, 1 found
refusing to raise the baseline:
  lint/correctness/noUnusedVariables: 0 → 1
```

Adoption state, measured on this host:

| | Count |
| --- | --- |
| Files linted | 279 |
| Errors | **0** (14 existing errors were fixed by hand, not baselined) |
| Warnings | 181 (baselined; 443 before the two safe autofix passes removed unused imports/variables) |
| Infos | 14 |

What is **not** linted, and why:

- `**/*.astro`. Biome has no Astro parser, and its `noUnusedVariables` autofix
  rewrote Astro frontmatter it could not see the template uses of (it renamed live
  variables to `_name` and deleted a `Layout` import, which broke
  `pnpm build` with `Failed to prerender /replay/: Layout is not defined`). Astro
  files are covered by `astro check` instead. Never run `biome lint --write
  --unsafe` without `biome.json` in place.
- `**/*.css`. The CSS parser rejects Tailwind v4's `@theme inline` block
  (`src/styles/global.css:39`) as a parse error.
- `worker-configuration.d.ts` (generated) and `public/replay/` (exported data).
- Formatting: `formatter.enabled: false`. Reformatting the whole corpus before a
  live event is a diff nobody can review for behaviour.

Also deviating from the original wording of m2.1.1: the gate is the ratchet, not
`--error-on-warnings`, because 181 pre-existing warnings would fail every build
until they are refactored. Errors must be zero today, and the warning count may
only fall.

## End-to-end (Playwright)

Two modes, one suite:

- **Local** — `pnpm test:e2e` runs against `astro dev` (warm-compile via
  `tests/e2e/global-setup.ts`), 7 spec files, 14 `test(` cases, chromium,
  `workers: 1`, `retries: 1`.
- **CI and release checks** — `PW_BUILT=1 pnpm test:e2e` runs against the **built
  worker** (`wrangler dev` over `dist/` through `src/worker.ts`) with a wiped D1.
  This is the mode that catches a bundling or asset-binding mistake, which the dev
  server cannot show and production would punish.

Local full run: **14 passed, 0 retries, 3.5 min**.
Built-worker run (m2.1.1): **14 passed, 0 retries, 1.5 min** — faster because there
is no per-route compile on first hit.

> **Update (m1.6.5).** The dev-server run was the 7.1 min one with 2 retries; the
> measured 14/0/3.5 min above is after the deterministic-state fix below.

| Spec | Cases | First attempt |
| --- | --- | --- |
| `admin.spec.ts` | 4 | pass |
| `auth.spec.ts` | 2 | pass |
| `challenge-play.spec.ts` | 1 | pass |
| `challenge.spec.ts` | 2 | pass |
| `event.spec.ts` | 3 | pass |
| `leaderboard.spec.ts` | 1 | pass |
| `replay.spec.ts` | 1 | pass |

### What the two retries actually were (m1.6.5)

Both looked like "the retry happened to pass", which hides the real fault:

- The waits on prose are gone. `INTERNAL MEMORANDUM` never existed in the
  markup, so that locator could only ever time out; the page is now identified by
  `[data-challenge][data-slot="N"]`, which is the contract the route owns.
  `OFFICIAL CASE RECORD` was the same story on slot 2, and the home link is now
  matched by `a[href$="/<slug>/challenge/1"]` instead of its label.
- The flakiness was `beforeAll`. Every spec drove event state with
  `execSync('pnpm exec wrangler d1 execute …', { stdio: 'ignore' })` — swallowing
  both the exit code and stderr while the dev server holds the same SQLite file
  open. When that write lost to a busy database the test ran against the previous
  state and the failure surfaced as "Waiting room / State READY" on the home page.
  `tests/e2e/helpers/db.ts` now throws on a failed statement and
  `sqlVerified()` re-applies and re-reads until the row actually holds the value,
  so a test cannot start on a state it did not set. All six state-driving specs
  (`admin`, `challenge`, `challenge-play`, `event`, `leaderboard`, plus the teardown
  resets) use that one helper; no spec spawns wrangler on its own any more.

Each spec already owns its participant (`challenge.spec.ts` roll 25115030,
`challenge-play.spec.ts` roll 25115031) and resets only that participant's rows.

## Local prerequisites the suite assumes

1. `pnpm db:reset:local` (migrate + `scripts/seed-dev.sql`).
2. `.dev.vars` present with `EVENT_SECRET`, `RATE_LIMIT_SECRET` and
   `ADMIN_SECRET` (copy `.env.example`). Without it the dev server starts but
   login fails with `Imported HMAC key length (0)`.
3. A stale `astro dev` process is reused by Playwright (`reuseExistingServer`),
   so a server started before `.dev.vars` existed silently poisons a run. Kill it
   with `pnpm exec astro dev stop` before re-running.

## What these gates do not prove

- No browser check of the 30 challenge layouts exists beyond the two specs
  above. The 179 KB page was split into `src/components/challenges/*` (m1.4.2/
  m1.4.3); what was checked then was that all 30 slots render byte-identically
  before and after the split, not how they look.
- Nothing asserts that `dist` contains no secret (queued in M2.x).

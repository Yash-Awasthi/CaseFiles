# Contributing to CaseFiles

A browser capture-the-flag: thirty sequential challenges that tell one investigation, Case 71-C.
Every player's evidence is derived from an event secret, so an answer copied from another player is
traceable. Astro on Cloudflare Workers, D1 through Drizzle.

## Quick start

```bash
pnpm install
cp .env.example .dev.vars        # then replace the three dev secrets (openssl rand -hex 32)
pnpm db:reset:local              # fresh local D1, migrated and seeded
pnpm dev                         # http://localhost:4321
```

Node 26 and pnpm 12 — the same versions the CI job and the Docker image use. Never use `npm` here:
the lockfile is `pnpm-lock.yaml` and `packageManager` pins pnpm.

On Windows, stop `pnpm dev` before `pnpm db:reset:local`; the running server holds the D1 files.

## Tech stack

| Component | Technology | Version (from `package.json`) |
|---|---|---|
| Runtime | Cloudflare Workers (workerd locally) | `wrangler ^4.149.0` |
| Framework | Astro | `^7.3.8` |
| Hosting adapter | `@astrojs/cloudflare` | `^14.3.4` |
| Database | D1 (SQLite) through Drizzle ORM | `drizzle-orm 1.0.0-rc.4` |
| Schema tool | drizzle-kit | `1.0.0-rc.4` |
| Language | TypeScript, checked by `tsgo` | `typescript ^6.0.3`, `@typescript/native-preview 7.0.0-dev` |
| Styling | Tailwind CSS via the Vite plugin | `tailwindcss ^4.3.3` |
| Validation | Zod | `^4.6.7` |
| Unit/integration tests | Vitest (in workerd for D1 tests) | `^5.0.4` |
| End-to-end tests | Playwright | `^1.64.0` |
| Runtime | Node.js | 26 |

## Project structure

```
challenges/                 the 30 challenge modules (01/ .. 30/) + shared builders
  shared/                   casebook text, codenames, portrait/audio/CSV builders
src/
  components/               Astro components (e.g. EvidenceFiles.astro)
  layouts/                  Layout.astro — the single page shell
  lib/                      server-only logic
    admin/                  admin sessions, CSRF, audits
    anti-cheat/             ownership-map strikes
    auth/                   participant sessions, password hashing, rate limits
    challenges/             engine, registry (real-challenges.ts), types, validators
    crypto/                 HMAC hierarchy, deterministic RNG, domain labels
    db/                     Drizzle schema and client
    event/                  lifecycle state machine, timer, access rules
    first-blood/, hints/, leaderboard/, live/, scoring/, sse/, static-replay/
  middleware/               request auth gate
  pages/                    file-based routing
    [event]/                login, home, challenge/[slot], evidence, ledger, terminal
    api/                    JSON + form endpoints
    case/                   static-URL evidence that changes as the case advances
  scripts/                  browser-side widgets (challenge-widgets.ts) and the live feed
  styles/                   global.css
  worker.ts                 Worker entry: WebSocket upgrades reach the Durable Object first
tests/
  unit/                     engine, crypto, scoring, per-slot solvability
  workers/                  D1-backed tests in workerd
  e2e/                      Playwright specs
migrations/                 D1 schema, one folder per migration
scripts/                    dev seed, event:create, replay export/scrub
```

## Adding or changing a challenge

Challenge modules are the source of truth for behaviour and metadata. A module lives at
`challenges/<NN>/index.ts`, default-exports a `ChallengeModule` (contract in
`src/lib/challenges/types.ts`), and is registered in slot order in
`src/lib/challenges/real-challenges.ts`.

Rules that the registry validates at load and the tests enforce:

- Stable identity is the **slot** (1..30). Never key anything on the DB autoincrement id.
- `metadata`: `slot`, unique `key`, `title`, positive `basePoints`, `tier`, `attributionEnabled`.
- Exactly **two** hints, ordered 1 then 2.
- `generate(ctx)` returns `{ publicData, privateData }`. The answer lives in `privateData` only;
  `publicData` is the only thing allowed to reach the browser.
- Personalisation comes from `ctx.rng` and `ctx.attributionAnswer` — a module never touches
  `EVENT_SECRET`, and never re-derives a seed.
- `attributionEnabled: true` requires `getAttributionPool(rosterSize)`; the attribution slots are
  **8, 15, 16, 17, 27, 28, 29** and `tests/unit/attribution-source.test.ts` fails if any source
  disagrees.
- Optional `artifact(instance, name)` serves evidence at `/{event}/evidence/{slot}/{name}`.

Never change `src/lib/crypto/constants.ts` derivation labels or `EVENT_SECRET` once an event has
started: every player's evidence and answers are derived from them.

## Commands

```bash
pnpm dev                 # Astro dev server
pnpm build               # production build
pnpm generate-types      # wrangler types — rerun after editing wrangler.jsonc
pnpm typecheck           # tsgo --noEmit
pnpm astro check         # Astro/TS diagnostics for .astro files
pnpm test                # Vitest: unit + workerd/D1
pnpm test:e2e            # Playwright (starts its own dev server)
pnpm db:reset:local      # wipe + migrate + seed local D1
pnpm replay:export       # write public/replay/leaderboard.json
pnpm replay:scrub        # fail if a static replay leaks prohibited data
pnpm event:create        # create a real event: setup.sql + access-codes.csv
```

## Code style

- TypeScript strict. Explicit return types on exported functions, no `any` in new code.
- Tabs for indentation, single quotes, semicolons — match the surrounding file.
- Server-only modules (`src/lib/{crypto,challenges,scoring,admin,anti-cheat}`) must never be
  imported from `src/scripts/` or from client-side `<script>` blocks.
- Comments explain *why* (a constraint, a story reason, a race), not *what*.

## Pull request checklist

- [ ] `pnpm typecheck`, `pnpm astro check`, `pnpm test`, `pnpm build` all pass
- [ ] New behaviour has a test that fails without the change
- [ ] No answer, ownership map or secret in `dist/client`
- [ ] No secrets, `.dev.vars` or `events/**/access-codes.csv` committed
- [ ] Docs the change invalidates are updated in the same PR (`README.md`, `plan.md`,
      `CHALLENGE-AUDIT.md`)
- [ ] `prefers-reduced-motion` respected; pages work without client JS

## Commit messages

```
m1.2.1: delete the absorbed corpus — dead-module report lists 35 rows
fix: correct the attribution pool for slot 15
docs: state the 195-participant cap next to the stack block
```

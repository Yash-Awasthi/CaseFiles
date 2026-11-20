# Stack and upgrade policy

What runs where, what is pinned, and the rule that decides whether a version may
be used. The rule exists because this project is played live for three hours at a
time: a runtime surprise cannot be patched mid-event.

## Runtime

| Component | Version | Where it is pinned |
|---|---|---|
| Node | 26 | `engines`, CI matrix, `docker-compose.yml`, README, CONTRIBUTING |
| pnpm | 12.11.2 | `packageManager` |
| Workers runtime | `compatibility_date` `2026-10-07`, `nodejs_compat` | `wrangler.jsonc` |
| Astro | 7.x | `dependencies` |
| `@astrojs/cloudflare` | 14.x | `dependencies` |
| Drizzle ORM / Kit | `1.0.0-rc.4` (exact) | `dependencies`, `devDependencies` |
| Zod | 4.x | `dependencies` |
| Tailwind | 4.x | `dependencies` + `@tailwindcss/vite` |
| Vitest | 5.x | `devDependencies` (workers tests run inside workerd) |
| Playwright | 1.64.x | `devDependencies` |

## The rule

> **No release candidate on a runtime path — with one named exception, below.**
> A dependency that a player request executes must be a stable release. A dev-only
> tool may be a preview (`@typescript/native-preview` is, and it is `devDependencies`
> only). Patches are welcome; a minor bump needs `pnpm verify` plus `pnpm test:e2e`;
> a major bump needs those plus one full `pnpm rehearse` before merge.

Reason: the failure mode of an RC is not "slightly worse API". It is a behaviour
change in a code path no test covers, discovered by a player. The cost of waiting
is a week; the cost of an incident is the event.

### The exception: Drizzle `1.0.0-rc.4`

Drizzle 1.0 has no stable release and the 1.0 line is what this schema and the
migration history were written against. It is pinned to an **exact** version (no
`^`), so a transitive `pnpm install` cannot move it. The mitigating controls:

- Migrations are generated and reviewed as SQL (`pnpm db:generate`), and
  `pnpm check:migrations` applies every migration to an empty database and then
  fails if `schema.ts` would generate a new one.
- The generated SQL is committed; an RC cannot change the database without a
  visible diff.
- `pnpm db:export` / `pnpm db:restore` are proven round-trip (m2.4), so a bad
  upgrade is recoverable.

Exit condition: when 1.0 stable is published, run `drizzle-kit up`, diff the
generated SQL against the existing folders, apply locally, replay an event, then
apply remotely. Record the diff in the commit that does it. Do not bump the RC to
a different RC on a runtime path — the only accepted move is RC → stable.

## Upgrade order

1. Patch or minor: bump, `pnpm install`, `pnpm verify`, `pnpm test:e2e`, commit.
2. Astro or `@astrojs/cloudflare`: bump **in pairs only** (the adapter requires a
   matching Astro major). `compatibility_date` moves only after a full e2e pass,
   and never during an event window.
3. Drizzle: see the exception above.
4. Cloudflare platform flags: add a flag only with a test that proves the
   behaviour it changes.

Renovate (`renovate.json`) groups Astro, Cloudflare and Drizzle separately and
auto-merges nothing but patch bumps with green CI, so the three upgrade paths that
need judgement never arrive as one undifferentiated PR.

## Tools that are deliberately not on the runtime path

- **`@typescript/native-preview` (`tsgo`)** — typecheck only. Swap to the stable
  compiler once `astro check` supports it; keep a single tool rather than running
  both.
- **`tsx`** — script runner. Node 26 strips types natively, but every `src/`
  import in this repo is extensionless (`from './client'`), which Node's loader
  will not resolve, so dropping `tsx` means rewriting import specifiers across
  the whole tree. Not worth it for a dev-time tool; revisit only if Node starts
  resolving extensionless TS specifiers.
- **Biome** — lint and format, ratcheted against `docs/LINT-BASELINE.json`.
  Autofix on `.astro` files has damaged templates before (m2.1.1), so the ratchet
  checks, it does not rewrite.

## Credentials on the login path (m3.6.1)

There is no password hash, and this is a decision rather than an omission.

- The credential is a **random access code** generated per participant: 12
  characters from a 31-symbol unambiguous alphabet (60 bits, `node:crypto randomInt`
  in `scripts/create-event.ts`), compared as a **SHA-256 digest in constant time**
  (`src/lib/auth/credentials.ts`). It is high-entropy by
  construction, so password-hardening functions (PBKDF2/Argon2/scrypt) buy
  nothing: they exist to slow guessing of low-entropy human passwords. The old
  PBKDF2 module (100k iterations, imported only by its own test) was deleted in
  m1.2.2.6.
- The compensating controls are the **rate limiters** (`LOGIN_ROLL_LIMITER`,
  `LOGIN_IP_LIMITER` in `wrangler.jsonc`, native bindings) and generic failure
  responses (no account enumeration).
- Consequence, stated so nobody "fixes" it later: **do not add a password login.**
  If a human-chosen password is ever required, that is a new design with an
  Argon2id path, a rehash-on-login migration and a fixture per version — not a
  tweak to this one.
- On the seeded dev roster only, the roll number is also accepted as the code
  (`DEV_ROSTER`), which is why the README says "log in as `25115000`/`25115000`".
  That path is not reachable in production: it requires a participant row created
  by the dev seed.

## Rate limiting on the login path (m3.6.2)

- **Decision:** the native `ratelimits` bindings. 10 attempts / 60 s per
  (event, roll), 200 / 60 s per (event, hashed IP). Deliberately in-memory and
  per-location: the hot path never writes a row to answer "allow?".
- **Audit trail:** `login_rate_limit` in D1 records wrong credentials and refused
  attempts (`failure_count`, `blocked_count`), windowed at 5 minutes. It is never
  read to make a decision — a table that gates logins is a hot-path write and a
  bypass when the write fails.
- A refusal is audited *after* the decision, so a database problem can lose an
  audit row but cannot let an attempt through.

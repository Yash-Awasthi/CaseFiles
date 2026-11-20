# Onboarding

Read `README.md` first for the stack and the one-command setup. This page is the
list of things that are true on a contributor's machine but not in the README:
the Windows faults that cost an afternoon, the one command that proves a change
before CI sees it, and where the optional task runner lives.

## One command that proves a change

```bash
pnpm verify
```

That is `assets:check → generate-types → typecheck → astro check → test → build →
check:bundle`, in the order they fail cheapest-first. The bundle scrub runs after the
build because it scans `dist/client`; it regenerates every slot's answer for a
synthetic player and fails if one reaches the browser. It is the same chain the `verify` job runs in CI, so a
green `pnpm verify` locally means the reviewable failure modes are covered; it
does not run Playwright (`pnpm test:e2e`, needs a build) or the Q26 sweep
(`pnpm profile:q26`), both of which CI runs separately.

A change is not ready with a typecheck alone. In this repo the tests that have
caught real defects are the ones that render evidence and compare bytes — see
`tests/unit/artefact-determinism.test.ts`, which found three builders seeded from
`crypto.getRandomValues` after the typecheck was clean.

## Optional task runner

`justfile` at the repo root mirrors the common commands (`just dev`, `just reset`,
`just test`, `just e2e`, `just rehearse`, `just check`, `just q26`). It is optional
on purpose: `just` is not installed everywhere, so every recipe is also a pnpm
script and CI only calls pnpm. `tests/unit/dev-loop.test.ts` fails if a recipe
names a pnpm script that does not exist.

## Windows

The project is developed on Windows as well as Linux, and three faults are
Windows-specific. All are enforced or explained in code, not only here.

### The database file is locked while a server runs

`pnpm db:reset:local` deletes `.wrangler/state/v3/{d1,do,ratelimit}`. Any running
`astro dev` (port 4321) or `wrangler dev` (port 8787) holds the SQLite file open,
and a plain `rm -rf` fails with `EBUSY`/`EPERM` — or, worse, succeeds halfway.
The reset script now probes both ports first and refuses with the command to run,
and a delete that still hits a lock prints the locked path. If nothing is
listening and the file is still locked, a killed Node process can hold it for a
few seconds; wait and retry. (`scripts/db-reset.mjs`)

### Long paths

Windows refuses paths over 260 characters unless the registry setting
`LongPathsEnabled` is on. Two places get close: pnpm's virtual store under
`node_modules/.pnpm` when the repo itself is nested deep, and Playwright's trace
directories under `test-results/`. The fix is to keep the repo near the drive
root (`C:\GITHUB\...`) — this repo does — rather than to enable the registry
setting, because CI and other contributors do not have it.

Enable it only if you must:

```powershell
# elevated PowerShell
New-ItemProperty -Path HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force
```

### `.cmd` shims cannot be `execFile`d

`wrangler`, `tsx` and `tsgo` install as `.cmd` shims on Windows, and
`child_process.execFile`/`spawn` with a bare command name does not run them (there
is no shebang handling for `.cmd`). Two consequences already encoded:

- Scripts resolve the package entry point and run it with the current `node`
  binary (`packageEntry()` in `scripts/lib/harness.ts`, and `tsx/cli` in the
  determinism test) rather than calling `npx wrangler`.
- A shell-quoted SQL string does not survive Git Bash → cmd → wrangler, so
  multi-statement or quote-heavy SQL goes through a file (`deleteEvent()` in the
  same helper). A second trap: `wrangler d1 execute --command` runs only the
  first statement of a string, on every platform.

### Line endings

The working tree is checked out with CRLF on Windows (`core.autocrlf`) and the
repo stores LF (`.gitattributes`). Git warns "CRLF will be replaced by LF" on
every changed text file; that warning is expected. Do not commit a file that has
mixed endings — `pnpm lint:ratchet` will not catch it, but a diff that rewrites
every line will.

## First-run checklist

1. `pnpm install` then `cp .env.example .dev.vars` and replace the three dev
   secrets with `openssl rand -hex 32`.
2. `pnpm db:reset:local` (stops if a server holds the database).
3. `pnpm dev`, then start the seeded event at `/admin?event=case-files-dev-2026`.
4. `pnpm verify` before pushing; `pnpm test:e2e` when a page or route changed.
5. Deployment needs an R2 bucket for the evidence cache:
   `pnpm exec wrangler r2 bucket create case-files-artifacts`. Without it the app
   still works — it rebuilds every artefact instead of serving stored bytes.

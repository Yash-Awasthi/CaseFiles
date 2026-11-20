# Root task runner (m3.5). Optional: every recipe is also a pnpm script, because
# `just` is not installed on every contributor's machine (or in CI). Install it
# with `winget install Casey.Just` / `brew install just` / `cargo install just`.
#
#   just            # list
#   just dev
#
# Arguments pass through: `just q26 --files 400`.

set shell := ["bash", "-lc"]

# Everything CI runs, in the order CI runs it. `pnpm verify` is the same chain.
verify:
    pnpm verify

# Local dev server (Astro + Cloudflare adapter) on 4321.
dev:
    pnpm dev

# Wipe and reseed the local D1. Refuses while a dev server holds the files.
reset:
    pnpm db:reset:local

# Unit + worker tests.
test *ARGS:
    pnpm test {{ARGS}}

# Playwright end-to-end specs (needs a build: the helper serves dist/).
e2e: (build)
    pnpm test:e2e

# A full seeded event through wrangler dev, end to end (m2.3).
rehearse: (build)
    pnpm rehearse

build:
    pnpm build

# Lint the ratchet, page/bundle budgets and the migration contract.
check:
    pnpm lint:ratchet && pnpm check:pages && pnpm check:size && pnpm check:bundle && pnpm check:migrations && pnpm check:routes

# Q26 evidence sweep with the gate that CI uses.
q26 *ARGS:
    pnpm profile:q26 {{ARGS}}

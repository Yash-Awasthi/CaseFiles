# CaseFiles

[![CI](https://github.com/Yash-Awasthi/CaseFiles/actions/workflows/ci.yml/badge.svg)](https://github.com/Yash-Awasthi/CaseFiles/actions/workflows/ci.yml)

A browser capture-the-flag event: thirty sequential challenges that tell one investigation, Case
71-C. Every player gets their own evidence (names, dates, files, audio, images) derived from an
event secret, so copied answers are traced back to their owner. It runs on Cloudflare Workers
with a D1 database, on Astro.

The story and puzzle design live in `PHASE13-story/ctf-story-bible.md`; how each slot plays and how
it was verified is in `CHALLENGE-AUDIT.md`.

---

## 📸 Screenshots

<a href="docs/screenshots/showcase.jpg"><img src="docs/screenshots/showcase.jpg" width="100%" alt="CaseFiles player login, player home, replay summary and admin dashboard"></a>

---

## Stack

Astro on Cloudflare Workers, D1 (SQLite) through Drizzle, a Durable Object per event for live
updates, Workers Rate Limiting, Tailwind, Vitest and
Playwright. Challenge evidence (audio, images, documents) is generated per player at request time.

Live updates have three tiers, all served from the same D1 rows:

1. **Primary** — a WebSocket into the event's Durable Object at `/api/events/live`
   (`src/lib/live/`, class `EventLive`). Writes call `syncLive()` so the object pushes the frame.
2. **Fallback** — when the socket never opens (a network that blocks WebSockets) the browser uses
   SSE at `/api/events/stream`, which re-reads D1 every 4 s for at most ~80 s and then reconnects.
3. **Last resort** — without `EventSource`, the page polls `/api/events/updates` every 6 s.

Every tier is cursor-based, so a client that misses a frame recovers it from D1 on reconnect.

**Hard limits:** at most **195 participants** per event (the codename pool is 195 names,
`challenges/shared/codenames.ts`) and at most **48 hours** per event
(`MAX_EVENT_DURATION_SECONDS = 172_800`, `src/lib/event/constants.ts`).

## Documentation

- `PHASE13-story/ctf-story-bible.md`: the story, characters, and puzzle design
- `CHALLENGE-AUDIT.md`: how each challenge plays and how it was verified
- `plan.md`: what is left — the nine items that need a person, a budget or a recording booth
- `CONTRIBUTING.md`: how to contribute
- `docs/ONBOARDING.md`: Windows faults, the one-command check, the optional task runner
- `docs/RUNBOOK-EVENT.md`: running the event live — pre-flight, start, monitor, wrap, incidents
- `docs/RUNBOOK.md`: backups and restore — Time Travel, versioned JSON dump, verified restore
- `docs/INCIDENT-LIVE-EVENT.md`: what to do when a secret leaks mid-event, per secret
- `docs/OPERATIONS.md`: changing the event safely — slots, hints, secrets, scoring (forbidden)
- `docs/THREAT-MODEL.md`: actors, assets, controls, rate-limit matrix, and the gaps
- `docs/PENTEST-SELF.md`: the five pentest targets as build-time assertions, and what the external test still covers
- `docs/PRIVACY.md`: what is stored, why, retention (90 days) and erasure
- `docs/COST.md`: the per-event cost formula and the 80% budget alert
- `docs/CALIBRATION.md`: median solve time per slot, the tier bands and `pnpm calibrate`
- `docs/ACCESSIBILITY.md`: WCAG 2.2 AA decisions and how they are tested
- `docs/ACCESSIBILITY-PER-SLOT.md`: generated audit — how each of the 30 slots is reached without sight
- `docs/ASSET-RIGHTS.md`: the source-asset pipeline, the rights table, and what still needs a licence
- `docs/ANSWER-MODEL.md`: answer derivation, attribution, what is deliberately not personalised

## Requirements

- Node 26 (the CI job, the Docker image and `engines` all pin 26), pnpm 12
- A Cloudflare account (only for deploying)

## Run it locally

```bash
pnpm install
cp .env.example .dev.vars        # then replace the three dev secrets (openssl rand -hex 32)
pnpm db:reset:local              # fresh local D1 (migrated, seeded) and live/rate-limit state
pnpm dev                         # http://localhost:4321
```

The seeded dev event is `case-files-dev-2026` with roll numbers 25115000–25115115. On the dev
roster the password is the roll number itself. To play:

1. Open `http://localhost:4321/admin?event=case-files-dev-2026`, log in with `ADMIN_SECRET` from
   `.dev.vars`, and press **Start**.
2. Open `http://localhost:4321/`, pick the event, and log in as `25115000` / `25115000`.

On Windows, stop `pnpm dev` before `pnpm db:reset:local`; the reset refuses while the server is
running and tells you which port to stop (`docs/ONBOARDING.md` has the file-lock and long-path
notes).

## Create a real event

Real events give every participant a random access code instead of the roll-number password.

```bash
pnpm event:create --slug spring-2026 --name "CaseFiles — Spring 2026" \
  --hours 3 --rolls 25115000-25115059 --apply local
# or: --roster rolls.txt (one roll number per line); use --apply remote for production
```

This writes `events/<slug>/setup.sql` and `events/<slug>/access-codes.csv` (git-ignored). The CSV is
the only copy of the codes: give each player their line and keep the file private. The event is
created in the READY state, so players can log in to the waiting room until you start it. At most
195 participants per event (the codename pool); events last up to 48 hours.

## Deploy to Cloudflare

```bash
pnpm wrangler login
pnpm wrangler d1 create case-files-db          # put the returned database_id in wrangler.jsonc
pnpm wrangler secret put EVENT_SECRET          # three distinct values from openssl rand -hex 32
pnpm wrangler secret put RATE_LIMIT_SECRET
pnpm wrangler secret put ADMIN_SECRET
pnpm db:migrate:remote
pnpm build && pnpm wrangler deploy
pnpm event:create --slug ... --name ... --hours 3 --rolls ... --apply remote
```

A database created before migrations moved to one folder each (Drizzle Kit 1.0) needs its migration
history relabelled once, before the next `pnpm db:migrate:remote`; otherwise Wrangler would try to
re-run every migration:

```bash
pnpm wrangler d1 execute case-files-db --remote --file scripts/d1-migrations-drizzle-v1.sql
```

Never change `EVENT_SECRET` once an event has started: every player's evidence and answers are
derived from it.

## Running the event

The admin dashboard at `/admin` (password: `ADMIN_SECRET`) lists every event. For the selected
event it can start, freeze, extend, announce, bypass a broken challenge for everyone, reset a
player's session, begin review, and publish results. The event freezes itself when time runs out.
Players never see standings; the leaderboard is public only after results are published.

## How scoring works

`score = base_points × time_factor × hint_factor`, stored as integer milli-points.

- Base points never fall from one slot to the next: slots 1–6 score 100, 7–12 score 150, 13–18
  score 200, 19–23 score 250, then 24 scores 300 and each later slot 50 more, up to 600 for slot 30.
- Time factor falls linearly from 1.0 to 0.5 over the event.
- Taking any hint halves that challenge's score (once, however many hints).
- Wrong answers to attribution slots (8, 15, 16, 17, 27, 28, 29) that match another player's answer are
  recorded as strikes; a second strike on a different challenge disqualifies.

## Tests

```bash
pnpm verify        # generate-types → typecheck → astro check → test → build
pnpm test          # Vitest: engine, crypto, scoring, auth, and per-challenge solvability
pnpm test:e2e      # Playwright against pnpm dev
pnpm exec tsc --noEmit
```

`just` users can run the same commands as `just verify`, `just dev`, `just reset`,
`just test`, `just e2e`, `just rehearse` (see `justfile`).

## Layout

```
challenges/              the 30 challenge modules, plus shared builders (audio, images, casebook)
src/lib/challenges/      engine, registry, evidence gate
src/lib/{auth,crypto,event,scoring,anti-cheat,admin,sse,...}
src/pages/[event]/       player pages: login, home (casebook), challenge, evidence and tool routes
src/pages/case/          static-URL evidence (some of it changes as the case advances)
scripts/                 dev seed, event:create, replay export
migrations/              D1 schema
```

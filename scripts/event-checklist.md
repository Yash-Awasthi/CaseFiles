# Event-day checklist

Run this in order on the machine that will drive the event. Every command here
exists in this repo (`package.json`, `scripts/`, `src/pages/api/admin/`); nothing
is aspirational. Times are for a 195-player event.

## 0. Two days before

- [ ] **Secrets are set and distinct.** `EVENT_SECRET`, `RATE_LIMIT_SECRET` and
  `ADMIN_SECRET` are three different `openssl rand -hex 32` values:
  ```bash
  pnpm wrangler secret put EVENT_SECRET
  pnpm wrangler secret put RATE_LIMIT_SECRET
  pnpm wrangler secret put ADMIN_SECRET
  ```
  `EVENT_SECRET` is frozen from the first login: every player's evidence and
  answers are derived from it. Rotating it mid-event destroys every case file.
  If it leaks, follow `docs/INCIDENT-LIVE-EVENT.md` instead of rotating.
- [ ] **Migrations applied** to the target database: `pnpm db:migrate:remote`.
- [ ] **Rehearse on a local copy**: `pnpm db:reset:local`, `pnpm test`, then walk
  Q1 → Q5 in a browser as the dev roster does (`npm run dev`, log in with roll
  number as password).

## 1. Create the event and secure the codes

- [ ] Create the event. This writes `events/<slug>/setup.sql` and
  `events/<slug>/access-codes.csv`, both git-ignored:
  ```bash
  pnpm event:create --slug spring-2026 --name "CaseFiles — Spring 2026" \
    --hours 3 --rolls 25115000-25115059 --apply remote
  ```
  The script refuses to run twice for the same slug — it will not overwrite an
  existing code list.
- [ ] **Upload `events/<slug>/access-codes.csv` to the organiser's storage
  (shared drive / password manager / sealed envelope) before the event starts.**
  The file is the only copy of the codes: the database stores SHA-256 hashes, so
  a lost CSV cannot be recovered, only replaced with a re-issued set (which
  invalidates every code already handed out). Do this before the first player
  logs in.
- [ ] Check the roster really has codes (any `no_code` row would fall back to the
  roll-number-as-password dev path):
  ```bash
  pnpm wrangler d1 execute case-files-db --remote --command \
    "SELECT COUNT(*) AS total, SUM(CASE WHEN access_code_hash IS NULL THEN 1 ELSE 0 END) AS no_code FROM participants WHERE event_id = (SELECT id FROM events WHERE slug = 'spring-2026');"
  ```
  Expect `no_code = 0`.
- [ ] Back up the empty-but-created database:
  ```bash
  pnpm wrangler d1 export case-files-db --remote --output backups/spring-2026-pre.sql
  ```

## 2. Before starting

- [ ] Org readiness: `pnpm readiness --strict` exits 0. Absent on-call, asset, pentest or rehearsal evidence is a hard stop.
- [ ] Confirm the admin password works: open `/admin`, log in, and check the
  overview shows the right participant count and no anti-cheat rows.
- [ ] Confirm the event is `READY` and players reach the waiting room:
  ```bash
  pnpm wrangler d1 execute case-files-db --remote --command \
    "SELECT slug, state, duration_seconds FROM events;"
  ```
- [ ] Decide the answers-handling policy from `docs/ANSWER-MODEL.md`: fixed-answer
  slots are shared by design and reported per slot in the admin overview; do not
  auto-punish on a shared answer alone.

## 3. Start

- [ ] Start the event (READY → LIVE, stamps the authoritative start time):
  ```bash
  curl -X POST https://<host>/api/admin/advance \
    -H 'content-type: application/json' --cookie 'admin_session=<token>' \
    -d '{"eventSlug":"spring-2026","action":"start"}'
  ```
  or press **Start** on `/admin`. `advance` accepts the actions `ready`, `start`,
  `review`, `publish`, `archive` and rejects any skip or backward move with 409.
- [ ] Open `/admin` in a second window and leave it open: the overview carries
  solve counts, anti-cheat events and shared fixed answers.

## 4. During the event

- [ ] Timer: only extend if the event breaks; extensions are capped at 48 h
  (`MAX_EVENT_DURATION_SECONDS`) and audited.
- [ ] Announcements: use `/admin` → announce; they reach open player pages over
  the live WebSocket (`/api/events/live`), with SSE fallback.
- [ ] A stuck player: **Reset session** on `/admin` (or `/api/admin/reset-session`).
  It revokes the session only — score, solves, hints and anti-cheat records stay.
- [ ] Take a backup at the halfway point:
  `pnpm wrangler d1 export case-files-db --remote --output backups/spring-2026-mid.sql`.

## 5. End

- [ ] Freeze early if you must: action `review` (LIVE → FROZEN, audited).
- [ ] Publish results: action `publish` (→ RESULTS_PUBLISHED). The public
  leaderboard stays hidden until this point, then serves unmasked roll numbers.
- [ ] Archive when the review is done: action `archive`.
- [ ] Final backup: `backups/spring-2026-final.sql`.
- [ ] Export the public replay if the event used one:
  `pnpm replay:export` (scrubbed by `pnpm replay:scrub`).

## 6. Afterwards

- [ ] Archive the final state to cold storage before anything else is
  cleaned up: `pnpm db:export --remote --out backups/<slug>-final.json`,
  `pnpm replay:export <slug>`, then copy both files into
  `events/<slug>/` on the organiser storage (next to `access-codes.csv`).
  `docs/RUNBOOK.md` §4 has the full sequence.
- [ ] Delete the access-codes CSV from the shared drive (or mark it
  "event over — retain for audit"), and keep the final database backup.
- [ ] Read the anti-cheat and shared-answer rows before closing the case: they
  are evidence for a human decision, not verdicts.

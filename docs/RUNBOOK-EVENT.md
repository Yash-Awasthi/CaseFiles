# Runbook — running one event

For the person on the call during an event. Every step says what to run and what
"good" looks like. Nothing here is aspirational: each command exists in this
repository, and the admin routes below are the ones the dashboard calls.

Event identity used throughout: `SLUG` (e.g. `case-files-dev-2026`), `DB=case-files-db`.

---

## 0. The day before

| Step | Command | Good looks like |
|---|---|---|
| Full gate | `pnpm verify` | `EXIT=0`, every test file green, build written to `dist/` |
| Migrations match schema | `pnpm check:migrations` | `6 folders, no drift` |
| Fresh database | `pnpm db:reset:local` (stop the dev server first) | tables created, no `EBUSY` |
| Seed the roster | `pnpm db:seed:local` | 116 participants for the dev event |
| Access codes | `pnpm event:create --slug <slug> --rolls <csv>` | prints the code CSV path; the file is gitignored (`events/`) |
| Deploy | `wrangler deploy` (uses `dist/`) | `Deployed … workers.dev` |
| Remote migrations | `pnpm db:migrate:remote` | all migrations applied, no pending |

Do not seed or create events against remote from a laptop unless that is the plan.
The access-code CSV is the only copy: back it up outside the repo.

## 1. Pre-flight (15 minutes before)

1. Open `/admin`, log in with the admin password.
2. Follow **Pre-flight check** (`/api/admin/preflight?event=<slug>`). Required:
   - `migrations:latest` ok — otherwise the newest table is missing.
   - `secret:EVENT_SECRET`, `secret:RATE_LIMIT_SECRET`, `secret:ADMIN_SECRET` ok.
   - `event:state` ok (READY).
   - `challenges:rows` ok (30 rows, base points match the registry).
   - `participants:count` ok (the roster is loaded).
   - `attribution:coverage` ok — this one also blocks `start` in code.
   - `artefacts:build` ok (every builder produced bytes for a real participant).
   - `event:clock` ok.
3. Rehearse: `pnpm rehearse` (drives a seeded event through the state machine).

If a check fails, fix it and reload the page. Starting with a failing check is
worse than starting ten minutes late.

## 2. Start

- Dashboard: **Start** (calls `POST /api/admin/advance {action:'start'}`), or
- `curl -X POST /api/admin/advance -H 'content-type: application/json' -d '{"eventSlug":"<slug>","action":"start"}'`

Good: `events.state = LIVE`, `started_at` set once, players who log in land on Q1.
The start is refused if the attribution map is incomplete — that is by design.

## 3. Monitor

- `/admin` — live participant counts, stuck players, hint usage, strikes, the
  top collusion pairs, and the fast-solve count.
- `/api/admin/report?event=<slug>` — per-slot solve rate and median time; check the
  first slots after ten minutes to see whether the ramp is holding.
- `wrangler tail` for `submit` latencies and 5xx. The S2 numbers are in the log
  lines (`detail.durationMs`).
- SSE/WebSocket health: `/api/health` reports the live channel and D1.

Escalate to a state change only when the data says so, not when one player shouts.

## 4. Extend / freeze / bypass

| Need | Route | Notes |
|---|---|---|
| More time | `POST /api/admin/extend {eventSlug, seconds}` | capped at 48 h total; refused on an expired LIVE event (refresh first) |
| Stop the clock | `POST /api/admin/freeze {eventSlug}` | LIVE → FROZEN; submissions stop immediately |
| Let everyone past one slot | `POST /api/admin/bypass {eventSlug, slot}` | bypasses globally, audited; use for a broken clue, never for difficulty |
| Reset one player's session | `POST /api/admin/reset-session {eventSlug, participantId}` | revokes the session only; score and solves are untouched |
| Announce | `POST /api/admin/announce {eventSlug, message}` | preview shows the live audience; undo within 60 s via `DELETE /api/admin/announce?event=<slug>&id=<id>` |
| Correct a score | `POST /api/admin/adjust-score {eventSlug, participantId, score, reason}` | FROZEN/REVIEW only; the previous score is written to the audit log |

Every one of these writes an `admin_actions` row. If an action is not in that
table, it did not happen.

## 5. Wrap: FROZEN → REVIEW → RESULTS_PUBLISHED → ARCHIVED

1. **Freeze** (as above) — the natural expiry does this too, but freeze deliberately.
2. **Review the anti-cheat record.** `/api/admin/patterns?event=<slug>` (JSON) and
   `&format=csv` for the exported pairs. For each confirmed case:
   - `adjust-score` with a reason (audited), or
   - leave the disqualification in place; it is already excluded from standings.
3. **Publish**: `POST /api/admin/advance {action:'publish'}`. Public standings
   become readable and are no longer editable.
4. **Export the private record**: `pnpm report:export <slug>` → writes
   `<slug>-report.csv` outside the repository (refused inside it).
5. **Export the public archive**: `pnpm replay:export <slug>` → `public/replay/leaderboard.json`,
   then `pnpm build` and deploy. The replay is static: it must work with the backend
   stopped.
6. **Archive**: `POST /api/admin/advance {action:'archive'}`.

## 6. Rollback

| Situation | Do |
|---|---|
| Bad deploy | `wrangler rollback` to the previous version; the database is forward-only |
| Bad data change | `pnpm db:export` first (gitignored `backups/`), then restore with `pnpm db:restore <file>` |
| Accidentally published results | There is no un-publish. Correct scores, publish again, and record what happened in the incident log |
| Secret leaked | Rotate `EVENT_SECRET`/`ADMIN_SECRET` (`wrangler secret put`), then restart the worker; all sessions become invalid — announce it first |

## 7. After

- Save the private CSV and the audit log (`getAdminOverview` → audit) with the event record.
- Write the incident notes into `docs/incidents/` if anything went wrong.
- `pnpm check:hygiene` before the last commit of the day: no secrets, no exports.

---

# Incident runbook

Each entry: **detect → decide → do not**.

## D1 unavailable / 5xx on every page

- Detect: `/api/health` non-200, submit latency spikes, `wrangler tail` shows D1 errors.
- Decide: if it is a region/local issue, wait 2 minutes and re-probe. If it persists,
  freeze the event (state is D1 too — if that fails, announce in your own channel).
- Do not: restart or re-run migrations mid-event; a migration lock on a live database
  is worse than a short outage.

## Secret leak (admin password or event secret)

- Detect: unexpected admin logins in `admin_actions`, a published secret, or a report.
- Decide: rotate the secret, accept that all sessions die, announce the reset, then
  check the audit log for actions you did not take.
- Do not: rotate during a submission surge without announcing; players will
  interpret the logout as disqualification.

## Mass login failure

- Detect: `/admin` shows almost no active sessions five minutes after the start.
- Decide: check the access-code CSV and the roster; check `login_rate_limit` for a
  blocked IP; check `blocked_count` growth (limiters are native bindings now).
- Do not: raise limits blindly — a shared campus NAT legitimately trips the IP limiter;
  the per-roll limiter is the one that matters.

## SSE / WebSocket storm

- Detect: `wrangler tail` shows the live channel reconnecting in a loop; request count
  climbs without new submissions.
- Decide: the SSE fallback polls every 4 s for ~80 s; a storm usually means an edge
  block. Freeze the event if the load threatens D1.
- Do not: disable the live channel mid-event; players lose the timer.

## Event clock wrong (started too early/late)

- Detect: players report "time's up" while the dashboard says LIVE, or the reverse.
- Decide: `extend` if time is short; freeze and republish if the start was wrong.
  `started_at` is authoritative and never rewritten — the fix is a duration change.
- Do not: edit `events.started_at` by hand; every score derives from it.

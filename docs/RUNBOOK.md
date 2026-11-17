# Runbook — backups and restore

Three layers. They protect different things and none of them replaces another.

| Layer | Covers | Kept | Where |
| --- | --- | --- | --- |
| D1 Time Travel | the whole database, to the minute | 7 days (Free) / 30 days (Paid), automatic | Cloudflare |
| `pnpm db:export` | full application data as JSON, versioned | as long as you keep the file | wherever you put it |
| `wrangler d1 export` | full SQL (schema + data) | as long as you keep the file | wherever you put it |

Everything below is run from the repo root, with `CLOUDFLARE_API_TOKEN` /
`wrangler login` already in place for the remote commands. Local commands need
nothing.

## 1. Before an event

```bash
pnpm db:export --out backups/<slug>-pre.json          # JSON, local D1
pnpm exec wrangler d1 export case-files-db --local --output backups/<slug>-pre.sql --skip-confirmation
```

For the deployed database:

```bash
pnpm db:export --remote --out backups/<slug>-pre-remote.json
pnpm exec wrangler d1 export case-files-db --remote --output backups/<slug>-pre-remote.sql --skip-confirmation
```

`backups/` is gitignored, because these files contain every participant's roll
number, score and submission history.

## 2. During and after an event

```bash
pnpm db:export --remote --out backups/<slug>-mid-<HHMM>.json     # e.g. every hour
pnpm db:export --remote --out backups/<slug>-final.json          # after publish
pnpm replay:export <slug>                                        # public leaderboard asset
```

### Watching the event

```bash
curl -s https://<host>/api/health?event=<slug> | jq    # is it us, or the platform?
pnpm exec wrangler tail --format json | jq -c 'select(.action != null)'
```

The health probe answers three things in one line: whether the Worker can reach
D1 at all (`db`), the event's `state`, and `remainingSeconds`. A **503** means D1
did not answer `SELECT 1` — start a Time Travel restore (Layer 1) rather than
debugging the app.

`wrangler tail --format json` prints the structured lines from
`src/lib/observability/log.ts`: `event_slug`, `actor`, `action`, `result`, plus
`status` and `detail` on admin, submit and transition lines. The alert rules that
read them — and the uptime probe interval — are in `docs/ALERTS.md`; the numbers
they defend are in `docs/SLO.md`.

Two lines are worth recognising instantly during a live window:

- `action="submit"`, `status=5xx` — every player is affected; check D1 first.
- `action="event.freeze"`, `result="error"` — the operator pressed freeze and the
  transition was rejected. The event is still LIVE; look at `payload` in
  `admin_actions` for the state it expected.

## 3. Restoring

### Layer 1 — Time Travel (fastest, remote only)

Time Travel is always on and needs no setup. It only acts on the **remote**
database: `wrangler d1 time-travel info case-files-db --local` answers with
"This command acts on remote D1 Databases."

```bash
# What bookmarks exist and where the database currently sits.
pnpm exec wrangler d1 time-travel info case-files-db

# What the database looked like 20 minutes ago (Unix seconds or RFC3339).
pnpm exec wrangler d1 time-travel info case-files-db \
  --timestamp=$(node -e 'console.log(Math.floor(Date.now()/1000) - 1200)')

# Restore to that minute. It asks for confirmation; it does not delete history,
# so an older point is still reachable afterwards.
pnpm exec wrangler d1 time-travel restore case-files-db \
  --timestamp=2026-05-19T18:40:00.000Z
```

Retention is **7 days on the Workers Free plan and 30 days on Workers Paid**
(<https://developers.cloudflare.com/d1/reference/time-travel/>); a bookmark
outside that window cannot be used. The restore prints a `previous_bookmark` —
write it down before continuing, it is the undo.

`needs-verify:` the two `restore` invocations above have not been executed here
because they need a Cloudflare account with a deployed database. The `info`
command and the local-only behaviour were checked with wrangler 4.149.0.

### Layer 2 — JSON dump (`pnpm db:restore`)

Use this when the data has to come back into a *local* database, into a database
on another account, or after the retention window has passed.

```bash
pnpm db:restore backups/<slug>-final.json          # refuses if any table is occupied
pnpm db:restore backups/<slug>-final.json --yes    # deletes and rewrites every row
```

The script:

1. refuses a dump whose `formatVersion` it does not understand (no half restore),
2. writes one `restore.sql` (deletes children first, inserts parents first, so
   foreign keys hold),
3. re-counts every table afterwards and exits non-zero if any count differs from
   the file.

Round trip is covered by a real run: export → `--yes` restore → export again →
`canonicalDump` comparison equal (228 rows across 15 tables on the dev database),
and by `tests/unit/db-dump.test.ts`.

### Layer 3 — SQL export

Last resort, and the only one that also carries the schema:

```bash
pnpm exec wrangler d1 export case-files-db --remote --output backups/x.sql --skip-confirmation
pnpm exec wrangler d1 execute case-files-db --remote --file backups/x.sql
```

Do not run this against a database that already has the same event's rows — the
`INSERT`s are not idempotent. It is the right tool for "rebuild the database from
nothing", not for "put one participant back".

## 4. Cold storage after a real event

After results are published and before the next event is created:

1. `pnpm db:export --remote --out backups/<slug>-final.json`
2. `pnpm replay:export <slug>` (writes `public/replay/leaderboard.json`)
3. Copy `backups/<slug>-final.json` and that leaderboard file into the organiser
   storage bucket under `events/<slug>/`, next to `access-codes.csv`.
4. Delete nothing from Cloudflare: Time Travel expires on its own, and the dump is
   the copy that survives it.

The event-day checklist (`scripts/event-checklist.md`) step 6 points here.

## 5. What is not in a dump

`EVENT_SECRET`, `ADMIN_SECRET` and `RATE_LIMIT_SECRET` live only in Workers
secrets. A restored database therefore cannot reproduce answers or evidence
without the same `EVENT_SECRET` the event ran on — which is exactly why
`events.secret_version` is stored and `SECRET_VERSION_BINDINGS` keeps old
versions. See `docs/INCIDENT-LIVE-EVENT.md`.

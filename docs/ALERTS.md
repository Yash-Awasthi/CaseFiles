# Alerts

Everything here is computed from the structured log stream — one JSON object per
line, written by `src/lib/observability/log.ts` and shipped by Cloudflare's
`observability.enabled` setting in `wrangler.jsonc`. No agent, no APM, no code
change to add an alert.

Every line carries `ts`, `level`, `actor`, `action`, `result` and, where the action
belongs to an event, `event_slug`. Admin and event lines add `status` and
`detail` (counts and ids only — never an answer, a code or a roll number).

| # | Alert | Fires when | Why this threshold |
|---|-------|-----------|--------------------|
| A1 | Admin login brute force | `action='admin.login' AND result='error'` count > 10 in 5 min **or** failure ratio > 30% in 5 min | The admin password is the whole game; a failure spike is either a typo storm or an attack, and both need a human |
| A2 | Submit server errors | `action='submit' AND status>=500` > 1% of submits in 5 min | One in a hundred is the point where players notice a coin-flip, below that it is noise on a 200-player roster |
| A3 | D1 failures | Any `result='error'` with a `detail.error` containing `D1_ERROR` / `SQLITE_` **or** `/api/health` returning 503 | A D1 outage breaks every endpoint at once; it must not be discovered by players |
| A4 | Live-channel failure rate | `action='live.sync' AND result='error'` > 5 in 5 min | The page falls back to polling, so this is a degraded-experience signal, not an outage — hence the small absolute number rather than a percentage |
| A5 | Event state transition failed | `action LIKE 'event.%' AND result='error'` any occurrence | A rejected transition during a live event is the operator pressing a button that did nothing. Never normal |

The two conditions on A1 are deliberately different alerts on one page: a *ratio*
catches a targeted attack from one source (few attempts, all failing), a *count*
catches spraying. On a small roster the two are indistinguishable, so either one
paging is correct.

## Queries

Written as log-stream SQL (Better Stack / Logtail syntax). `raw` is the line.

```sql
-- A1 count
SELECT count() FROM remote(casefiles_logs)
WHERE JSONExtractString(raw, 'action') = 'admin.login'
  AND JSONExtractString(raw, 'result') = 'error'
  AND ts > now() - INTERVAL 5 MINUTE
HAVING count() > 10;

-- A1 ratio
SELECT countIf(result = 'error') / count() AS fail_ratio
FROM (
  SELECT JSONExtractString(raw, 'result') AS result
  FROM remote(casefiles_logs)
  WHERE JSONExtractString(raw, 'action') = 'admin.login'
    AND ts > now() - INTERVAL 5 MINUTE
)
HAVING count() >= 5 AND fail_ratio > 0.3;
```

The `count() >= 5` floor matters: on a quiet night two failed logins out of three
is a 66% failure rate and not an attack. Without the floor this alert pages on the
operator's own typo.

```sql
-- A2  submit 5xx rate
SELECT countIf(status >= 500) / count() AS err_rate
FROM (
  SELECT JSONExtractInt(raw, 'status') AS status
  FROM remote(casefiles_logs)
  WHERE JSONExtractString(raw, 'action') = 'submit'
    AND ts > now() - INTERVAL 5 MINUTE
)
HAVING count() >= 50 AND err_rate > 0.01;

-- A3  D1 errors anywhere
SELECT count() FROM remote(casefiles_logs)
WHERE JSONExtractString(raw, 'result') = 'error'
  AND (JSONExtractString(raw, 'detail.error') LIKE '%D1_ERROR%'
       OR JSONExtractString(raw, 'detail.error') LIKE '%SQLITE_%')
  AND ts > now() - INTERVAL 5 MINUTE
HAVING count() > 0;

-- A4  live sync failures
SELECT count() FROM remote(casefiles_logs)
WHERE JSONExtractString(raw, 'action') = 'live.sync'
  AND JSONExtractString(raw, 'result') = 'error'
  AND ts > now() - INTERVAL 5 MINUTE
HAVING count() > 5;

-- A5  any failed event transition
SELECT count() FROM remote(casefiles_logs)
WHERE JSONExtractString(raw, 'action') LIKE 'event.%'
  AND JSONExtractString(raw, 'result') = 'error'
  AND ts > now() - INTERVAL 5 MINUTE
HAVING count() > 0;
```

## Uptime probe

Point the monitor at:

```
GET https://<worker-host>/api/health?event=<event-slug>
```

- Interval **60 s**, alert after **2** consecutive failures.
- Success = HTTP **200**. The endpoint returns **503** when D1 does not answer
  `SELECT 1`, so a monitor configured on status alone catches a database outage.
- The body names `status`, `db`, `latencyMs`, and — when `event` is given — the
  event's `slug`, `state` and `remainingSeconds`. During an incident, `curl` that
  URL before opening the dashboard: it answers "is it us or the platform" in one
  line.
- `cache-control: no-store` is set; if a CDN ever caches this, the probe becomes a
  green light with nothing behind it.

The interval and the 2-failure rule are chosen against the SLO in `docs/SLO.md`:
60 s × 2 = up to 2 minutes of blind time, well past the 10.8-second error budget
for a live window. That is intentional — the probe tells you an outage *is
happening*, it cannot tell you it was brief.

## What is not alerted

- **Rate limiter 429s.** Expected under load and self-healing; a spike is visible
  on the dashboard, not worth a page.
- **Incorrect submissions.** By design.
- **Live socket disconnects.** The SSE and polling fallbacks make these
  non-events (`docs/ANSWER-MODEL.md` and `src/lib/live/`). A4 alerts on the
  *server-side sync failing*, which the fallback cannot paper over.

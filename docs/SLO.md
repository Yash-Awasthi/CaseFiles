# Service level objectives

Scope: one live event window — the 3 hours from `LIVE` to `FROZEN`, plus the
publish step afterwards. Outside an event the site is a static-ish landing page
and nothing here applies.

Three objectives. Each has a number, a measurement, and a consequence when it is
missed. An objective without a measurement is a wish, so every row below names
the exact query or check that produces the number.

| # | Objective | Target | Measured by | Consequence when missed |
|---|-----------|--------|-------------|-------------------------|
| S1 | Availability during a live window | 99.9% | `/api/health` probe every 60 s, success = HTTP 200 with `"status":"ok"` | Every 0.1% is 10.8 s of a 3-hour window |
| S2 | Submit latency | p95 ≤ 300 ms | `durationMs` on the `submit` log line, p95 over 5-minute buckets | Players retry; retries hit the submission rate limiter and look like a lockout |
| S3 | Page latency | p95 ≤ 800 ms | Zone analytics p95 for `text/html` on `/case-files-*/**` | The waiting room feels broken at exactly the moment 200 people arrive |

## S1 — availability 99.9% of a live window

A 3-hour window is 180 minutes, so the error budget is **0.1% = 10.8 seconds**.
That is one failed 60-second probe outside the window, or none inside it. This is
deliberately unforgiving and it is the honest number: the probe interval (60 s)
is coarser than the budget, so *any* consecutive-probe failure means the SLO is
already broken and the operator should be talking about the event, not the
budget.

Worse in practice: a Workers + D1 outage is not a 10-second event. S1 therefore
functions as a binary "was the platform up" check for the window, not a budget to
spend. That is the intended reading — do not smooth it with a 30-day rolling
window, because there is no 30-day load to average against.

`/api/health` returns **503** when D1 does not answer a `SELECT 1`, which is what
makes this measurable. A probe that returns 200 while the database is down would
make the SLO unfalsifiable.

## S2 — p95 submit ≤ 300 ms

Measured server-side on the `submit` log line, so it excludes network time and
measures the part this codebase controls: authentication, anti-cheat lookup,
challenge validation, the D1 write, and the live-sync fire-and-forget.

Compute it per 5-minute bucket, not per event:

```sql
-- pseudo-SQL over the Workers log stream (one JSON object per line)
SELECT
  quantile(0.95)(toFloat64(JSONExtractInt(raw, 'durationMs'))) AS p95_ms
FROM logs
WHERE JSONExtractString(raw, 'action') = 'submit'
  AND JSONExtractString(raw, 'result') = 'ok'
  AND ts > now() - INTERVAL 5 MINUTE
```

p95 rather than mean: the tail is the visible failure. A submit that takes 2 s
has already been retried by an impatient player, and a retry consumes a
submission-rate-limit token, so latency failures cascade into lockouts.

300 ms is generous for the work involved (one indexed read plus one insert). If
p95 is above it, the cause is almost always D1 write contention from the
per-solve `challenges` update, not CPU.

## S3 — p95 page ≤ 800 ms

Measured at the edge by the zone's own analytics, for `text/html` responses under
the event path. Server render for the challenge page is a session lookup plus one
challenge read; 800 ms leaves room for a cold start and a slow client on venue
Wi-Fi.

Client-side JavaScript is excluded from S3 on purpose. The page is usable without
it (plain form submission), so a slow script must not be able to fail the
objective — that would make the SLO an argument for removing the progressive
enhancement, which is backwards.

## What is explicitly not an SLO

- **WebSocket live updates.** They are an enhancement; the page polls and then
  falls back to server-rendered state. Alerting on WS connection failure rate
  (§ alerts) is monitoring, not an objective — a WS outage with a working
  fallback must not consume the error budget, because the fallback is the design.
- **Leaderboard freshness.** It is computed from D1 on read; there is no cache to
  be stale.
- **Admin endpoint latency.** Admin actions are single-operator and already bound
  by explicit `409`s on conflicting transitions.

## Error budget policy

Because the window is 3 hours and the budget is 10.8 s:

- A missed probe during an event is **an incident**, opened in the runbook
  (`docs/RUNBOOK-EVENT.md`, live-event section), not a budget line.
- After the event, the only retro question that matters is whether the failure was
  ours (code) or the platform's (Workers/D1). If ours, it becomes an open item in
  `plan.md`. If the platform's, note it and move on — no amount of our engineering
  buys back a 10-second budget.

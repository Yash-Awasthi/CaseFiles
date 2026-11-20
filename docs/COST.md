# Cost per event (m6.4)

The model lives in `src/lib/cost/model.ts`; `pnpm cost:check` prints it and
`pnpm cost:check` exits non-zero when the estimate is over budget. The numbers are
measured inputs (load test request rate, schema write counts, artefact sizes), not
guesses, and the tests pin the shape of the model rather than the invoice.

## Formula

```
requests   = participants × 4 req/min × duration(minutes)
d1_reads   = requests × 6                    # session lookup + page render
d1_writes  = participants × 30 × 1.2 × 2      # submissions + solves
             + minutes × 2                    # live snapshots + audit
             + participants × 0.2             # hints, flags
do_requests= minutes × 60                     # one heartbeat per second
r2_writes  = participants × 30 × 0.25         # only cached (>4 KiB) artefacts
```

Overage = `max(0, quantity − included) / 1e6 × published price`. Included
allowances are the Workers Paid plan's monthly figures (10M requests, 25B D1 rows
read, 50M rows written, 1M DO requests, 1M R2 class-A writes). A single event is
compared against a whole month of allowance, which is conservative in the wrong
direction — it under-estimates when several events share a month.

## What one event costs

| Event | Requests | D1 reads | D1 writes | Modelled overage |
|---|---|---|---|---|
| 116 players, 4 h (dev) | 111,360 | 668,160 | 8,855 | **$0.00** |
| 195 players, 4 h | 187,200 | 1,123,200 | 14,900 | **$0.00** |
| 195 players, 48 h | 2,246,400 | 13,478,400 | 178,000 | **$0.00** |

The honest statement: at this size the marginal cost is **zero**, and the plan's
$5/month is the cost. The model matters if the product grows — a 50,000-player
event with 20 requests/minute is the first scenario that produces a non-zero line.

## Budget alert

`budgetVerdict(estimateUsd, budgetUsd)` returns `ok` below 80%, `warn` from 80%,
`fail` at or above 100%. `pnpm cost:check` exits 1 on `fail`, so it can gate a
deployment in CI once there is a real budget to compare against:

```bash
CASEFILES_BUDGET_USD=25 CASEFILES_PARTICIPANTS=195 pnpm cost:check
```

There is no billing API integration: the alert is against the *modelled* cost,
because the plan asks for a model, and a model that needs a Cloudflare token is a
model that is never run.

## Known limits

1. **SSE/WebSocket minutes** are not priced separately — they are counted as
   Durable Object requests. If the fallback SSE path dominates (blocked WebSockets),
   the real request count is lower and the DO count unchanged.
2. **R2 storage** (egress is free) is not modelled; the artefact digest measured
   1.28 MiB for 415 files, which is far below any storage line.
3. **Sharing a month across events** is not modelled; see above.

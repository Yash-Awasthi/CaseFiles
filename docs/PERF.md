# Performance

Measured, not estimated. Every number below comes from a command in this repo
that can be re-run; the commands are named next to the number.

## How it is measured

`scripts/load-live.ts` (`pnpm load:live`) seeds a real event, starts
`wrangler dev` on the built Worker, signs in once, and then opens N clients over
one transport for `--seconds`. The D1 cost is read from the isolate's own counter
(`/api/health?stats=1`, `src/lib/observability/db-stats.ts`), sampled every 5 s
during the run so the *connect burst* and the *steady state* are reported
separately — mixing them is how a per-client idle cost gets reported as ~7 when it
is really ~0.5.

Three honest limits:

- **Counters are per isolate.** Exact against `wrangler dev` (one isolate); a
  lower bound in production, where requests spread across isolates.
- **Statements, not rows.** The counter increments per `prepare`/statement. D1
  bills rows read, which for the idle queries here is 0–1 rows (`WHERE id > cursor`
  against an indexed prefix). So the count is a proxy for round trips and Worker
  CPU, and it is the conservative one.
- **Latency includes the dev server.** A p95 here is a regression signal, not a
  production SLO. `docs/SLO.md` defines the numbers that matter for players.

## Live-update cost per client (m3.2)

Steady state, per connected client per minute, 10–195 simulated clients:

| Transport | Before | After | Command |
|---|---|---|---|
| WebSocket → Durable Object (primary) | 0.68 | 0.68 | `pnpm load:live -- --clients 30 --seconds 60 --mode ws` |
| SSE (fallback) | **46.05** | **2.13** | `pnpm load:live -- --clients 10 --seconds 60 --mode sse` |
| Polling (last resort) | **47.14** | **8.36** | `pnpm load:live -- --clients 20 --seconds 90 --mode poll` |

At 195 clients with the venue mix (90 % socket / 8 % SSE / 2 % polling):

```
pnpm load:live -- --clients 195 --seconds 90 --mode mixed
→ 176/176 WebSocket clients open, 16 SSE, 3 poll
→ 777 frames delivered, 0 transport errors
→ 1,204 D1 statements in 110 s (10.9/s), 0.21 per client per minute steady state
→ /api/events/updates p95 3.8 s (dev server under 195 sockets; not a production number)
```

The pre-change municipal estimate was "~49 queries/s at 195 players" from the SSE
path alone. Measured, the SSE fallback alone was ~150 statements/s at that size,
and the socket path was already free. So the estimate was wrong in both
directions, which is why the counter exists.

### What changed

1. **SSE is now proxied from the Durable Object** (`src/pages/api/events/stream.ts`).
   The DO already knows what changed and fans it out to hibernating sockets; the
   route only translates its frames into `text/event-stream`. Idle cost: no D1
   read. The old per-tick D1 read is kept as a fallback for the case where the
   upgrade is refused, because a broken live channel must still leave players a
   working page.
2. **The polling fallback ticks every 30 s**, not 6 s (`src/scripts/live-feed.ts`).
   Cursors make every read conditional, so nothing is missed; the only cost is a
   later toast on the path that is reached only when both the socket *and* SSE fail.
3. **The counters themselves** (`src/lib/observability/db-stats.ts`), because
   without them this table would be a guess.

### What one poll actually costs

A poll is dominated by *authentication*, not by the update read:

| Work | Statements |
|---|---|
| session + participant + event (middleware, one join since m3.3) | 1 |
| event reload + lazy expiry check (`ensureCurrentEventState`) | 0–1 (0 unless the event is LIVE *and* expired) |
| cursor reads (`first_bloods WHERE id > ?`, `announcements WHERE id > ?`) | 2 |

That is why the interval, not the query, was the lever: caching the session for a
polling endpoint would be a security change to save statements on the path nobody
uses.

The 3 above was measured before m3.3 collapsed the auth chain into one join; the
`/api/events/updates` figures in this file predate it and are still valid as
*before* numbers for the live path (the join only makes them better).

## Q26 evidence enumeration (m3.3)

Q26 asks a player to open all 400 personnel files. That sweep is the heaviest
single thing a player does, and it is a loop of ordinary authenticated GETs, so it
is also the most honest load test in the repo: `scripts/profile-q26.ts`
(`pnpm profile:q26`).

| | Before | After (cold) | After (warm) |
|---|---|---|---|
| 400 files, concurrency 8 | 12.58 s sequential | **3.48 s** | **3.33 s** |
| median per file | 31.45 ms | ~8 ms | ~8 ms |
| D1 statements per file | **4.00** | **1.05** | **1.00** |
| bytes | 104.9 KiB | 104.9 KiB | 104.9 KiB |

The bytes did not change: the evidence is identical, and `tests/unit/instance-cache.test.ts`
asserts the cached instance equals a freshly generated one.

Where the four statements went:

| Work | Before | After |
|---|---|---|
| `findValidSession`: session, then participant, then event | 3 | **1** (one join) |
| `getEventRoster` per evidence request | 1 | 0 (5-minute per-isolate cache) |
| challenge re-derivation per evidence request | CPU | 0 (LRU) |

**The floor is the platform, and it is worth stating.** `/api/health` — one
statement, no evidence work — answers in **12 ms p50** on this host. 400 of anything
sequentially therefore costs ≥5 s; the sweep plateaus at 3.1–3.4 s at concurrency 8
*and* at 32. So "under 2 s with a warm cache" was not reachable locally at any
cache state, and the remaining cost is `wrangler dev`'s per-request overhead, not
the route. The gate in CI (`--budget-ms 8000 --max-statements-per-file 2`) is set
from that reality, and the statement count is the sharper of the two signals.

## Challenge page render

The 179 KB page was split in m1.4: the route is 20,744 B and the largest component
is 16,419 B. `pnpm check:pages` → `27 files, budget 25600 B, 0 over budget`.

Server render for a challenge page is a session lookup (one join), one challenge
read and the per-participant seed derivation. The derivation is the expensive part
and is memoised per (event, roll, slot) in the isolate — see
`src/lib/challenges/instance-cache.ts` and the Q26 section above.

## Evidence artefacts (m3.4)

Every evidence file is a pure function of (event, secret version, roster, roll,
slot, name), which `tests/unit/artefact-determinism.test.ts` proves by rendering all
415 files in this process and again in two separate child processes and comparing
SHA-256 per file. That test found real nondeterminism on its first run: Q18, Q23
and Q25 seeded their hiss and grain from `crypto.getRandomValues`, so two isolates
produced different bytes for the same player. They now use `seedOf(answer)` and a
xorshift32 generator (`challenges/shared/audio.ts`), and the four digests match.

Because the bytes are immutable, large artefacts are stored in R2 and served
without rebuilding (`src/lib/challenges/artifact-cache.ts`). The key carries the
roster digest, so an attribution edit cannot hit an object built before the edit.
Only files ≥ 4 KiB are cached — below that a round trip costs more than the build.
The bucket is optional: with no `ARTIFACTS` binding (a preview environment, a unit
test) the route generates as before.

Generation cost, all 415 files, one process (`pnpm tsx scripts/artefact-digest.ts --measure`):

| | |
|---|---|
| Total bytes | 1,278.7 KiB |
| Largest artefact | Q23 WAV, 703.2 KiB |
| Peak RSS growth for the sweep | < 1 MiB (reported 0 at MiB resolution) |
| Largest transient heap delta | Q25 PNG, 1.77 MiB |
| Slowest builder | Q25 PNG, 60.9 ms; Q23 WAV, 13.1 ms; Q18 WAV, 7.3 ms |

The bound a builder must not cross is 2 MiB per artefact, asserted for every file
in the determinism test: an artefact that grows into the megabytes is a memory and
egress problem at 195 players and junk in the cache. The transient heap delta is
the uncollected buffer of one render, not a leak — the sweep's peak RSS does not
grow with the number of files.

**Creating the bucket.** Local `wrangler dev` creates it on first use. For a
deployment:

```bash
pnpm exec wrangler r2 bucket create case-files-artifacts
```

If the bucket is missing in production the route still serves correct bytes (it
generates every time); the cache is a cost decision, never a correctness one.

## Reproducing

```bash
pnpm build                     # wrangler dev serves dist/, so build first
pnpm load:live -- --clients 195 --seconds 90 --mode mixed
pnpm load:live -- --clients 10  --seconds 60 --mode sse
pnpm load:live -- --clients 20  --seconds 90 --mode poll
pnpm profile:q26 -- --files 400 --concurrency 8
```

Each run seeds its own event, deletes it afterwards, and exits non-zero if any
client failed to connect — a load run that silently ran 3 of 195 clients is worse
than no run.

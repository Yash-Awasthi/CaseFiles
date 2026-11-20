# Difficulty calibration

The plan asks for one number per slot — the **median solve time** — and one assertion:
the ramp rises. This document records how that is measured, what the bands are, and
what is still a human judgement.

```bash
pnpm calibrate                     # live solves from the local D1
pnpm calibrate --slug <slug>       # any event
pnpm calibrate --remote            # the deployed database
pnpm calibrate --simulate          # a deterministic 20-player run (tool check)
pnpm calibrate --strict            # exit 1 on a ramp violation or an empty slot
pnpm calibrate --json              # machine-readable, for a wrap report
```

## How the measurement works

- **Per slot, per participant:** solve time is the gap from that player's *previous*
  solve to this one; the first slot is measured from `events.started_at`. A player's
  own pace is therefore the unit, not wall-clock time since the event opened.
- **Median, not mean.** One player who walks away for an hour must not move the
  number; with twenty players a single outlier would dominate a mean.
- **Negative gaps are dropped.** Two solves stamped in the same second produce a
  zero, and a clock skew produces a negative — neither is a duration, so neither
  enters the median.
- **Only players who reached a slot are counted.** A slot solved by three people has
  a three-sample median and the report says so (`solves` column).

## The bands

Bands are a **design statement per tier**, kept in `src/lib/admin/calibration.ts` so
they are diffable and reviewable:

| Tier | Slots | Band (seconds) | Rationale |
|---|---|---|---|
| `easy` | 1–6 | 90–600 | The player is learning the interface as well as the puzzle; a fast solve is not suspicious, and a slow one is expected. |
| `medium` | 7–18 | 150–900 | Evidence chains start crossing slots. Under 2.5 min means the answer was guessable; over 15 min means the material is not enough. |
| `hard` | 19–29 | 240–1200 | Multi-artefact synthesis. |
| `capstone` | 30 | 300–1800 | Deliberately the longest single slot. |

A report verdict is one of `in-band`, `too-fast`, `too-slow`, `no-data`, `no-band`.
`no-band` is deliberate: a tier with no documented band reports that rather than
borrowing another tier's numbers.

**Ramp violations** are a later slot whose median is more than **15%** below the
previous slot's. The tolerance exists because medians of small samples are noisy;
two slots inside the same tier are allowed to trade places slightly.

## What is still a human task

`pnpm calibrate --simulate` proves the measurement, the report shape and the ramp
comparison against 20 synthetic players — it is labelled `SIMULATED — not calibration
data` in its own output and it is never used to set a band. **Real calibration needs
the next 20-player rehearsal** (`docs/RUNBOOK-EVENT.md` → game day): run
`pnpm calibrate --slug <rehearsal-slug> --strict` afterwards and adjust the bands in
one commit with the report attached. Until then the plan row stays `needs-human` for
the numbers and `verified-here` for the tooling.

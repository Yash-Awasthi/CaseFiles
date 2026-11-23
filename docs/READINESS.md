# Readiness evidence

Every open plan row that needs a person, a licence, a budget or a real user has a
readiness check. A check does not do the human work; it reads the record of it.

## Where evidence lives

Evidence is committed under `ops/readiness/<id>.json`. The file stem is the check
id. A person writes the file and a reviewer sees it in the diff; nothing generates
it, and `pnpm readiness` never writes to it.

## Outcomes

- MISSING: the evidence file is absent.
- FAIL: the file is present but forged, partial or malformed (bad JSON, a
  placeholder name, a missing field).
- PASS: every field the check needs is present and real.

A PASS proves the block is real, not that the human work happened, so guarded plan
rows stay `[ ]` until the work itself is done.

## Commands

```
pnpm readiness            # table of every check and its outcome
pnpm readiness --json     # the same, as one JSON object
pnpm readiness --only <id>
```

`pnpm readiness --strict` is the event gate: it exits 1 when any check is missing
or failing, and when no checks are loaded. A failure before the event is a hard
stop, not a warning.

## Writing a check

Each module in `scripts/lib/readiness/checks/` exports a `ReadinessCheck`. Its
docblock is the evidence schema: the fields it reads, their shape, and what a real
value looks like. Add the fixture under `ops/readiness/` in the same change so a
reviewer sees the requirement and the record together.

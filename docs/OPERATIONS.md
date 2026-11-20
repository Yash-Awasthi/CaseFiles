# Operations — changing the event without changing the case

The rule that overrides every procedure below: **slots 1–30 keep their identity
forever.** A slot number is the stable key behind solves, scoring, attribution,
hints and the archive. Add slots; never renumber.

## Add a slot (31+)

1. `challenges/<nn>/index.ts` with `metadata.slot` set to the new number, a
   `basePoints` above slot 30's, hints, and a `validate` that is total (rejects
   everything it does not accept).
2. Register it in `src/lib/challenges/registry.ts` (`REAL_CHALLENGES`).
3. If it needs an answer per player, set `attributionEnabled: true` and add the map
   to the attribution source; `pnpm test -- --project workers attribution` must pass,
   and the start route will refuse to start an event whose maps are incomplete.
4. `pnpm db:generate` + `pnpm db:migrate:local` so `challenges` has the row; the
   sync path (`syncChallengeRows`) runs at seed/start.
5. `pnpm docs:challenges` regenerates the per-slot README.
6. Add a hint-ladder fixture to `tests/unit/hint-review.test.ts` coverage (it runs
   over the registry automatically) and an accept/reject case to
   `tests/unit/answer-fixtures.test.ts` if the answer format is new.
7. `pnpm verify`. Then a rehearsal: `pnpm rehearse`.

`TOTAL_SLOTS` is derived from the registry, so the UI, scoring ladder and progress
line follow automatically.

## Add or change a hint

- Hints live in the module (`hints: [{order: 1, …}, {order: 2, …}]`), max two.
- The hint must not contain the answer (`tests/unit/hint-review.test.ts` fails if it
  does), and hint 2 must add information rather than repeat hint 1.
- Revealing any hint halves that slot's score once; there is no way to un-hint.
- `pnpm docs:challenges` after editing.

## Change scoring

**Don't.** Base points per slot, the 0.5 time floor, the 0.5 hint factor and the
0.25 absolute floor are pinned by `tests/unit/scoring-calculate.test.ts` and
`tests/workers/scoring-aggregate.test.ts`. A change invalidates every score ever
recorded, including in the public archive, and cannot be recomputed for an event
that has already been published.

The one legitimate change is a *new* slot's `basePoints`, which must be higher than
the slot before it — the monotonicity test enforces the property, not the numbers.

## Rotate a secret

```bash
wrangler secret put EVENT_SECRET      # or ADMIN_SECRET / RATE_LIMIT_SECRET
# all sessions become invalid; announce before, not after
```

- `EVENT_SECRET` rotation breaks every derived answer for an event in progress:
  only rotate during READY or after ARCHIVED.
- `secret_version` on the event records which secret generation it used; a new
  version means new answers, so bump it deliberately (`SECRET_VERSION_BINDINGS`).
- `ADMIN_SECRET` rotation logs everyone out of `/admin` and nowhere else.

## Publish results

`POST /api/admin/advance {action:'publish'}` after review. Then:

1. `pnpm report:export <slug>` — private CSV, outside the repo.
2. `pnpm replay:export <slug>` — `public/replay/leaderboard.json`.
3. `pnpm replay:scrub` — refuses prohibited data in the static archive.
4. `pnpm build` and deploy. The archive must work with the backend stopped
   (covered by `tests/e2e/wrap.spec.ts`).

There is no un-publish. A correction after publication is a new, audited state
change: publish again, and record what happened.

## Delete participant data

`pnpm privacy:purge` lists events past 90 days; `--apply` deletes. One participant:
`DELETE /api/admin/participant?event=<slug>&roll=<n>` (audited). See
`docs/PRIVACY.md`.

## Host a second event on the same deployment

One deployment can serve several events. Everything player-facing is keyed on the
slug, so the only thing that must not be shared is the secret:

```bash
node --experimental-strip-types scripts/create-event.ts --slug case-files-2026-b --name "Case Files — November" --roll-start 26000000 --roll-end 26000119
wrangler secret put EVENT_SECRET_CASE_FILES_2026_B
wrangler d1 execute casefiles --remote --command "UPDATE events SET secret_version='event:case-files-2026-b' WHERE slug='case-files-2026-b'"
```

- `secret_version` `event:<slug>` resolves to `EVENT_SECRET_<SLUG_UPPER_SNAKE>`. A
  bare `v1` still means the shared `EVENT_SECRET`, so single-event setups are
  unchanged. An unknown version or a missing binding throws — there is no fallback.
- Different secret ⇒ different evidence for the same roll number. Two events never
  produce the same answer sheet.
- Participants, solves, challenges and standings are all scoped by `event_id`; a
  session belongs to one event and API routes act only on that event.
- One `WORKER`/`DB`/KV is fine: the cost model (`docs/COST.md`) is linear per event.

## Practice mode

`/<slug>/practice` serves slots 1–10 on a fixed investigator (roll 25_115_000).
It uses the real generator and the real validator, and writes nothing: no
submission, no solve, no score, no leaderboard, no hint cost.

- Open while the event is READY, LIVE or FROZEN; closed once ARCHIVED.
- Rate-limited per IP by `PRACTICE_LIMITER` (30 requests/minute): practice is
  reachable by any logged-in player without touching event state, so the limit is a
  cost guard, not a fairness rule.
- Practice answers are *not* the player's own: the fixed roll means the evidence
  they see in practice is not the evidence they will see in the event.

## Team events (optional)

Teams are 2–4 players with one captain. They do not change scoring or attribution:

```bash
# create with a captain, then fill
curl -X POST "$ADMIN/api/admin/teams?event=<slug>" -H 'content-type: application/json' \
  -d '{"action":"create","name":"Night Shift","captainRoll":26000001}'
curl -X POST "$ADMIN/api/admin/teams?event=<slug>" -H 'content-type: application/json' \
  -d '{"action":"add","teamId":1,"roll":26000002}'
curl "$ADMIN/api/admin/teams?event=<slug>"          # standings, summed member score
```

- Each member keeps their own score, progression and codename. Team standings are a
  read of those rows; nothing is merged.
- A captain with teammates must hand over (`"action":"captain"`) before leaving.
  The last member may leave, which disbands the team.
- A participant is on at most one team; a team holds at most four.
- Attribution still maps to one roll: a team that shares answers is detected
  per member, which is exactly what the collusion report expects.

## What must never change in place

| Thing | Why |
|---|---|
| Slot numbers | every solve, score and archive entry keys on them |
| Answer derivation for an event in progress | mid-event change strands players on a slot they answered correctly |
| `started_at` | every score is derived from it; extend duration instead |
| Published standings | the public record; corrections are new published states |
| A team's captain while the event is LIVE | the captain is who the organiser contacts; hand over, do not reassign silently |

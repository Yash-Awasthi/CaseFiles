# Data inventory, retention and erasure (m6.3)

What the system holds about a person, why, and for how long. Kept deliberately
short because it has to stay true: every row below maps to a column in
`src/lib/db/schema.ts`, and every "deleted by" maps to code in
`src/lib/privacy/retention.ts`.

## Inventory

| Data | Where | Purpose | Notes |
|---|---|---|---|
| Roll number | `participants.roll_number` | login identity, leaderboard, per-player answer derivation | not a secret; roster is known to participants |
| Access-code hash | `participants.access_code_hash` (SHA-256 hex) | verify the code without storing it | the plaintext lives only in the organiser's gitignored CSV |
| IP hash | `admin_actions.payload`, login rate-limit rows | abuse detection, throttling | hashed with `EVENT_SECRET`, never the raw IP |
| Session token hash | `sessions.token_hash` | authenticate a browser session | token itself is in an httpOnly cookie |
| Submissions | `submissions.submitted_answer`, `is_correct`, `created_at` | scoring, anti-cheat review, dispute resolution | the answer text is personal data when it is a codename |
| Solves | `solves` (timing, factors, score) | scoring and the post-event report | |
| Hint usage | `hint_usage` | scoring (hint halving) and false-positive review | |
| Reviewer flags | `submission_flags` | fast-solve and collusion review | never used to punish automatically |
| Anti-cheat events | `anti_cheat_events` | strike counting | stores the foreign answer that was submitted |
| Admin audit | `admin_actions` | who changed what, when | retained: it is the accountability record, and contains ids, not names |
| Public standings | `public/replay/leaderboard.json` | the post-event archive | roll numbers + scores; published by design |

Nothing else. No email, no device fingerprints, no third-party analytics.

## Retention

- Participant data (everything keyed to a `participants` row) is deleted **90 days
  after the event ends** (`RETENTION_DAYS` in `src/lib/privacy/retention.ts`).
- "Ends" = the first transition out of `LIVE`, stamped into `events.ended_at`.
- An organiser can opt an event out with `events.keep_data = 1`; the sweep skips it.
- The sweep is `pnpm privacy:purge` (dry run) and `pnpm privacy:purge --apply`
  (delete). It writes `events.purged_at`, so a second run does nothing.
- Survives the purge: the event row, its challenges, the audit log, and the static
  replay export. None of those identify a participant beyond the already-public roll
  number and score.

## Access and erasure

- `GET /api/admin/participant?event=<slug>&roll=<n>` returns everything held about
  one participant as JSON (the export is the same shape the retention preview uses).
- `DELETE /api/admin/participant?event=<slug>&roll=<n>` deletes it: sessions,
  submissions, solves, hints, flags and anti-cheat rows, then the participant row.
  Audited as `admin_participant_erased`.
- Both are admin-only and covered by `tests/workers/retention.test.ts`.

## Notice shown at login

> We store your roll number, a hash of your access code, a hashed IP address, your
> submissions and their timings. Participant data is deleted 90 days after the
> event; ask the organiser for a copy or for erasure.

## Known gaps

1. **No scheduled trigger.** The sweep is a command, not a cron. On Cloudflare that
   would be a Cron Trigger calling a small route; the code is ready, the deployment
   wiring is not.
2. **Backups are outside this policy.** `pnpm db:export` writes a gitignored dump;
   an old dump is a copy of the data and must be deleted on its own schedule.
3. **The audit log keeps ids.** After a purge those ids no longer resolve, which is
   the intent, but "who was participant #41" is not recoverable — by design.

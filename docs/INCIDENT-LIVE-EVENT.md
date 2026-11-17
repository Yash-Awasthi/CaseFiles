# Incident playbook — a secret leaks during a live event

Three secrets exist. Two can be rotated while players are playing; one cannot,
by construction. This document says what each one does, what rotating costs, and
what to do instead.

| Secret | What it protects | Rotate mid-event? |
| --- | --- | --- |
| `EVENT_SECRET` | Every player's evidence and answer (`v1` in `SECRET_VERSION_BINDINGS`, `src/lib/crypto/secrets.ts`) | **No — impossible by design.** Follow §2. |
| `ADMIN_SECRET` | The admin login password (`src/lib/admin/auth.ts`) | Yes — logs admins out *if* you also revoke their sessions (§3). |
| `RATE_LIMIT_SECRET` | The only thing stored about a client IP: `HMAC(ip, secret)` in `login_rate_limit.subject` / `admin_login_rate_limit.ip_hash` (`src/lib/auth/rate-limit.ts`) | Yes — resets the counters (§4). |

## 1. What `EVENT_SECRET` actually is

Every case file is generated, not stored:

```
event root key   = HMAC(EVENT_SECRET, frame[EVENT_KEY, secretVersion, slug])
participant seed = HMAC(event root key, frame[PARTICIPANT_SEED, rollNumber])
challenge seed   = HMAC(participant seed, frame[CHALLENGE_SEED, slot])
```

(`src/lib/crypto/derive.ts`.) The seeds feed the per-challenge RNG: codenames,
clue values, audio transcripts, answer strings. The event row stores only
`secret_version` (`v1`), never the secret itself.

Two consequences:

- Rotating the secret changes the root key, therefore every seed, therefore every
  player's evidence **and** every correct answer. Players who already hold a
  printed clue would be looking at evidence that no longer matches their
  submission form, and every answer already submitted would score as wrong.
- There is no fallback path. `resolveEventSecret()` throws for an unknown version
  and for a missing binding; it never falls back to another version, so a
  mistaken rotation surfaces as a hard error rather than as silently different
  answers. That is deliberate: silent divergence under a live event is worse than
  a visible failure.

Without the secret on disk or in a client, a player cannot compute another
player's answers; with it, they can compute anyone's.

## 2. `EVENT_SECRET` leaked mid-event

1. **Do not rotate.** Rotation destroys every in-flight case file (see §1) and is
   not a repair, it is a second incident.
2. Contain first: revoke whoever can read the secret (Cloudflare dashboard access,
   `wrangler` tokens, CI variables), and check `admin_actions` for unexpected
   admin logins (`SELECT * FROM admin_actions ORDER BY created_at DESC`).
3. Measure the exposure: which participants could the holder answer for, and when
   did the leak start? Any solve inside that window on an affected roll is suspect.
4. Use the detection that already exists rather than inventing punishment:
   - `/admin` → **Anti-cheat events**: a submission matching another participant's
     answer on an attribution-enabled slot (m1.3.3 keeps these as evidence).
   - `/admin` → **Shared answers on fixed slots**: identical normalized answers on
     the ten slots that share one answer for everyone.
   Both are read-only facts for a human decision. Do not auto-ban; a shared answer
   is also what a conversation in the hallway looks like.
5. Rehearse the decision with the organiser: options in increasing cost are
   (a) accept the risk for the remaining time if the window is short and the
   leaderboard is not decisive, (b) freeze the event (`action: review`), publish
   what is verifiable and disqualify the affected rolls after review, or
   (c) abandon the run and re-run on a fresh event.
6. **For the next event**, issue a new secret version instead of reusing the
   leaked one: add `v2: 'EVENT_SECRET_V2'` to `SECRET_VERSION_BINDINGS`, run
   `wrangler secret put EVENT_SECRET_V2`, and create the event with
   `secret_version = 'v2'`. Keeping `v1` in the map is what lets old events stay
   reproducible (`tests/unit/crypto-derive.test.ts` pins that an added version
   does not move a `v1` event's vectors).

## 3. `ADMIN_SECRET` leaked

The value **is** the admin login password (`verifyAdminPassword` compares against
it). It is *not* the key for admin session tokens: those are the SHA-256 of a
random token, stored in `admin_sessions` (`src/lib/auth/session-token.ts`), so
rotating the password does **not** invalidate sessions that already exist.

1. `wrangler secret put ADMIN_SECRET`, then redeploy.
2. Revoke the stale sessions by hand, or the leak keeps its access until the
   cookies expire:
   ```bash
   pnpm wrangler d1 execute case-files-db --remote --command \
     "UPDATE admin_sessions SET revoked_at = unixepoch() WHERE revoked_at IS NULL;"
   ```
3. Check `admin_actions` for rows you did not author (`SELECT * FROM admin_actions
   ORDER BY created_at DESC LIMIT 50;`) — every admin mutation is audited there.
4. Nothing player-facing depends on this secret: participant sessions use their
   own token hashes and no evidence is derived from it.

Expect old cookies to keep working if step 2 is skipped — that is the whole
reason the check exists.

## 4. `RATE_LIMIT_SECRET` leaked

It only salts the stored IP identifier: `hashIp(ip, secret)` → hex, kept as
`login_rate_limit.subject` and `admin_login_rate_limit.ip_hash`. Raw IPs are
never stored. Rotating it makes existing rows unlinkable to new requests, i.e. it
resets the counters once. Rotate, redeploy, and watch the login rate-limit rows
for a burst in the next minutes. No player data depends on it.

## 5. After any incident

- Write down: which secret, how it leaked, the exact time window, the rolls
  affected, and the decision taken.
- Keep the database export taken during the event (`wrangler d1 export ... --output backups/<slug>-incident.sql`).
- If the run had to be abandoned, keep `events/<slug>/access-codes.csv` until the
  review is closed, then delete it as the checklist says.

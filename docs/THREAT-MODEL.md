# Threat model (m6.2)

Actors, assets, and the controls that exist. Written from the code, not from a
template: every control names the file that implements it, and every gap says what
is missing rather than implying a control that is not there.

## Assets

| Asset | Where it lives | If leaked |
|---|---|---|
| Answers and ownership maps | derived at request time from `EVENT_SECRET`; never in the bundle, never in the DB | a participant can skip the case |
| `EVENT_SECRET` | Worker secret | every per-player answer becomes computable |
| `ADMIN_SECRET` | Worker secret, hashed comparison | full operator control |
| Access codes | organiser CSV (`events/`, gitignored); SHA-256 in `participants.access_code_hash` | account takeover for every player |
| Session tokens | httpOnly cookie; SHA-256 in `sessions.token_hash` | impersonation of one player |
| Participant data | D1 (roll, submissions, timings) | privacy harm; see `docs/PRIVACY.md` |
| Audit log | `admin_actions` | loss of accountability if deleted or forged |

## 1. Player (curious, cheating, or automating)

| Threat | Control | Gap |
|---|---|---|
| Read the answer from the page/bundle | public data carries no answer; ownership maps are server-side only; `tests/unit/attribution-source.test.ts` and the answer-fixture suite pin it | — |
| Brute-force a slot | per-participant `PLAYER_ACTION_LIMITER` (10/min) on submit and hint (`src/pages/api/hint.ts`, `src/pages/api/submit.ts`) | a distributed set of accounts is not slowed; that is collusion, handled below |
| Submit another player's answer | attribution slots validate against the *submitter's* map and raise a strike (`anti_cheat_events`) | 21 slots are not attribution-enabled (see `docs/ANSWER-MODEL.md`) |
| Copy a neighbour's sequence | reviewer flags: fast-solve, collusion pairs and shared-answer clusters (`src/lib/anti-cheat/`) | flags never punish automatically; a human decides |
| Skip ahead by URL | `getChallengeAccessStatus` gates on `currentChallenge` and solves; a locked slot 403s on submit | — |
| Steal a session | httpOnly, SameSite cookie; token rotated on login; sessions revocable by admin | no device binding (accepted: shared lab machines are the norm) |
| Fixate a session | a new token is issued at login and the old one is not reused | — |
| Get the answer by timing | scores derive from server `started_at`, never client time | — |

## 2. Event operator (mistake or malice)

| Threat | Control | Gap |
|---|---|---|
| Wrong event state | forward-only transition table, conditional update, `tests/workers/event-state.test.ts` | an operator with DB access can still edit rows |
| Silent score change | every mutation writes `admin_actions`; manual adjustments store the previous score (`adjustStanding`) | the audit log has no append-only guarantee at the DB level |
| Announcement typo | 60-second undo window, audited (`deleteAnnouncement`) | after 60 s the message stands |
| Publish, then change results | `ADJUSTABLE_STATES` refuses adjustments after `RESULTS_PUBLISHED` | — |
| Cross-event access | every admin read/write is scoped by `event.id` from the guard | — |
| Admin CSRF | `isSameOrigin` + JSON content-type requirement (`src/lib/admin/guard.ts`) | a same-site XSS would defeat it |

## 3. Cheater with account access (collusion)

- Attribution maps make a *shared* answer visible: submitting a foreign answer
  counts a strike, and three strikes eliminate (`src/lib/anti-cheat`).
- Sequences are compared for order overlap and shared wrong answers; results are
  reviewer signals, exported as CSV for the wrap.
- Timing flags catch the "answer arrived by phone" case without punishing a fast
  genuine solve: `FAST_SOLVE_MS = 3000`, idempotent per challenge.

## 4. Platform (Cloudflare)

- Secrets are Worker secrets, not env files in the repo; `.dev.vars` is gitignored.
- Security headers: HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `X-Frame-Options` (`src/lib/security/headers.ts`), plus the
  Astro CSP with script hashes (`astro.config.mjs`) — no `unsafe-inline` for
  scripts, `'unsafe-inline'` for styles only.
- Cache: authenticated responses are `no-store` unless the route explicitly asked
  for `private` (`src/middleware/index.ts`), so a shared cache cannot hand one
  player another player's page.
- D1 statements are parameterised through Drizzle; the only interpolated SQL is in
  export scripts that validate the slug against `^[a-z0-9-]+$`.

## Rate-limit matrix (per route)

| Route | Key | Limit | Binding |
|---|---|---|---|
| `POST /api/auth/login` | roll number | 10 / 60 s | `LOGIN_ROLL_LIMITER` |
| `POST /api/auth/login` | hashed client IP | 200 / 60 s | `LOGIN_IP_LIMITER` |
| `POST /api/admin/login` | hashed client IP | 10 / 60 s | `ADMIN_LOGIN_LIMITER` |
| `POST /api/submit` | participant id | 10 / 60 s | `PLAYER_ACTION_LIMITER` |
| `POST /api/hint` | participant id | 10 / 60 s | `PLAYER_ACTION_LIMITER` |
| `GET /api/leaderboard`, `/api/session`, pages | none | — | public reads; the cache policy above is the control |

The IP key prefers Cloudflare's `CF-Connecting-IP` (set by the platform, not
forgable on a proxied request) and falls back to the first `X-Forwarded-For` hop
when that header is absent — which is the local/dev case. Behind a non-Cloudflare
proxy the fallback would be spoofable: that is a deployment constraint, documented
rather than tested. No test asserts a forged header is ignored, because the
platform header is simply read first.

## Explicitly not done

- **Penetration test.** Booked, not performed; the five areas to target are answer
  leakage in bundles, session fixation, admin CSRF, evidence IDOR and rate-limit
  bypass by header spoofing.
- **CSP report-only phase.** The policy is enforced directly because it is hash-based
  and verified by the e2e suite; a report-only phase would have been the safer
  rollout for a nonce implementation, which we did not need.
- **Per-route WAF rules.** Cloudflare-level rules are deployment configuration, not
  in this repository.

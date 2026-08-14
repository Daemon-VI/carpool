# Project state

**As of 14 August 2026 — v0.2, multi-user.**

## What exists and how it was verified

| Area | State | Verified by |
|---|---|---|
| Billing engine | Complete | 26 unit tests |
| Offline write queue | Complete | 11 unit tests |
| Database schema, roles, RLS | Complete | RLS suite against real Postgres |
| Client queries and RPCs | Complete | 33 integration checks against real Postgres |
| Email + password accounts | Complete | Exercised by the integration suite |
| Pools: create, join by code | Complete | Integration suite |
| Group admin, platform admin | Complete | Both suites |
| Admin editing any pool's trips | Complete | Both suites, including the negative case |
| App screens (8) | Complete | Bundles for Android (911), iOS (912), web (550 modules) |
| Installable web app (PWA) | Complete | Built and served locally; manifest, icons and iOS meta verified |
| Render deployment blueprint | Written | Build reproduced locally the way Render runs it (`npm ci`, no `.env`, env vars only); **never deployed** |
| Password recovery screen | Complete | Typechecks and bundles; **not tested against a real inbox** |
| Keep-alive for Supabase pausing | Written | **Never run — needs a deployed project** |

Both `tsc` passes are clean. 37 unit tests pass.

## Running on a real device

**As of 14 August 2026 the app launches on an Android phone against the live
Supabase project.** That closes the longest-standing gap: it now renders, not
just bundles.

Two things had to be fixed to get there, both worth remembering:

- **`EXPO_PUBLIC_SUPABASE_URL` must be the bare project URL**, with no
  `/rest/v1/` on the end — supabase-js appends that itself, and the doubled path
  404s every request.
- **Expo Go cannot reach Metro over this network.** Metro was listening, the QR
  carried the right IP and the firewall allowed the node binary, which points to
  AP isolation on the router. Use `npx expo start --tunnel -c`; `@expo/ngrok` is
  already a devDependency. The `-c` is required after any `.env` change, because
  `EXPO_PUBLIC_*` values are inlined at bundle time.

## What has NOT been verified

How much of the UI has actually been exercised on device is still unknown —
launching is not the same as having logged a trip and produced a bill. Layout
and touch targets across the eight screens remain unconfirmed.

Specifically unproven:

- **Password reset end to end.** The flow is now built: a recovery link lands on
  the web app, `PASSWORD_RECOVERY` from `onAuthStateChange` gates the whole app
  behind a *Choose a new password* screen, and the tokens are stripped from the
  URL afterwards. It has not been exercised against a real inbox, and it needs
  the deployed URL set as **Site URL** in Supabase to work at all.
  On a *native* build there is still no `carpool://` deep-link handler, so reset
  there continues to hand off to a browser.
- **Email confirmation.** If the Supabase project has confirmations enabled,
  signup will not sign the user straight in. The screen says so, but the flow
  has only been tested with confirmations off (the local default).
- The keep-alive workflow has never fired. It needs the repo on GitHub, which
  deploying to Render requires anyway.
- **`render.yaml` has never been validated by Render.** The service, build and
  env fields follow the documented blueprint spec, but the `routes` and
  `headers` examples are collapsed in Render's docs and could not be read. If
  the blueprint is rejected on those keys, the same single-page rule is two
  fields in the dashboard: Redirects/Rewrites → Source `/*`, Destination
  `/index.html`, Action `Rewrite`. Nothing else depends on them, and the app
  works without the rewrite — only refreshing a deep link would 404.
- Realtime is not used: a second phone sees new trips on refresh, foreground, or
  pull-to-refresh, not instantly.

## Two bugs the database tests caught

Both would have shipped and broken everything, and neither is visible by reading
the code:

1. **No table grants.** RLS decides *which rows*; SQL grants decide whether the
   role may touch the table at all. Policies alone give "permission denied for
   table groups" on every single request. Later the same gap turned up for
   `service_role`, which would have broken every server-side task.
2. **`INSERT ... RETURNING` also runs the SELECT policy.** `create_group`
   returns the new id, so `groups_select` was evaluated — and at that instant
   the creator was not yet a member, because the membership row is written on
   the next statement. It failed pointing at the *insert* policy, which was
   correct. Fixed by making the function `SECURITY DEFINER`.

## Known operational risks

- **Supabase Free pauses after 7 days of low activity.** A quiet holiday week
  takes the app down until someone restores it from the dashboard. Mitigated by
  the daily keep-alive workflow; removed entirely by the Pro plan (~$25/mo).
- **Expo Go supports SDK 54 only**, so the project is pinned there. It is a
  ceiling imposed by the tooling, not a choice. Moving to EAS builds lifts it.
- **GitHub disables scheduled workflows** in a repo with no commits for 60 days,
  which would silently disarm the keep-alive.

## Decisions worth knowing

- **Email + password** rather than phone OTP, as asked for.
- **Anyone in the pool can log a drive**, not just the driver — whoever has a
  free hand records it.
- **Trips upsert on (group, date, leg)**, so two people logging the same drive
  converge on one row instead of racing to duplicate it.
- **Members are deactivated, never deleted**, so past bills stay reproducible.
- **Platform admin is not grantable from the app** — only by SQL.
- **No bulk "delete all trips."** It existed in v0.1 when data was local; on a
  shared ledger it wipes everyone's bill. Individual trips are still deletable.
- **The admin edits by switching into a pool**, not through a separate editor.
  The database already grants a platform admin the same rights as a member in
  any pool, so a parallel admin UI would be extra surface area for no extra
  capability — and one more thing to drift. `isMember` on the carpool context
  drives a standing warning while you are in someone else's pool.
- **The admin screen was read-only at first**, on the reasoning that an
  overseer audits rather than rewrites. Changed on request: in a pool this small
  the admin is also the person who fixes a mistyped Tuesday.

See `docs/ARCHITECTURE.md` for the reasoning.

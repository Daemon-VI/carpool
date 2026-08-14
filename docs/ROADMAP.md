# Roadmap

## Milestone 1 — single-phone logging ✅

Log drives, price them, produce a monthly bill, share it as text.

## Milestone 2 — everyone on their own phone ✅

Accounts, shared pools, group admin, platform admin oversight, offline writes.
Schema and client contract both tested against real Postgres.

## Milestone 3 — make it survive contact with real use

In rough priority order. The first two are gaps, not enhancements.

1. **Finish password reset.** `resetPasswordForEmail` sends a link that opens a
   web page; there is no deep-link handler to complete it in the app. Needs a
   `carpool://` scheme, `expo-linking`, and a set-new-password screen. Until
   then a forgotten password is a support conversation.
2. **Decide on email confirmation.** With confirmations on, signup does not sign
   the user in and they must find the email. With them off, anyone can register
   any address. For a colleague pool, off plus the invite code is reasonable —
   but make it a decision rather than a default.
3. **Run it on a phone.** Nothing below the UI is unverified any more; the UI
   itself has never been rendered on a device.
4. **Close a month.** Write the bill into `settlements` and mark it paid, so
   editing an old trip cannot change a total people already settled. The table
   and its admin-only policy already exist.
5. **Recurring weekday template.** "Same four people, same 20 km, Monday to
   Friday" in one tap. The biggest remaining friction in daily use.

## Milestone 4 — the things that get asked for next

- **UPI deep links** on each settlement row. The highest-value small feature for
  an Indian pool.
- **Realtime.** A second phone currently sees new trips on refresh, foreground
  or pull-to-refresh. Supabase realtime on `trips` makes it instant.
- **Partial rides** — dropped halfway. Needs per-rider distance; the share
  calculation is the only place that changes.
- **Multiple cars** — a `vehicles` table and a picker; mileage moves from the
  group to the vehicle.
- **Push notifications** — "nobody has logged this morning's drive yet."

## Operational work, not features

- **Arm the keep-alive.** Add the repository secrets, then confirm it actually
  fired. Supabase Free pauses after 7 days idle, and GitHub disables cron in
  repos idle for 60 days — so the mitigation has its own failure mode. If the
  pool depends on this, the Pro plan is the honest answer.
- **Move off Expo Go — this is the blocker for real use, not a nicety.** Expo Go
  fetches the bundle from Metro on a developer's laptop at every launch, so the
  app only works while someone is running `npm start`. A `preview` EAS build
  compiles the bundle in and removes that dependency entirely; after it, the only
  thing that must stay up is Supabase.

  `eas.json` carries the Supabase credentials per profile because EAS builds in
  the cloud from the committed repo and `.env` is gitignored — without them the
  build succeeds and the app fails at the login screen, which is a confusing way
  to find out.

  Doing this also lifts the SDK 54 ceiling, since that limit is Expo Go's. Do
  both in one change.
- **Back up the database.** Free-plan projects have no point-in-time recovery. A
  monthly `pg_dump` via the same workflow runner is enough for this data volume.

## Deliberately not planned

- **Live GPS distance tracking.** The route is the same every day. A number
  typed once in settings beats a background location permission, a battery
  drain, and a privacy conversation.
- **In-app payments.** Handling other people's money brings compliance weight a
  four-person pool does not need. UPI deep links get the same result.
- **Bulk delete of trips.** Existed in v0.1 when the data was local. On a shared
  ledger, one tap wiping everyone's month is not a feature.

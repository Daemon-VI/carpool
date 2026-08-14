# Architecture

## Shape

```
App.tsx                    navigation + theme
  └── CarpoolProvider      all app state, persisted to the device
        └── screens/       Today · LogTrip · Bill · Members · Settings
              └── billing/ pure functions — no React, no storage, no I/O
```

The dependency arrow only ever points down. `src/billing` imports nothing from
the app, which is what makes it testable in plain Node and reusable unchanged
when a server needs to compute the same bill.

## Decisions worth knowing

### One codebase for both phones

React Native via Expo. The user base is mixed iPhone/Android, the UI is forms
and lists, and there is no platform-specific hardware need — so a shared
codebase costs nothing in capability. Expo Go also means the pool can run the
app today from a QR code, with no App Store review and no ₹8,000 developer
account, which matters a lot for something four colleagues use.

### Money is integer paise, everywhere

`src/billing/money.ts` converts to minor units before any arithmetic. Splitting
₹281.66 three ways in floating point and adding the parts back does not give
₹281.66 — and a ledger that drifts by a paisa every few days stops being
trusted. `splitEvenly` guarantees the parts sum exactly to the total, and hands
the indivisible remainder to a different person each trip (seeded by trip id)
so the same person is not always paying the extra paisa.

There is a test for this that failed on the first run: `93.89 - 93.88` in
JavaScript is `0.010000000000005116`. That is the bug this design exists to
prevent, caught in the test that asserts against it.

### Rates live on the trip, not on the group

Each trip stores its own distance, mileage and fuel price rather than looking
them up at bill time. Fuel prices move. If the bill read today's price, then
opening last month's bill after a price change would show different numbers than
the bill people already paid against. Group settings are only a *prefill* for
new trips.

### The ledger is zero-sum by construction

For each trip the driver is credited the whole trip total and every occupant is
debited an equal share; since the shares sum exactly to the total, every balance
in the group sums to zero. That invariant is asserted directly in the tests
across normal months, passenger-only policies, wear markup and extras — if it
ever breaks, money is being invented or destroyed.

A trip where nobody can be charged (a solo drive under a passengers-only policy)
is marked `billable: false` and contributes nothing at all, rather than crediting
the driver for their own commute.

### Settlement is greedy, not optimal

`minimizeTransfers` matches the largest debtor to the largest creditor. Finding
the provably minimum number of payments is NP-hard; greedy gives at most n−1
payments and is optimal for the shape a commuter pool actually produces, where
one or two people drive most of the month.

### Members are removed, never erased

Trips keep referencing people who have left, and `memberName()` returns
"Former member" for ids it no longer knows. Past bills therefore stay
reproducible. Deleting the person outright would silently rewrite history.

### State

A `useReducer` in `CarpoolProvider` with the whole tree serialised to
`AsyncStorage` on every change. At the scale of one pool — hundreds of trips a
year — reading and writing the entire blob is far cheaper than the complexity of
anything incremental. The guards that matter:

- The first save is suppressed until the load finishes, so a cold start cannot
  overwrite real data with defaults.
- `migrate()` merges saved state over defaults, so a field added in a later
  version does not come back `undefined` on an existing install.
- Unreadable saved data logs and falls back to defaults rather than crashing.

## Auth and roles

Email and password via Supabase Auth. A trigger on `auth.users` creates the
matching `profiles` row, because a signed-in account with no profile would join
as nothing and silently vanish from every roster query.

Three levels, enforced in the database rather than the UI:

- **member** — log and edit trips, see the bill.
- **group admin** — plus rates, splitting rules and the roster.
- **platform admin** — read every pool in the deployment.

Platform admin is a column on `profiles` that the app cannot write: the
`profiles_update` policy pins `is_platform_admin` to its current value, so a
user cannot PATCH their own row into super-user. Granting it is a manual SQL
statement.

## Offline writes

Trips get logged in basement car parks. Writes are applied locally, appended to
a queue persisted in AsyncStorage, and drained the next time a request succeeds.

The queue is keyed by *what the operation targets* — `trip:2026-08-03:morning`,
not a row id. Four edits to Monday morning collapse into one write, and a delete
replaces a pending save for the same leg instead of racing it. This mirrors the
server, which upserts on `(group_id, trip_date, leg)`, so the two agree on what
"the same trip" means.

`acknowledge()` compares target *and* timestamp, so an edit made while a request
is in flight is not dropped when that request returns.

A network failure stops the drain and leaves the rest queued. A *rejected* write
— bad permissions, deleted group — is dropped with a message rather than retried
forever, because one poisoned operation at the head of the queue would block
every write behind it.

The queue is capped. Past a couple of hundred operations it is a symptom, not a
backlog.

## Two database bugs worth remembering

Both were found by running the tests against real Postgres, and neither is
visible by reading the SQL:

**Row level security is not access control on its own.** RLS decides which rows
a role may see; SQL `GRANT` decides whether it may touch the table at all.
Policies without grants produce "permission denied for table groups" on every
request. The same gap later appeared for `service_role` — bypassing RLS does not
imply having grants.

**`INSERT ... RETURNING` evaluates the SELECT policy too.** `create_group`
returns the new id, so `groups_select` ran — and asked whether the caller was a
member of a group whose membership row had not been written yet. It failed
citing the insert policy, which was entirely correct. The fix is `SECURITY
DEFINER`, safe here because nothing in the function is caller-controlled except
the name.

## Why the tests are split the way they are

- `src/**/*.test.ts` — pure logic. Money splitting and the offline queue, in
  plain Node, no device or network.
- `supabase/tests/rls.sql` — the security model, against real Postgres. Asserts
  what an outsider *cannot* see, which is the half that never shows up in
  ordinary use until it is too late.
- `scripts/integration.ts` — the client contract, against real Postgres. The
  PostgREST embed strings and RPC parameter names compile perfectly and fail
  only at runtime, so they are shared from `src/data/queries.ts` and exercised
  for real rather than reasoned about.

## Multi-device sync

`supabase/schema.sql` is the shared backend: Postgres tables for profiles,
groups, members, trips, riders and frozen monthly settlements, with row level
security throughout on a single rule — *you can see a group's data only if you
are a member of that group*.

Two constraints in there are load-bearing:

- `unique (group_id, trip_date, leg)` — two people logging the same drive is the
  most likely way this data gets corrupted.
- `settlements` stores the computed bill as JSON. Closing a month freezes it, so
  editing an old trip cannot silently change a month people already paid up on.

The billing engine needs no changes to support this: it is already a pure
function from trips to a bill, so the server and the phone compute identical
numbers from identical input.

Wiring it up means adding a repository seam behind `CarpoolProvider` —
`load()`/`save()` against either AsyncStorage or Supabase — rather than
rewriting the screens. See `docs/ROADMAP.md`.

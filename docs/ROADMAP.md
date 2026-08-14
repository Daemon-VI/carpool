# Roadmap

## Milestone 1 — single-phone logging ✅

Log drives, price them, produce a monthly bill, share it as text. Done.

## Milestone 2 — everyone on their own phone

The main gap against the brief. Order matters here: auth first, because every
other table's security depends on `auth.uid()`.

1. **Apply the schema.** Create a Supabase project, run `supabase/schema.sql`,
   and verify the RLS policies with two real accounts — one in the group, one
   outside it. The outsider must see zero rows in every table.
2. **Auth.** Phone OTP suits an Indian commuter pool better than email; both are
   built into Supabase. Add a sign-in screen ahead of the stack.
3. **Groups.** Create a group, share the six-character invite code, join by
   code. This replaces the local `members` list — a member becomes a real user
   rather than a name typed on one phone.
4. **Repository seam.** Put a `CarpoolRepository` interface behind
   `CarpoolProvider` with `local` and `supabase` implementations. The screens
   should not change at all; if they do, the seam is in the wrong place.
5. **Sync.** Trips are small and append-mostly, so full-table fetch per group
   plus Supabase realtime on `trips` is sufficient. Keep the local cache as the
   offline layer — logging a drive in a basement car park has to work.

The billing engine needs no changes for any of this. It is already a pure
function from trips to a bill.

## Milestone 3 — the things that will actually get asked for

- **Close a month.** Write the computed bill into `settlements` and mark it
  paid, so editing an old trip cannot change a month people already settled.
  The table is already there for it.
- **Recurring weekday template.** "Same four people, same 20 km, Monday to
  Friday" logged in one tap instead of ten. This is the biggest remaining
  friction in daily use.
- **Partial rides.** Someone gets dropped halfway. Needs per-rider distance
  rather than an equal split — the engine's share calculation is the only place
  that changes.
- **Multiple cars.** A `vehicles` table and a picker on the trip form; mileage
  moves from the group to the vehicle.
- **UPI deep links.** Turn each settlement row into a tappable payment. The
  single highest-value small feature for an Indian pool.

## Milestone 4 — distribution

Expo Go is fine for a handful of colleagues. If the pool grows or you want it on
a home screen properly, EAS Build produces real `.ipa` / `.apk` artifacts;
TestFlight and Play internal testing distribute them without a public listing.

Expo Go also needs a computer running `npm start` on the same Wi-Fi, so it is
development-only in practice. A `preview` EAS build is what the pool should
actually install for a month of daily logging — `eas.json` is already set up
for it.

Moving off Expo Go is also what unlocks a newer SDK: the project sits on SDK 54
solely because that is the newest Expo Go supports (see `docs/PROJECT_STATE.md`).
Do both in the same change, never the SDK bump alone.

## Deliberately not planned

- **Live GPS distance tracking.** The route is the same every day. A number
  typed once in settings beats a background location permission, a battery
  drain, and a privacy conversation.
- **In-app payments.** Handling other people's money brings compliance weight
  that a four-person pool does not need. UPI deep links get the same result.

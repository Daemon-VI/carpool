# Project state

**As of 14 August 2026 — v0.1, first milestone.**

## What exists and is verified

| Area | State | How it was checked |
|---|---|---|
| Billing engine (`src/billing`) | Complete | 26 tests, all passing (`npm test`) |
| App screens | Complete — 5 screens | Bundles for Android (847), iOS (850) and web (487 modules) |
| On-device persistence | Complete | Typechecks; not yet exercised on a physical device |
| Web preview | Works | Static export served and returns 200 |
| Supabase schema | Written, **not applied** | Never run against a live Postgres |
| Multi-device sync | **Not built** | — |

Both `tsc` passes (app + tests) are clean.

## What has NOT been run

The honest gap: **the app has never been rendered.** It compiles and bundles for
all three platforms, which rules out import, type and syntax errors, but says
nothing about layout, touch targets, or whether AsyncStorage round-trips
correctly. `npm run web` is the quickest way to close most of that gap.

## Known platform notes

- **Expo SDK 57**, and Expo Go supports only the current SDK. An outdated Expo
  Go fails with *"Project is incompatible with this version of Expo Go"*.
  Updating Expo Go is the fix; pinning the project to an older SDK would break
  again on the next Expo Go update.
- **Expo Go is for development only** — it needs the Metro server running on a
  computer and the phone on the same Wi-Fi. Daily use by the pool needs an EAS
  build; `eas.json` is configured with a `preview` profile that emits an APK.
- **`Alert.alert` does nothing under react-native-web**, so every destructive
  confirm goes through `src/lib/confirm.ts`, which falls back to the browser's
  own dialog. Same reason `src/lib/share.ts` falls back to the clipboard.

The Supabase schema has likewise never been applied to a real database, so the
RLS policies are unverified — in particular the recursive-policy trap that
`is_group_member()` is written as `SECURITY DEFINER` to avoid.

## Current functional limitation

Data lives on **one phone**. The intended v0.1 workflow is that one person in
the pool logs the trips and shares the monthly bill into the group chat via the
Share button. Everyone can install the app, but they are not yet looking at the
same data.

This is a real product limitation, not a stub — the app is genuinely useful this
way — but it is not the multi-user app the brief describes. Closing that gap is
milestone 2.

## Key decisions already made

- **Expo / React Native**, one codebase for iPhone and Android, distributed via
  Expo Go rather than the app stores for now.
- **Driver pays a share by default.** Everyone in the car splits equally. With
  rotating drivers this self-balances over a month. Configurable in *Rates &
  rules* for pools where one person always drives.
- **Currency defaults to INR**, mileage in km/L, fuel priced per litre.
- **Trips freeze their own rates** so past bills never change.
- **Removed members stay on their old trips** so past bills stay reproducible.

See `docs/ARCHITECTURE.md` for the reasoning behind each.

## Running it

```bash
cd carpool
npm install
npm start        # scan the QR with Expo Go on either phone
npm test
npm run typecheck
```

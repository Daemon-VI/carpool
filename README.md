# Carpool

Log who drove and who rode, twice a day. At the end of the month the app works
out what each person owes and reduces it to the shortest possible list of
payments.

One React Native codebase, running on both iPhone and Android.

## Running it

```bash
npm install
npm start
```

Then scan the QR code with **Expo Go** ([iOS](https://apps.apple.com/app/expo-go/id982107779),
[Android](https://play.google.com/store/apps/details?id=host.exp.exponent)). Both
phones can run it from the same command — no build step, no store submission.

```bash
npm test        # billing engine — 26 tests
npm run typecheck
```

## How the money works

Each trip is priced from what was actually burned:

```
litres     = distance ÷ mileage
fuel cost  = litres × price per litre × wear multiplier
trip total = fuel cost + tolls/parking
```

The driver pays the pump, so the group owes them the trip total. Every occupant
is charged an equal share of it. Over a month those two effects net off into a
single balance per person.

**Who counts as an occupant** is the one rule worth agreeing on up front, and
it is a setting (*Rates & rules → Driver pays a share too*):

- **On (default)** — everyone in the car splits equally, driver included. With
  drivers rotating this self-balances: drive more than your share of the month
  and you end up owed money.
- **Off** — passengers cover the whole cost and driving is the driver's
  contribution instead of money. Fits pools where one person always drives.

**Wear & tear multiplier** marks fuel up to cover tyres, servicing and
depreciation — 1.0 is fuel only, ~1.2 is a common "fuel plus wear" figure. Tolls
and parking are always passed through at cost, never marked up.

### Worked example

40 km at 15 km/L with petrol at ₹105/L is 2.67 L, so ₹280.00. Asha drives,
three others ride:

| | |
|---|---|
| Everyone's share | ₹70.00 |
| Asha (paid ₹280, used ₹70) | **+₹210.00** |
| Each passenger | **−₹70.00** |

Do that for a month and the Bill screen turns the balances into
"Bhavya → Asha ₹410", ready to paste into the group chat.

## Where things are

| Path | What it is |
|---|---|
| `src/billing/` | Pure cost-splitting engine. No React, fully tested. |
| `src/screens/` | Today, Log a drive, Monthly bill, People, Rates & rules. |
| `src/store/` | App state and on-device persistence. |
| `supabase/schema.sql` | Shared backend for multi-phone sync (not yet wired). |
| `docs/` | Architecture, current state, roadmap. |

## Current limitation

v0.1 keeps data **on one phone**. Everyone can install it, but one person logs
the trips and shares the monthly bill to the group. Multi-phone sync is designed
and schema'd — see `docs/ROADMAP.md`.

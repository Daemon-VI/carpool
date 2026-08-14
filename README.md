# Carpool

Log who drove and who rode, twice a day. At the end of the month the app works
out what each person owes and reduces it to the shortest possible list of
payments.

Everyone signs in with their own account and sees the same shared trips. One
React Native codebase, running on iPhone and Android.

## Setting it up

### 1. Create the backend

1. Make a free project at [supabase.com](https://supabase.com).
2. Apply the schema — either link the CLI and push:
   ```bash
   npx supabase link --project-ref <your-ref>
   npx supabase db push
   ```
   or paste `supabase/migrations/20260814000000_carpool_init.sql` into the
   dashboard's SQL editor and run it.
3. Copy `.env.example` to `.env` and fill in the Project URL and anon key from
   **Project Settings → API**.

The anon key is meant to ship inside the app — it grants nothing on its own,
because every table is behind row level security. **Never put the service_role
key in `.env`**; `EXPO_PUBLIC_*` values are compiled into the bundle.

### 2. Run it

```bash
npm install
npm start          # scan the QR with Expo Go
npm run web        # or just open it in a browser
```

> Expo Go supports **SDK 54 only**, which is why the project is pinned there.
> Check before any SDK bump — the npm `latest` tag is not the signal:
> ```bash
> curl -s https://api.expo.dev/v2/versions/latest | grep -o '"expoGoSdkVersion":"[^"]*"'
> ```
> Going newer means moving to a development build in the same change.

### 3. First accounts

The first person to sign up creates the pool and becomes its admin. Everyone
else taps **Join with an invite code** and enters the six-character code from
the People screen.

### 4. Make yourself platform admin (optional)

A platform admin sees every pool and its money. This is deliberately not
grantable from the app — an in-app path to super-user is a privilege escalation
waiting to happen. Run it in the SQL editor:

```sql
update public.profiles set is_platform_admin = true
where id = (select id from auth.users where email = 'you@example.com');
```

### 5. Keep the project awake

Supabase pauses Free-plan projects after **7 days of low activity**, and a
paused project means a dead app until someone clicks restore in the dashboard.
`.github/workflows/keep-supabase-awake.yml` pings the database daily — add
`SUPABASE_URL` and `SUPABASE_ANON_KEY` as repository secrets to arm it. The Pro
plan removes the risk outright.

### 6a. Ship it as a web app on Render (recommended)

The same codebase runs in a browser, and for a pool this size it is the easiest
thing to operate: no install, no store review, no Apple Developer account, and
nothing running on your laptop. With Render building it, the whole system lives
in the cloud — Render serves the front end, Supabase holds the data, and your
machine is only for development.

**1. Put the repo on GitHub.** Render deploys from Git; there is no
upload-a-folder option.

```bash
gh repo create carpool --private --source=. --push   # if you have the gh CLI
```

or create an empty repo at github.com/new and then:

```bash
git remote add origin https://github.com/<you>/carpool.git
git push -u origin master
```

**2. Render → New → Blueprint → pick the repo.** It reads `render.yaml` and
needs nothing else: build command, publish directory, Node version, Supabase
credentials, caching and the single-page rewrite are all in there.

First build takes a few minutes; later ones are faster. Every push to `master`
redeploys automatically.

**Why a static site and not a web service:** Render's free *web services* spin
down after inactivity and take ~50 seconds to wake. For an app someone opens for
ten seconds in a car park that is the difference between useful and abandoned.
Static sites are CDN-served, never sleep, and are free. There is no server of
ours at all — the browser talks straight to Supabase, protected by row level
security.

**3. Set the Site URL in Supabase.** Authentication → URL Configuration → your
`https://carpool-xxxx.onrender.com` address. Password reset links point there;
without it they go nowhere.

Verified locally by building exactly the way Render does — `npm ci` from the
lockfile with no `.env` present and credentials supplied only as environment
variables — which is the setup that would otherwise silently ship an app with
no backend.

#### Other hosts

`public/vercel.json` and `public/_redirects` are copied into the build too, so
the same output deploys unchanged to Vercel, Netlify or Cloudflare Pages:

```bash
npm run build:web
npx vercel deploy dist --prod          # or
npx netlify deploy --dir=dist --prod   # or drag dist/ onto app.netlify.com/drop
```

To check it before deploying anywhere:

```bash
npm run build:web && npm run preview:web   # http://localhost:4173
```

**It installs like an app.** The build ships a web manifest and the iOS meta
tags, so *Add to Home Screen* on either phone gives a full-screen icon with no
browser chrome. Android will offer to install it outright.

After deploying, set the URL as **Site URL** in Supabase → Authentication → URL
Configuration. Password reset links point there, and the app handles the
handover: arriving on a recovery link drops you on a *Choose a new password*
screen before anything else, then clears the tokens out of the address bar.

The credentials are read from `.env` at build time, so build locally — nothing
needs configuring on the host.

### 6b. Build a native app

**Expo Go is not a way to run this app.** It downloads the JavaScript from the
Metro server on your computer every launch, so closing that terminal kills the
app for everyone. It is a development tool.

A build compiles the bundle into the app itself. After that the only thing that
has to stay up is Supabase, which is managed — your computer is irrelevant.

```bash
npm install -g eas-cli
eas login                                        # free Expo account
eas build --profile preview --platform android   # shareable .apk
```

Send the resulting `.apk` link to the pool; anyone can install it directly.
iOS needs a paid Apple Developer account (~$99/yr) to install outside the App
Store — the one place the platforms genuinely differ in effort.

**Why the keys are in `eas.json`:** EAS builds in the cloud from your committed
repository, and `.env` is gitignored, so the build would otherwise produce an app
with no credentials that fails at the login screen. Committing them is safe and
changes nothing: `EXPO_PUBLIC_*` values are compiled into every binary anyway, so
anyone holding the APK already has them. That is exactly why the anon key grants
nothing on its own and every table sits behind row level security. The
service_role key must still never appear anywhere in this repo.

When you change a rate, a label, or anything else in the app, rebuild and
reinstall. Nothing in the app needs a rebuild to change trips, people, or
splitting rules — those live in the database.

## How the money works

Each trip is priced from what was actually burned:

```
litres     = distance ÷ mileage
fuel cost  = litres × price per litre × wear multiplier
trip total = fuel cost + tolls/parking
```

The driver pays the pump, so the group owes them the trip total. Every occupant
is charged an equal share. Over a month those net into one balance per person,
then collapse into the fewest payments that clear everyone.

**Who counts as an occupant** is the one rule worth agreeing on up front, and it
is a setting (*Rates & rules → Driver pays a share too*):

- **On (default)** — everyone in the car splits equally, driver included. With
  drivers rotating this self-balances: drive more than your share and you end up
  owed money.
- **Off** — passengers cover the whole cost and driving is the driver's
  contribution instead of money.

**Wear & tear multiplier** marks fuel up to cover tyres, servicing and
depreciation — 1.0 is fuel only, ~1.2 is a common "fuel plus wear" figure. Tolls
and parking are always passed through at cost.

### Worked example

40 km at 15 km/L with petrol at ₹105/L is 2.67 L, so ₹280.00. Asha drives, three
others ride:

| | |
|---|---|
| Everyone's share | ₹70.00 |
| Asha (paid ₹280, used ₹70) | **+₹210.00** |
| Each passenger | **−₹70.00** |

A month of that becomes "Bhavya → Asha ₹410", ready to paste into the group chat.

## Roles

| | Member | Group admin | Platform admin |
|---|---|---|---|
| Add, edit and delete trips | ✅ own pool | ✅ own pool | ✅ **any pool** |
| See the pool's bill | ✅ | ✅ | ✅ any pool |
| Change rates and splitting rules | — | ✅ | ✅ |
| Add/remove people, promote admins | — | ✅ | ✅ |
| See **every** pool and its money | — | — | ✅ |

Anyone in the pool can log a drive — whoever has a free hand records it, not
necessarily the person who drove.

### Fixing another pool as platform admin

**Admin → pick a pool → Manage this pool.** That points the whole app at it, so
you add, correct and delete trips with the same screens you use for your own —
there is no separate admin editor to learn or to drift out of sync.

A standing warning stays on screen the entire time you are inside a pool you do
not belong to, because every screen otherwise looks exactly like your own and
deleting the wrong month is an easy silent mistake. Tapping a trip in the admin
month view jumps straight to it.

The rights come from the database, not the UI: `is_group_member()` returns true
for a platform admin, so the same policies that let a member edit their pool let
an admin edit any. Both the permission and its negative — that an outsider still
cannot — are asserted in `supabase/tests/rls.sql` and `scripts/integration.ts`.

## Checks

```bash
npm test                 # billing engine + offline queue — 37 tests
npm run typecheck
npm run sample-bill      # print a realistic month to the terminal

npm run db:start         # local Supabase (needs Docker)
npm run test:db          # row level security, against real Postgres
npm run test:integration # full client contract, against real Postgres
```

`test:db` and `test:integration` are the ones that matter most: they run the
real policies and the real queries against a real database, which is where the
failures actually live.

## Where things are

| Path | What it is |
|---|---|
| `src/billing/` | Pure cost-splitting engine. No React, no I/O, fully tested. |
| `src/data/` | Supabase client and every query the app makes. |
| `src/store/` | Shared state, on-device cache, offline write queue. |
| `src/auth/` | Session handling. |
| `src/screens/` | Sign in, pool setup, Today, Log a drive, Bill, People, Rules, Admin. |
| `supabase/` | Schema migration and the security test suite. |
| `docs/` | Architecture, current state, roadmap. |

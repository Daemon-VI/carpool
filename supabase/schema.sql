-- Carpool — Postgres schema for Supabase.
--
-- STATUS: not yet wired into the app. v0.1 stores everything on-device; this is
-- the shared backend that v0.2 syncs to. See docs/ARCHITECTURE.md.
--
-- Apply with:  supabase db push   (or paste into the Supabase SQL editor)

-- ---------------------------------------------------------------------------
-- Profiles: one row per authenticated user.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Groups: one commuting pool.
-- ---------------------------------------------------------------------------
create table if not exists public.groups (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null check (length(trim(name)) between 1 and 80),
  -- Short human-typeable code so people can join from the group chat.
  invite_code               text not null unique
                              default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  currency                  char(3) not null default 'INR',
  default_distance_km       numeric(6, 2) not null default 20 check (default_distance_km > 0),
  default_mileage_km_per_l  numeric(5, 2) not null default 15 check (default_mileage_km_per_l > 0),
  default_fuel_price_per_l  numeric(8, 2) not null default 105 check (default_fuel_price_per_l >= 0),
  -- Billing policy, mirroring BillingPolicy in src/billing/types.ts.
  driver_pays_share         boolean not null default true,
  wear_multiplier           numeric(4, 2) not null default 1.0 check (wear_multiplier >= 1),
  created_by                uuid not null references public.profiles (id),
  created_at                timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       text not null default 'member' check (role in ('member', 'admin')),
  joined_at  timestamptz not null default now(),
  -- Members are deactivated rather than deleted: trips reference them, and a
  -- past bill has to stay reproducible after someone leaves the pool.
  active     boolean not null default true,
  primary key (group_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Trips. One row per leg per day.
--
-- Rates are copied onto the trip rather than read from the group at bill time:
-- fuel prices move, and last month's bill must not change when today's pump
-- price does.
-- ---------------------------------------------------------------------------
create table if not exists public.trips (
  id                 uuid primary key default gen_random_uuid(),
  group_id           uuid not null references public.groups (id) on delete cascade,
  driver_id          uuid not null references public.profiles (id),
  trip_date          date not null,
  leg                text not null check (leg in ('morning', 'evening')),
  distance_km        numeric(6, 2) not null check (distance_km > 0),
  mileage_km_per_l   numeric(5, 2) not null check (mileage_km_per_l > 0),
  fuel_price_per_l   numeric(8, 2) not null check (fuel_price_per_l >= 0),
  extras             numeric(8, 2) not null default 0 check (extras >= 0),
  notes              text,
  created_by         uuid not null references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  -- One morning and one evening entry per group per day. Two people logging the
  -- same drive is the most likely way this data gets corrupted.
  unique (group_id, trip_date, leg)
);

create index if not exists trips_group_date_idx on public.trips (group_id, trip_date);

create table if not exists public.trip_riders (
  trip_id  uuid not null references public.trips (id) on delete cascade,
  user_id  uuid not null references public.profiles (id),
  primary key (trip_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Monthly close-off. Writing a bill down freezes it, so that editing an old
-- trip cannot silently change a month people have already paid up on.
-- ---------------------------------------------------------------------------
create table if not exists public.settlements (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  period      char(7) not null check (period ~ '^\d{4}-\d{2}$'),
  -- The full MonthlyBill as computed by src/billing, stored verbatim.
  bill        jsonb not null,
  closed_by   uuid not null references public.profiles (id),
  closed_at   timestamptz not null default now(),
  unique (group_id, period)
);

-- ---------------------------------------------------------------------------
-- Row level security.
--
-- The rule throughout: you can see and touch a group's data only if you are a
-- member of that group.
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.trips         enable row level security;
alter table public.trip_riders   enable row level security;
alter table public.settlements   enable row level security;

-- SECURITY DEFINER so the check itself does not re-trigger group_members RLS,
-- which would recurse.
create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and active
  );
$$;

create policy "read own profile and fellow members" on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1 from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and theirs.user_id = profiles.id
    )
  );
create policy "write own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create policy "read groups you belong to" on public.groups
  for select using (public.is_group_member(id));
create policy "create groups" on public.groups
  for insert with check (created_by = auth.uid());
create policy "admins update their group" on public.groups
  for update using (
    exists (
      select 1 from public.group_members
      where group_id = groups.id and user_id = auth.uid() and role = 'admin' and active
    )
  );

create policy "read the roster of your groups" on public.group_members
  for select using (public.is_group_member(group_id));
create policy "join a group as yourself" on public.group_members
  for insert with check (user_id = auth.uid());

create policy "read your group's trips" on public.trips
  for select using (public.is_group_member(group_id));
-- Anyone in the pool can log a drive: the person with a free hand records it,
-- not necessarily the driver.
create policy "log trips in your group" on public.trips
  for insert with check (public.is_group_member(group_id) and created_by = auth.uid());
create policy "correct trips in your group" on public.trips
  for update using (public.is_group_member(group_id));
create policy "delete trips in your group" on public.trips
  for delete using (public.is_group_member(group_id));

create policy "read riders on your group's trips" on public.trip_riders
  for select using (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  );
create policy "set riders on your group's trips" on public.trip_riders
  for all using (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  ) with check (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  );

create policy "read your group's settlements" on public.settlements
  for select using (public.is_group_member(group_id));
create policy "close a month for your group" on public.settlements
  for insert with check (public.is_group_member(group_id) and closed_by = auth.uid());

-- Keep updated_at honest.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trips_touch_updated_at on public.trips;
create trigger trips_touch_updated_at
  before update on public.trips
  for each row execute function public.touch_updated_at();

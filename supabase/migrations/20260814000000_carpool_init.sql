-- Carpool — full schema: profiles, groups, trips, roles and row level security.
--
-- Two levels of privilege exist:
--   group admin    — role='admin' on group_members. Runs one pool.
--   platform admin — profiles.is_platform_admin. Read-only oversight of every
--                    pool in the deployment.
--
-- Platform admin is deliberately NOT settable from the app; granting it is a
-- manual SQL statement (see the bottom of this file). An app-facing way to
-- become a super-user is a privilege escalation waiting to happen.

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  name               text not null check (length(trim(name)) between 1 and 60),
  is_platform_admin  boolean not null default false,
  created_at         timestamptz not null default now()
);

-- A profile row must exist for every auth user, or the app has a signed-in
-- account with no name and every join against profiles silently drops rows.
-- Doing it in a trigger means it cannot be forgotten by a client.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      split_part(new.email, '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Groups
-- ---------------------------------------------------------------------------
create table if not exists public.groups (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null check (length(trim(name)) between 1 and 80),
  -- Hex, so no 0/O or 1/I ambiguity when it is read out over a phone.
  invite_code               text not null unique
                              default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  currency                  char(3) not null default 'INR',
  default_distance_km       numeric(6, 2) not null default 20 check (default_distance_km > 0),
  default_mileage_km_per_l  numeric(5, 2) not null default 15 check (default_mileage_km_per_l > 0),
  default_fuel_price_per_l  numeric(8, 2) not null default 105 check (default_fuel_price_per_l >= 0),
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
  -- Members are deactivated, never deleted: trips reference them and a past
  -- bill has to stay reproducible after someone leaves the pool.
  active     boolean not null default true,
  primary key (group_id, user_id)
);

create index if not exists group_members_user_idx on public.group_members (user_id);

-- ---------------------------------------------------------------------------
-- Trips
--
-- Rates are copied onto each trip rather than read from the group at bill time.
-- Fuel prices move; last month's bill must not change when today's price does.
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

  -- Two people logging the same drive is the most likely way this data gets
  -- corrupted. save_trip() upserts on this key so the second write edits the
  -- first rather than creating a duplicate.
  unique (group_id, trip_date, leg)
);

create index if not exists trips_group_date_idx on public.trips (group_id, trip_date);

create table if not exists public.trip_riders (
  trip_id  uuid not null references public.trips (id) on delete cascade,
  user_id  uuid not null references public.profiles (id),
  primary key (trip_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Frozen monthly bills. Closing a month means editing an old trip cannot
-- silently change a total people have already paid against.
-- ---------------------------------------------------------------------------
create table if not exists public.settlements (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  period      char(7) not null check (period ~ '^\d{4}-\d{2}$'),
  bill        jsonb not null,
  closed_by   uuid not null references public.profiles (id),
  closed_at   timestamptz not null default now(),
  unique (group_id, period)
);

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

-- ---------------------------------------------------------------------------
-- Privilege helpers.
--
-- All SECURITY DEFINER: each one is called from inside a policy on the very
-- table it reads, so without it the policy would recurse into itself.
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_group_member(gid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and active
  ) or public.is_platform_admin();
$$;

create or replace function public.is_group_admin(gid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and active and role = 'admin'
  ) or public.is_platform_admin();
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.trips         enable row level security;
alter table public.trip_riders   enable row level security;
alter table public.settlements   enable row level security;

-- Profiles ------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (
    id = auth.uid()
    or public.is_platform_admin()
    or exists (
      select 1
      from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and mine.active and theirs.user_id = profiles.id
    )
  );

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update using (id = auth.uid())
  -- Without this, a user could grant themselves platform admin with a single
  -- PATCH on their own row.
  with check (id = auth.uid() and is_platform_admin = (select p.is_platform_admin from public.profiles p where p.id = auth.uid()));

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert with check (id = auth.uid() and is_platform_admin = false);

-- Groups --------------------------------------------------------------------
drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups
  for select using (public.is_group_member(id));

drop policy if exists groups_insert on public.groups;
create policy groups_insert on public.groups
  for insert with check (created_by = auth.uid());

drop policy if exists groups_update on public.groups;
create policy groups_update on public.groups
  for update using (public.is_group_admin(id));

drop policy if exists groups_delete on public.groups;
create policy groups_delete on public.groups
  for delete using (public.is_group_admin(id));

-- Group members -------------------------------------------------------------
drop policy if exists group_members_select on public.group_members;
create policy group_members_select on public.group_members
  for select using (public.is_group_member(group_id) or user_id = auth.uid());

drop policy if exists group_members_insert on public.group_members;
create policy group_members_insert on public.group_members
  for insert with check (
    -- Either you are adding yourself as a plain member (joining by code), or
    -- you already run the group.
    (user_id = auth.uid() and role = 'member')
    or public.is_group_admin(group_id)
  );

drop policy if exists group_members_update on public.group_members;
create policy group_members_update on public.group_members
  for update using (public.is_group_admin(group_id));

drop policy if exists group_members_delete on public.group_members;
create policy group_members_delete on public.group_members
  for delete using (public.is_group_admin(group_id) or user_id = auth.uid());

-- Trips ---------------------------------------------------------------------
drop policy if exists trips_select on public.trips;
create policy trips_select on public.trips
  for select using (public.is_group_member(group_id));

-- Anyone in the pool can log a drive: whoever has a free hand records it, not
-- necessarily the person who drove.
drop policy if exists trips_insert on public.trips;
create policy trips_insert on public.trips
  for insert with check (public.is_group_member(group_id) and created_by = auth.uid());

drop policy if exists trips_update on public.trips;
create policy trips_update on public.trips
  for update using (public.is_group_member(group_id));

drop policy if exists trips_delete on public.trips;
create policy trips_delete on public.trips
  for delete using (public.is_group_member(group_id));

-- Trip riders ---------------------------------------------------------------
drop policy if exists trip_riders_select on public.trip_riders;
create policy trip_riders_select on public.trip_riders
  for select using (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  );

drop policy if exists trip_riders_write on public.trip_riders;
create policy trip_riders_write on public.trip_riders
  for all using (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  ) with check (
    exists (select 1 from public.trips t where t.id = trip_id and public.is_group_member(t.group_id))
  );

-- Settlements ---------------------------------------------------------------
drop policy if exists settlements_select on public.settlements;
create policy settlements_select on public.settlements
  for select using (public.is_group_member(group_id));

drop policy if exists settlements_insert on public.settlements;
create policy settlements_insert on public.settlements
  for insert with check (public.is_group_admin(group_id) and closed_by = auth.uid());

drop policy if exists settlements_delete on public.settlements;
create policy settlements_delete on public.settlements
  for delete using (public.is_group_admin(group_id));

-- ---------------------------------------------------------------------------
-- RPCs
--
-- These exist because the operations behind them are not single-row writes.
-- Doing them client-side means a half-finished group or a trip whose riders
-- did not save, on any dropped connection.
-- ---------------------------------------------------------------------------

-- Create a group and make the caller its first admin, atomically.
--
-- SECURITY DEFINER for a non-obvious reason. `INSERT ... RETURNING` also
-- requires SELECT permission on the new row, so groups_select is evaluated —
-- and that policy asks whether the caller is a member of the group. They are
-- not yet: the group_members row is inserted on the next statement. Under
-- SECURITY INVOKER the call therefore fails with "new row violates row-level
-- security policy", pointing at the insert policy, which is correct.
--
-- Running as owner sidesteps the chicken-and-egg. It is safe because nothing
-- here is caller-controlled except the name: the new group is always created
-- with created_by = auth.uid(), and the only membership row written makes that
-- same caller the admin.
create or replace function public.create_group(p_name text, p_currency char(3) default 'INR')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to create a group';
  end if;

  insert into public.groups (name, currency, created_by)
  values (p_name, p_currency, auth.uid())
  returning id into new_id;

  insert into public.group_members (group_id, user_id, role)
  values (new_id, auth.uid(), 'admin');

  return new_id;
end;
$$;

-- Join by invite code. SECURITY DEFINER because a non-member cannot select
-- from groups to find the code in the first place — that is the whole point of
-- the select policy.
create or replace function public.join_group_by_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to join a group';
  end if;

  select id into target from public.groups where invite_code = upper(trim(p_code));
  if target is null then
    raise exception 'no group with that invite code';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (target, auth.uid(), 'member')
  on conflict (group_id, user_id) do update set active = true;

  return target;
end;
$$;

-- Save a trip and its riders in one statement.
--
-- Upserts on (group_id, trip_date, leg), so two people logging the same drive
-- converge on one row instead of racing to create duplicates. Riders are
-- replaced wholesale, which is what editing a trip means.
create or replace function public.save_trip(
  p_group_id   uuid,
  p_date       date,
  p_leg        text,
  p_driver_id  uuid,
  p_distance   numeric,
  p_mileage    numeric,
  p_price      numeric,
  p_extras     numeric,
  p_notes      text,
  p_rider_ids  uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  trip uuid;
begin
  insert into public.trips (
    group_id, driver_id, trip_date, leg, distance_km,
    mileage_km_per_l, fuel_price_per_l, extras, notes, created_by
  )
  values (
    p_group_id, p_driver_id, p_date, p_leg, p_distance,
    p_mileage, p_price, coalesce(p_extras, 0), p_notes, auth.uid()
  )
  on conflict (group_id, trip_date, leg) do update set
    driver_id        = excluded.driver_id,
    distance_km      = excluded.distance_km,
    mileage_km_per_l = excluded.mileage_km_per_l,
    fuel_price_per_l = excluded.fuel_price_per_l,
    extras           = excluded.extras,
    notes            = excluded.notes
  returning id into trip;

  delete from public.trip_riders where trip_id = trip;

  if p_rider_ids is not null and array_length(p_rider_ids, 1) > 0 then
    insert into public.trip_riders (trip_id, user_id)
    select trip, unnest(p_rider_ids)
    on conflict do nothing;
  end if;

  return trip;
end;
$$;

-- Every group the platform admin oversees, with enough to render a dashboard
-- without pulling each group's full trip history.
create or replace function public.admin_group_overview()
returns table (
  group_id     uuid,
  group_name   text,
  currency     char(3),
  member_count bigint,
  trip_count   bigint,
  last_trip    date
)
language sql
security invoker
stable
set search_path = public
as $$
  select
    g.id,
    g.name,
    g.currency,
    (select count(*) from public.group_members m where m.group_id = g.id and m.active),
    (select count(*) from public.trips t where t.group_id = g.id),
    (select max(t.trip_date) from public.trips t where t.group_id = g.id)
  from public.groups g
  order by g.name;
$$;

-- ---------------------------------------------------------------------------
-- Table grants.
--
-- Easy to miss and fatal without: row level security decides *which rows* a
-- role may touch, but SQL grants decide whether it may touch the table at all.
-- Policies alone give "permission denied for table groups" on every request.
--
-- Granting broadly here is safe and is the intended Supabase model — every
-- table above has RLS enabled, so these grants are the outer door and the
-- policies are the actual lock. `anon` gets nothing: there is no part of this
-- app that works signed out.
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;

-- service_role is the trusted server-side key. It bypasses RLS by design, but
-- bypassing RLS does not grant table access — without this, anything running
-- server-side (an admin script, an edge function, a restore) gets "permission
-- denied for table profiles" no matter which key it holds.
grant all on all tables    in schema public to service_role;
grant all on all routines  in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant select, insert, update          on public.profiles      to authenticated;
grant select, insert, update, delete  on public.groups        to authenticated;
grant select, insert, update, delete  on public.group_members to authenticated;
grant select, insert, update, delete  on public.trips         to authenticated;
grant select, insert, update, delete  on public.trip_riders   to authenticated;
grant select, insert,         delete  on public.settlements   to authenticated;

grant execute on function public.create_group(text, char)                                              to authenticated;
grant execute on function public.join_group_by_code(text)                                              to authenticated;
grant execute on function public.save_trip(uuid, date, text, uuid, numeric, numeric, numeric, numeric, text, uuid[]) to authenticated;
grant execute on function public.admin_group_overview()                                                to authenticated;
grant execute on function public.is_group_member(uuid)                                                 to authenticated;
grant execute on function public.is_group_admin(uuid)                                                  to authenticated;
grant execute on function public.is_platform_admin()                                                   to authenticated;

-- ---------------------------------------------------------------------------
-- Granting platform admin. Run by hand, never from the app:
--
--   update public.profiles set is_platform_admin = true
--   where id = (select id from auth.users where email = 'you@example.com');
-- ---------------------------------------------------------------------------

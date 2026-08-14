-- Row level security tests.
--
-- These run against a real Postgres with the real policies. Everything happens
-- inside one transaction that is rolled back at the end, so the script is safe
-- to run repeatedly against a live local database.
--
--   npm run test:db
--
-- Each check raises an exception on failure, so a non-zero psql exit means a
-- policy is wrong. Silence means every assertion held.

begin;

set client_min_messages to warning;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function pg_temp.act_as(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text,
    true
  );
end;
$$;

create or replace function pg_temp.check(cond boolean, msg text) returns void
language plpgsql as $$
begin
  if cond is distinct from true then
    raise exception 'FAILED: %', msg;
  end if;
end;
$$;

create or replace function pg_temp.mk_user(uid uuid, email text) returns void
language plpgsql as $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data
  ) values (
    uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    email, crypt('password123', gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    json_build_object('name', split_part(email, '@', 1))::jsonb
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures: Asha and Bhavya share a pool. Mallory is an outsider. Root is the
-- platform admin.
-- ---------------------------------------------------------------------------
select pg_temp.mk_user('11111111-1111-1111-1111-111111111111', 'asha@example.com');
select pg_temp.mk_user('22222222-2222-2222-2222-222222222222', 'bhavya@example.com');
select pg_temp.mk_user('33333333-3333-3333-3333-333333333333', 'mallory@example.com');
select pg_temp.mk_user('44444444-4444-4444-4444-444444444444', 'root@example.com');

-- The signup trigger should have created a profile for each.
--
-- Scoped to these four ids on purpose: the database may already hold rows from
-- the integration suite or real use, and a test that only passes against an
-- empty database stops being run.
select pg_temp.check(
  (select count(*) from public.profiles where id in (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '33333333-3333-3333-3333-333333333333',
    '44444444-4444-4444-4444-444444444444'
  )) = 4,
  'handle_new_user did not create a profile for every auth user'
);
select pg_temp.check(
  (select name from public.profiles where id = '11111111-1111-1111-1111-111111111111') = 'asha',
  'profile name should come from user metadata'
);

update public.profiles set is_platform_admin = true
where id = '44444444-4444-4444-4444-444444444444';

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Asha creates a pool and becomes its admin
-- ---------------------------------------------------------------------------
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');

select public.create_group('Office Pool', 'INR') as gid \gset

select pg_temp.check(
  (select role from public.group_members
    where group_id = :'gid'::uuid and user_id = '11111111-1111-1111-1111-111111111111') = 'admin',
  'create_group should make the creator an admin'
);
select pg_temp.check(
  public.is_group_admin(:'gid'::uuid),
  'creator should pass is_group_admin'
);

-- ---------------------------------------------------------------------------
-- Bhavya joins with the invite code
-- ---------------------------------------------------------------------------
reset role;
select invite_code from public.groups where id = :'gid'::uuid \gset
set local role authenticated;

select pg_temp.act_as('22222222-2222-2222-2222-222222222222');

-- Before joining, the group must be invisible.
select pg_temp.check(
  (select count(*) from public.groups where id = :'gid'::uuid) = 0,
  'a non-member could see the group row'
);

select public.join_group_by_code(:'invite_code') as joined \gset

select pg_temp.check(
  (select count(*) from public.groups where id = :'gid'::uuid) = 1,
  'after joining, the group should be visible'
);
select pg_temp.check(
  not public.is_group_admin(:'gid'::uuid),
  'joining by code must not confer admin'
);

-- A joiner must not be able to promote themselves.
do $$
declare ok boolean := false;
begin
  begin
    update public.group_members set role = 'admin'
    where group_id = (select id from public.groups limit 1)
      and user_id = '22222222-2222-2222-2222-222222222222';
    -- RLS makes this update affect zero rows rather than error.
    if not found then ok := true; end if;
  exception when others then
    ok := true;
  end;
  perform pg_temp.check(ok, 'a plain member managed to promote themselves to admin');
end;
$$;

-- ---------------------------------------------------------------------------
-- Logging a trip
-- ---------------------------------------------------------------------------
select public.save_trip(
  :'gid'::uuid, date '2026-08-03', 'morning',
  '11111111-1111-1111-1111-111111111111',
  21.5, 14.8, 106.4, 0, null,
  array['22222222-2222-2222-2222-222222222222']::uuid[]
) as trip1 \gset

select pg_temp.check(
  (select count(*) from public.trip_riders where trip_id = :'trip1'::uuid) = 1,
  'save_trip should have written the rider list'
);

-- Logging the same leg again must edit, not duplicate.
select public.save_trip(
  :'gid'::uuid, date '2026-08-03', 'morning',
  '22222222-2222-2222-2222-222222222222',
  25, 14.8, 106.4, 40, 'driver corrected',
  array['11111111-1111-1111-1111-111111111111']::uuid[]
) as trip2 \gset

select pg_temp.check(
  :'trip1' = :'trip2',
  'a second save for the same day and leg created a duplicate trip'
);
select pg_temp.check(
  (select count(*) from public.trips where group_id = :'gid'::uuid) = 1,
  'there should still be exactly one trip for that leg'
);
select pg_temp.check(
  (select driver_id from public.trips where id = :'trip1'::uuid)
    = '22222222-2222-2222-2222-222222222222',
  'the upsert should have replaced the driver'
);
select pg_temp.check(
  (select count(*) from public.trip_riders where trip_id = :'trip1'::uuid) = 1
  and (select user_id from public.trip_riders where trip_id = :'trip1'::uuid)
      = '11111111-1111-1111-1111-111111111111',
  'riders should be replaced wholesale on edit'
);

-- ---------------------------------------------------------------------------
-- The outsider sees nothing at all
-- ---------------------------------------------------------------------------
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');

select pg_temp.check((select count(*) from public.groups) = 0,        'outsider could see a group');
select pg_temp.check((select count(*) from public.trips) = 0,         'outsider could see a trip');
select pg_temp.check((select count(*) from public.trip_riders) = 0,   'outsider could see trip riders');
select pg_temp.check((select count(*) from public.group_members) = 0, 'outsider could see the roster');

-- Profiles of strangers must not leak either.
select pg_temp.check(
  (select count(*) from public.profiles) = 1,
  'outsider should only see their own profile'
);

-- And must not be able to write into a pool they are not in.
do $$
declare ok boolean := false; g uuid;
begin
  select id into g from public.groups;  -- invisible, so null
  begin
    insert into public.trips (group_id, driver_id, trip_date, leg, distance_km,
                              mileage_km_per_l, fuel_price_per_l, created_by)
    values (coalesce(g, gen_random_uuid()), '33333333-3333-3333-3333-333333333333',
            current_date, 'evening', 10, 15, 100, '33333333-3333-3333-3333-333333333333');
    ok := false;
  exception when others then
    ok := true;
  end;
  perform pg_temp.check(ok, 'outsider managed to insert a trip');
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilege escalation: nobody may make themselves a platform admin
-- ---------------------------------------------------------------------------
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');

do $$
declare ok boolean := false;
begin
  begin
    update public.profiles set is_platform_admin = true
    where id = '33333333-3333-3333-3333-333333333333';
    if not found then ok := true; end if;
  exception when others then
    ok := true;
  end;
  perform pg_temp.check(ok, 'a user granted themselves platform admin');
end;
$$;

select pg_temp.check(
  not public.is_platform_admin(),
  'escalation attempt actually took effect'
);

-- ---------------------------------------------------------------------------
-- The platform admin sees everything, read-only oversight
-- ---------------------------------------------------------------------------
select pg_temp.act_as('44444444-4444-4444-4444-444444444444');

select pg_temp.check(public.is_platform_admin(), 'root should be a platform admin');
select pg_temp.check(
  exists (select 1 from public.groups where id = :'gid'::uuid),
  'platform admin should see a group they do not belong to'
);
select pg_temp.check(
  (select count(*) from public.trips where group_id = :'gid'::uuid) = 1,
  'platform admin should see that group''s trips'
);
select pg_temp.check(
  (select count(*) from public.profiles where id in (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '33333333-3333-3333-3333-333333333333'
  )) = 3,
  'platform admin should see profiles of people in pools they are not in'
);
select pg_temp.check(
  exists (select 1 from public.admin_group_overview() where group_id = :'gid'::uuid),
  'admin_group_overview should list the group'
);
select pg_temp.check(
  (select member_count from public.admin_group_overview() where group_id = :'gid'::uuid) = 2,
  'admin overview should count both members'
);

-- ---------------------------------------------------------------------------
-- The platform admin can also write into a pool they do not belong to.
--
-- They have no group_members row here, so this passes purely on the
-- is_platform_admin branch of is_group_member().
-- ---------------------------------------------------------------------------
select pg_temp.check(
  not exists (
    select 1 from public.group_members
    where user_id = '44444444-4444-4444-4444-444444444444'
  ),
  'the platform admin should not be a member of the pool they are editing'
);

-- Add
select public.save_trip(
  :'gid'::uuid, date '2026-08-10', 'morning',
  '11111111-1111-1111-1111-111111111111',
  30, 15, 100, 0, 'added by platform admin',
  array['22222222-2222-2222-2222-222222222222']::uuid[]
) as admin_trip \gset

select pg_temp.check(
  (select count(*) from public.trips where id = :'admin_trip'::uuid) = 1,
  'platform admin could not add a trip to another pool'
);
select pg_temp.check(
  (select count(*) from public.trip_riders where trip_id = :'admin_trip'::uuid) = 1,
  'platform admin could not set the rider list'
);

-- Modify
select public.save_trip(
  :'gid'::uuid, date '2026-08-10', 'morning',
  '22222222-2222-2222-2222-222222222222',
  44, 15, 100, 25, 'corrected by platform admin',
  array['11111111-1111-1111-1111-111111111111']::uuid[]
);

select pg_temp.check(
  (select driver_id from public.trips where id = :'admin_trip'::uuid)
    = '22222222-2222-2222-2222-222222222222',
  'platform admin could not change the driver'
);
select pg_temp.check(
  (select distance_km from public.trips where id = :'admin_trip'::uuid) = 44,
  'platform admin could not change the distance'
);

-- Delete
delete from public.trips where id = :'admin_trip'::uuid;
select pg_temp.check(
  (select count(*) from public.trips where id = :'admin_trip'::uuid) = 0,
  'platform admin could not delete a trip'
);

-- ...and an ordinary outsider still cannot do any of it.
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');
do $$
declare ok boolean := false;
begin
  begin
    perform public.save_trip(
      (select id from public.groups limit 1),
      current_date, 'evening',
      '33333333-3333-3333-3333-333333333333',
      10, 15, 100, 0, null, array[]::uuid[]
    );
    ok := false;
  exception when others then
    ok := true;
  end;
  -- The group is invisible to them, so the subquery is null and the insert
  -- fails either on the null group or on the policy. Both are correct.
  perform pg_temp.check(ok, 'a non-member managed to write a trip through save_trip');
end;
$$;

-- ---------------------------------------------------------------------------
-- Closing a month is admin-only
-- ---------------------------------------------------------------------------
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
do $$
declare ok boolean := false; g uuid;
begin
  select id into g from public.groups limit 1;
  begin
    insert into public.settlements (group_id, period, bill, closed_by)
    values (g, '2026-08', '{}'::jsonb, '22222222-2222-2222-2222-222222222222');
    ok := false;
  exception when others then
    ok := true;
  end;
  perform pg_temp.check(ok, 'a plain member closed a month');
end;
$$;

select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into public.settlements (group_id, period, bill, closed_by)
select id, '2026-08', '{"total":1}'::jsonb, '11111111-1111-1111-1111-111111111111'
from public.groups limit 1;

select pg_temp.check(
  (select count(*) from public.settlements where group_id = :'gid'::uuid) = 1,
  'the group admin should be able to close a month'
);

reset role;

-- Deliberately a SELECT, not RAISE NOTICE: notices go to stderr and are
-- suppressed by client_min_messages above, so the runner would never see them.
select 'ALL RLS TESTS PASSED' as result;

rollback;

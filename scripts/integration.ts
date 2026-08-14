/**
 * End-to-end test against the local Supabase stack.
 *
 * The RLS tests in supabase/tests prove the policies are right. This proves the
 * *client contract* is right: that the PostgREST embeds resolve, the RPC
 * parameter names match the SQL signatures, and the rows come back in the shape
 * the billing engine expects. Those fail only at runtime against a real server,
 * which is exactly the class of bug that reaches users.
 *
 *   npm run test:integration
 */
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { buildMonthlyBill, toMinor, type Trip } from '../src/billing';
import { RPC, RPC_ARGS, SELECT } from '../src/data/queries';

// ---------------------------------------------------------------------------

function localCredentials(): { url: string; anonKey: string; serviceKey: string } {
  const raw = execSync('npx --yes supabase status -o json', { encoding: 'utf8' });
  const json = JSON.parse(raw.slice(raw.indexOf('{')));
  return { url: json.API_URL, anonKey: json.ANON_KEY, serviceKey: json.SERVICE_ROLE_KEY };
}

const { url, anonKey, serviceKey } = localCredentials();

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

let passed = 0;
function check(condition: unknown, label: string) {
  assert.ok(condition, `FAILED: ${label}`);
  passed++;
  console.log(`  ok  ${label}`);
}

async function signUp(email: string, name: string): Promise<SupabaseClient> {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signUp({
    email,
    password: 'password123',
    options: { data: { name } },
  });
  if (error) throw new Error(`signUp(${email}): ${error.message}`);

  const { data, error: signInError } = await client.auth.signInWithPassword({
    email,
    password: 'password123',
  });
  if (signInError) throw new Error(`signIn(${email}): ${signInError.message}`);
  assert.ok(data.session, `no session for ${email}`);
  return client;
}

// A unique suffix per run keeps repeated runs from colliding on email.
const tag = Math.floor(Math.random() * 1e9).toString(36);

async function main() {
  console.log('\nintegration: signing up three accounts');
  const asha = await signUp(`asha-${tag}@example.com`, 'Asha');
  const bhavya = await signUp(`bhavya-${tag}@example.com`, 'Bhavya');
  const mallory = await signUp(`mallory-${tag}@example.com`, 'Mallory');
  const root = await signUp(`root-${tag}@example.com`, 'Root');

  const ashaId = (await asha.auth.getUser()).data.user!.id;
  const bhavyaId = (await bhavya.auth.getUser()).data.user!.id;
  const rootId = (await root.auth.getUser()).data.user!.id;

  // The signup trigger should have created profiles.
  const profile = await asha.from('profiles').select(SELECT.profile).eq('id', ashaId).single();
  check(!profile.error, 'profile select string resolves');
  check(profile.data?.name === 'Asha', 'signup trigger copied the name from user metadata');

  console.log('\nintegration: creating and joining a pool');
  const created = await asha.rpc(RPC.createGroup, RPC_ARGS.createGroup(`Pool ${tag}`, 'INR'));
  check(!created.error, `create_group rpc accepts its arguments (${created.error?.message ?? 'ok'})`);
  const groupId = created.data as unknown as string;
  check(typeof groupId === 'string' && groupId.length > 0, 'create_group returns the new id');

  const mine = await asha.from('group_members').select(SELECT.myGroups).eq('user_id', ashaId);
  check(!mine.error, `myGroups embed resolves (${mine.error?.message ?? 'ok'})`);
  const inviteCode = (mine.data?.[0] as any)?.groups?.invite_code as string;
  check(!!inviteCode, 'the embed reaches through to the invite code');
  check((mine.data?.[0] as any)?.role === 'admin', 'the creator is an admin');

  const joined = await bhavya.rpc(RPC.joinGroupByCode, RPC_ARGS.joinGroupByCode(inviteCode));
  check(!joined.error, `join_group_by_code rpc works (${joined.error?.message ?? 'ok'})`);
  check((joined.data as unknown as string) === groupId, 'joining by code lands in the right pool');

  const members = await asha.from('group_members').select(SELECT.members).eq('group_id', groupId).eq('active', true);
  check(!members.error, `members embed resolves (${members.error?.message ?? 'ok'})`);
  check(members.data?.length === 2, 'both people are in the roster');
  check(
    (members.data ?? []).every((m: any) => typeof m.profiles?.name === 'string'),
    'the roster embed reaches each profile name',
  );

  console.log('\nintegration: logging trips');
  const t1 = await asha.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-03',
      leg: 'morning',
      driverId: ashaId,
      distanceKm: 21.5,
      mileageKmPerL: 14.8,
      fuelPricePerL: 106.4,
      riderIds: [bhavyaId],
    }),
  );
  check(!t1.error, `save_trip rpc accepts its arguments (${t1.error?.message ?? 'ok'})`);

  // The other person logs the same leg — must edit, not duplicate.
  const t2 = await bhavya.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-03',
      leg: 'morning',
      driverId: bhavyaId,
      distanceKm: 25,
      mileageKmPerL: 14.8,
      fuelPricePerL: 106.4,
      extras: 40,
      notes: 'corrected',
      riderIds: [ashaId],
    }),
  );
  check(!t2.error, 'a second person can save the same leg');
  check(t1.data === t2.data, 'the same day and leg converge on one trip, not two');

  await asha.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-03',
      leg: 'evening',
      driverId: ashaId,
      distanceKm: 21.5,
      mileageKmPerL: 14.8,
      fuelPricePerL: 106.4,
      riderIds: [bhavyaId],
    }),
  );

  console.log('\nintegration: reading trips back');
  const tripRows = await asha.from('trips').select(SELECT.trips).eq('group_id', groupId).order('trip_date');
  check(!tripRows.error, `trips embed resolves (${tripRows.error?.message ?? 'ok'})`);
  check(tripRows.data?.length === 2, 'exactly two trips exist');

  const trips: Trip[] = (tripRows.data ?? []).map((row: any) => ({
    id: row.id,
    date: row.trip_date,
    leg: row.leg,
    driverId: row.driver_id,
    distanceKm: Number(row.distance_km),
    mileageKmPerL: Number(row.mileage_km_per_l),
    fuelPricePerL: Number(row.fuel_price_per_l),
    extras: Number(row.extras) || undefined,
    notes: row.notes ?? undefined,
    riderIds: (row.trip_riders ?? []).map((r: any) => r.user_id),
  }));

  check(
    trips.every((t) => t.riderIds.length === 1),
    'each trip came back with its rider list attached',
  );
  check(
    trips.every((t) => Number.isFinite(t.distanceKm) && t.distanceKm > 0),
    'numeric columns survive the round trip as numbers',
  );
  const edited = trips.find((t) => t.leg === 'morning')!;
  check(edited.driverId === bhavyaId, 'the second save replaced the driver');
  check(edited.riderIds[0] === ashaId, 'the second save replaced the rider list wholesale');
  check(edited.extras === 40, 'extras round-trip');

  console.log('\nintegration: the billing engine on real rows');
  const bill = buildMonthlyBill(trips, '2026-08', {
    driverPaysShare: true,
    wearMultiplier: 1,
    currency: 'INR',
  }, { memberIds: [ashaId, bhavyaId] });

  check(bill.tripCount === 2, 'the bill covers both trips');
  check(
    bill.statements.reduce((s, x) => s + toMinor(x.net), 0) === 0,
    'balances computed from real database rows still sum to zero',
  );

  console.log('\nintegration: an outsider sees nothing');
  const outsiderGroups = await mallory.from('groups').select('id');
  check(outsiderGroups.data?.length === 0, 'outsider sees no groups');
  const outsiderTrips = await mallory.from('trips').select('id');
  check(outsiderTrips.data?.length === 0, 'outsider sees no trips');

  console.log('\nintegration: platform admin oversight');
  const promote = await admin.from('profiles').update({ is_platform_admin: true }).eq('id', rootId);
  check(!promote.error, `service role can grant platform admin (${promote.error?.message ?? 'ok'})`);

  const overview = await root.rpc(RPC.adminGroupOverview);
  check(!overview.error, `admin_group_overview rpc works (${overview.error?.message ?? 'ok'})`);
  const row = ((overview.data ?? []) as any[]).find((r) => r.group_id === groupId);
  check(!!row, 'the admin overview includes the pool');
  check(Number(row.member_count) === 2, 'the overview counts members');
  check(Number(row.trip_count) === 2, 'the overview counts trips');

  const adminTrips = await root.from('trips').select(SELECT.trips).eq('group_id', groupId);
  check(adminTrips.data?.length === 2, 'the platform admin can read another pool’s trips');

  const notAdmin = await mallory.rpc(RPC.adminGroupOverview);
  check((notAdmin.data ?? []).length === 0, 'a normal user sees nothing in the admin overview');

  console.log('\nintegration: the admin can add, correct and delete trips in that pool');

  // Root has no group_members row here, so every one of these passes purely on
  // the is_platform_admin branch of is_group_member().
  const added = await root.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-11',
      leg: 'evening',
      driverId: ashaId,
      distanceKm: 30,
      mileageKmPerL: 15,
      fuelPricePerL: 100,
      riderIds: [bhavyaId],
    }),
  );
  check(!added.error, `admin can add a trip (${added.error?.message ?? 'ok'})`);
  const adminTripId = added.data as unknown as string;

  const corrected = await root.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-11',
      leg: 'evening',
      driverId: bhavyaId,
      distanceKm: 42,
      mileageKmPerL: 15,
      fuelPricePerL: 100,
      extras: 15,
      notes: 'corrected by admin',
      riderIds: [ashaId],
    }),
  );
  check(!corrected.error, `admin can correct a trip (${corrected.error?.message ?? 'ok'})`);
  check(corrected.data === adminTripId, 'correcting edits the same row rather than duplicating');

  const after = await root.from('trips').select(SELECT.trips).eq('id', adminTripId).single();
  check(Number((after.data as any)?.distance_km) === 42, 'the correction persisted');
  check((after.data as any)?.driver_id === bhavyaId, 'the driver change persisted');

  // The pool's own members must see the admin's correction as theirs.
  const asSeenByMember = await asha.from('trips').select(SELECT.trips).eq('id', adminTripId).single();
  check(!asSeenByMember.error, 'members can see the trip the admin added');

  const removed = await root.from('trips').delete().eq('id', adminTripId);
  check(!removed.error, `admin can delete a trip (${removed.error?.message ?? 'ok'})`);
  const gone = await root.from('trips').select('id').eq('id', adminTripId);
  check((gone.data ?? []).length === 0, 'the deleted trip is gone');

  // And an outsider still cannot, which is the half that matters.
  const outsiderWrite = await mallory.rpc(
    RPC.saveTrip,
    RPC_ARGS.saveTrip({
      groupId,
      date: '2026-08-12',
      leg: 'morning',
      driverId: ashaId,
      distanceKm: 10,
      mileageKmPerL: 15,
      fuelPricePerL: 100,
      riderIds: [],
    }),
  );
  check(!!outsiderWrite.error, 'an outsider still cannot write into the pool');

  console.log(`\n${passed} integration checks passed.\n`);
}

main().catch((err) => {
  console.error('\nINTEGRATION FAILED:', err.message);
  process.exit(1);
});

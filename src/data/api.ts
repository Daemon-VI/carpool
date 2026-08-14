import type { BillingPolicy, Leg, Trip } from '../billing';
import type { GroupSettings, Member } from '../domain/types';
import { RPC, RPC_ARGS, SELECT } from './queries';
import { supabase } from './supabase';

/**
 * Every database call the app makes.
 *
 * Keeping them here means the screens never touch PostgREST syntax, and the
 * shape returned to the app is the domain shape: a `Trip` as the billing engine
 * understands it, not a database row.
 */

/** PostgREST can serialise `numeric` as a string. Coerce at the boundary. */
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  if (res.data === null) throw new Error('The server returned no data.');
  return res.data;
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export interface Profile {
  id: string;
  name: string;
  isPlatformAdmin: boolean;
}

export async function getMyProfile(): Promise<Profile | null> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const res = await supabase
    .from('profiles')
    .select(SELECT.profile)
    .eq('id', auth.user.id)
    .maybeSingle();

  if (res.error) throw res.error;
  if (!res.data) return null;

  return { id: res.data.id, name: res.data.name, isPlatformAdmin: !!res.data.is_platform_admin };
}

export async function updateMyName(name: string): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not signed in.');
  const res = await supabase.from('profiles').update({ name: name.trim() }).eq('id', auth.user.id);
  if (res.error) throw res.error;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export interface GroupSummary {
  id: string;
  name: string;
  inviteCode: string;
  isAdmin: boolean;
}

export async function listMyGroups(): Promise<GroupSummary[]> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return [];

  const res = await supabase
    .from('group_members')
    .select(SELECT.myGroups)
    .eq('user_id', auth.user.id)
    .eq('active', true);

  if (res.error) throw res.error;

  return (res.data ?? []).map((row: any) => ({
    id: row.groups.id,
    name: row.groups.name,
    inviteCode: row.groups.invite_code,
    isAdmin: row.role === 'admin',
  }));
}

export async function createGroup(name: string, currency = 'INR'): Promise<string> {
  const res = await supabase.rpc(RPC.createGroup, RPC_ARGS.createGroup(name.trim(), currency));
  return unwrap(res) as unknown as string;
}

export async function joinGroupByCode(code: string): Promise<string> {
  const res = await supabase.rpc(
    RPC.joinGroupByCode,
    RPC_ARGS.joinGroupByCode(code.trim().toUpperCase()),
  );
  return unwrap(res) as unknown as string;
}

export async function getGroupSettings(
  groupId: string,
): Promise<GroupSettings & { inviteCode: string }> {
  const res = await supabase.from('groups').select('*').eq('id', groupId).single();
  const g = unwrap(res) as any;

  return {
    name: g.name,
    inviteCode: g.invite_code,
    defaultDistanceKm: num(g.default_distance_km, 20),
    defaultMileageKmPerL: num(g.default_mileage_km_per_l, 15),
    defaultFuelPricePerL: num(g.default_fuel_price_per_l, 105),
    policy: {
      currency: g.currency,
      driverPaysShare: !!g.driver_pays_share,
      wearMultiplier: num(g.wear_multiplier, 1),
    },
  };
}

export async function updateGroupSettings(
  groupId: string,
  patch: Partial<GroupSettings>,
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.name = patch.name;
  if (patch.defaultDistanceKm !== undefined) row.default_distance_km = patch.defaultDistanceKm;
  if (patch.defaultMileageKmPerL !== undefined) row.default_mileage_km_per_l = patch.defaultMileageKmPerL;
  if (patch.defaultFuelPricePerL !== undefined) row.default_fuel_price_per_l = patch.defaultFuelPricePerL;
  if (patch.policy) {
    const p = patch.policy as BillingPolicy;
    if (p.currency !== undefined) row.currency = p.currency;
    if (p.driverPaysShare !== undefined) row.driver_pays_share = p.driverPaysShare;
    if (p.wearMultiplier !== undefined) row.wear_multiplier = p.wearMultiplier;
  }
  if (Object.keys(row).length === 0) return;

  const res = await supabase.from('groups').update(row).eq('id', groupId);
  if (res.error) throw res.error;
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export interface GroupMember extends Member {
  role: 'member' | 'admin';
  active: boolean;
}

export async function listMembers(groupId: string): Promise<GroupMember[]> {
  const res = await supabase
    .from('group_members')
    .select(SELECT.members)
    .eq('group_id', groupId)
    .eq('active', true);

  if (res.error) throw res.error;

  return (res.data ?? [])
    .map((row: any) => ({
      id: row.user_id,
      name: row.profiles?.name ?? 'Unknown',
      role: row.role as 'member' | 'admin',
      active: row.active as boolean,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function setMemberRole(
  groupId: string,
  userId: string,
  role: 'member' | 'admin',
): Promise<void> {
  const res = await supabase
    .from('group_members')
    .update({ role })
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (res.error) throw res.error;
}

/** Deactivate rather than delete: trips reference them and past bills must stay reproducible. */
export async function deactivateMember(groupId: string, userId: string): Promise<void> {
  const res = await supabase
    .from('group_members')
    .update({ active: false })
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (res.error) throw res.error;
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

export async function listTrips(groupId: string): Promise<Trip[]> {
  const res = await supabase
    .from('trips')
    .select(SELECT.trips)
    .eq('group_id', groupId)
    .order('trip_date', { ascending: true });

  if (res.error) throw res.error;

  return (res.data ?? []).map((row: any): Trip => ({
    id: row.id,
    date: row.trip_date,
    leg: row.leg as Leg,
    driverId: row.driver_id,
    distanceKm: num(row.distance_km),
    mileageKmPerL: num(row.mileage_km_per_l, 1),
    fuelPricePerL: num(row.fuel_price_per_l),
    extras: num(row.extras) || undefined,
    notes: row.notes ?? undefined,
    riderIds: (row.trip_riders ?? []).map((r: any) => r.user_id),
  }));
}

export interface SaveTripInput {
  groupId: string;
  date: string;
  leg: Leg;
  driverId: string;
  distanceKm: number;
  mileageKmPerL: number;
  fuelPricePerL: number;
  extras?: number;
  notes?: string;
  riderIds: string[];
}

/**
 * Upserts on (group, date, leg) server-side, so two people logging the same
 * drive converge on one row instead of creating duplicates.
 */
export async function saveTrip(input: SaveTripInput): Promise<string> {
  const res = await supabase.rpc(RPC.saveTrip, RPC_ARGS.saveTrip(input));
  return unwrap(res) as unknown as string;
}

export async function deleteTrip(tripId: string): Promise<void> {
  const res = await supabase.from('trips').delete().eq('id', tripId);
  if (res.error) throw res.error;
}

// ---------------------------------------------------------------------------
// Platform admin
// ---------------------------------------------------------------------------

export interface AdminGroupRow {
  groupId: string;
  groupName: string;
  currency: string;
  memberCount: number;
  tripCount: number;
  lastTrip: string | null;
}

export async function adminGroupOverview(): Promise<AdminGroupRow[]> {
  const res = await supabase.rpc(RPC.adminGroupOverview);
  if (res.error) throw res.error;

  return ((res.data ?? []) as any[]).map((r) => ({
    groupId: r.group_id,
    groupName: r.group_name,
    currency: r.currency,
    memberCount: num(r.member_count),
    tripCount: num(r.trip_count),
    lastTrip: r.last_trip ?? null,
  }));
}

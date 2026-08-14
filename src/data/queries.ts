/**
 * PostgREST select strings and RPC names, in one place.
 *
 * These are the most breakage-prone strings in the app: a renamed column or a
 * mistyped embed compiles perfectly and fails only at runtime, against a real
 * database. They live here — with no React Native imports — so the integration
 * test can exercise the exact same strings the app uses instead of a copy that
 * drifts out of sync.
 */

export const SELECT = {
  profile: 'id, name, is_platform_admin',

  /** group_members joined up to the group it belongs to. */
  myGroups: 'role, groups!inner(id, name, invite_code)',

  /** group_members joined down to each member's profile. */
  members: 'user_id, role, active, profiles!inner(id, name)',

  /** trips with their rider list embedded, so one request renders a month. */
  trips:
    'id, trip_date, leg, driver_id, distance_km, mileage_km_per_l, fuel_price_per_l, extras, notes, trip_riders(user_id)',
} as const;

export const RPC = {
  createGroup: 'create_group',
  joinGroupByCode: 'join_group_by_code',
  saveTrip: 'save_trip',
  adminGroupOverview: 'admin_group_overview',
} as const;

/** Parameter names must match the SQL function signatures exactly. */
export const RPC_ARGS = {
  createGroup: (name: string, currency: string) => ({ p_name: name, p_currency: currency }),
  joinGroupByCode: (code: string) => ({ p_code: code }),
  saveTrip: (t: {
    groupId: string;
    date: string;
    leg: string;
    driverId: string;
    distanceKm: number;
    mileageKmPerL: number;
    fuelPricePerL: number;
    extras?: number;
    notes?: string;
    riderIds: string[];
  }) => ({
    p_group_id: t.groupId,
    p_date: t.date,
    p_leg: t.leg,
    p_driver_id: t.driverId,
    p_distance: t.distanceKm,
    p_mileage: t.mileageKmPerL,
    p_price: t.fuelPricePerL,
    p_extras: t.extras ?? 0,
    p_notes: t.notes ?? null,
    p_rider_ids: t.riderIds,
  }),
} as const;

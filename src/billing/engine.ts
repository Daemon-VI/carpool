import {
  type BillingPolicy,
  type MonthlyBill,
  type Trip,
  type TripBreakdown,
  type UserStatement,
  DEFAULT_POLICY,
} from './types';
import { fromMinor, splitEvenly, stableOffset, toMinor } from './money';
import { minimizeTransfers } from './settle';

export class TripValidationError extends Error {
  constructor(
    readonly tripId: string,
    message: string,
  ) {
    super(`Trip ${tripId}: ${message}`);
    this.name = 'TripValidationError';
  }
}

function validate(trip: Trip): void {
  if (!(trip.distanceKm > 0)) {
    throw new TripValidationError(trip.id, 'distanceKm must be greater than 0');
  }
  if (!(trip.mileageKmPerL > 0)) {
    throw new TripValidationError(trip.id, 'mileageKmPerL must be greater than 0');
  }
  if (!(trip.fuelPricePerL >= 0)) {
    throw new TripValidationError(trip.id, 'fuelPricePerL cannot be negative');
  }
  if (trip.extras !== undefined && !(trip.extras >= 0)) {
    throw new TripValidationError(trip.id, 'extras cannot be negative');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip.date)) {
    throw new TripValidationError(trip.id, `date must be YYYY-MM-DD, got "${trip.date}"`);
  }
}

/**
 * Everyone who gets charged for a trip, deduplicated and in a stable order.
 *
 * The driver is filtered out of riderIds defensively — a UI that lets you tick
 * your own name in the passenger list should not silently double-charge you.
 */
export function occupantsOf(trip: Trip, policy: BillingPolicy): string[] {
  const riders = Array.from(new Set(trip.riderIds)).filter((id) => id !== trip.driverId);
  return policy.driverPaysShare ? [trip.driverId, ...riders] : riders;
}

/** Cost a single trip and divide it among its occupants. */
export function priceTrip(trip: Trip, policy: BillingPolicy = DEFAULT_POLICY): TripBreakdown {
  validate(trip);

  const litres = trip.distanceKm / trip.mileageKmPerL;
  const fuelCostMinor = toMinor(litres * trip.fuelPricePerL * policy.wearMultiplier);
  const extrasMinor = toMinor(trip.extras ?? 0);
  const totalMinor = fuelCostMinor + extrasMinor;

  const occupantIds = occupantsOf(trip, policy);
  const billable = occupantIds.length > 0;

  // Seeded from the date and leg, not the row id. A trip logged offline has a
  // provisional id until it syncs, and seeding from that would make the split
  // visibly change — ₹70.01 becoming ₹70.00 — once the server assigned a real
  // one. Date plus leg is the same before and after, and is unique anyway.
  const sharesMinor = billable
    ? splitEvenly(
        totalMinor,
        occupantIds.length,
        stableOffset(`${trip.date}:${trip.leg}`, occupantIds.length),
      )
    : [];

  return {
    tripId: trip.id,
    date: trip.date,
    leg: trip.leg,
    driverId: trip.driverId,
    distanceKm: trip.distanceKm,
    litres,
    fuelCost: fromMinor(fuelCostMinor),
    extras: fromMinor(extrasMinor),
    totalCost: fromMinor(totalMinor),
    occupantIds,
    shares: sharesMinor.map(fromMinor),
    billable,
  };
}

export interface BuildBillOptions {
  /**
   * Everyone in the group. Members with no activity still get a zeroed
   * statement, so the bill reads as a complete roster rather than leaving
   * people to wonder whether they were forgotten.
   */
  memberIds?: string[];
}

/**
 * Roll a month of trips into per-person statements and a settlement plan.
 *
 * `period` is 'YYYY-MM'; trips outside it are ignored, so callers can hand over
 * the whole history without pre-filtering.
 */
export function buildMonthlyBill(
  trips: Trip[],
  period: string,
  policy: BillingPolicy = DEFAULT_POLICY,
  options: BuildBillOptions = {},
): MonthlyBill {
  if (!/^\d{4}-\d{2}$/.test(period)) {
    throw new Error(`period must be YYYY-MM, got "${period}"`);
  }

  const inPeriod = trips.filter((t) => t.date.startsWith(`${period}-`));
  const breakdowns = inPeriod.map((t) => priceTrip(t, policy));

  const paidOutMinor: Record<string, number> = {};
  const owedMinor: Record<string, number> = {};
  const tripsAsDriver: Record<string, number> = {};
  const tripsAsRider: Record<string, number> = {};
  const kmAsDriver: Record<string, number> = {};
  const kmAsRider: Record<string, number> = {};

  const bump = (acc: Record<string, number>, id: string, by: number) => {
    acc[id] = (acc[id] ?? 0) + by;
  };

  for (const b of breakdowns) {
    bump(tripsAsDriver, b.driverId, 1);
    bump(kmAsDriver, b.driverId, b.distanceKm);

    if (!b.billable) continue;

    // The driver fronted the whole tank; the group owes them for it.
    bump(paidOutMinor, b.driverId, toMinor(b.totalCost));

    b.occupantIds.forEach((id, i) => {
      bump(owedMinor, id, toMinor(b.shares[i]));
      if (id !== b.driverId) {
        bump(tripsAsRider, id, 1);
        bump(kmAsRider, id, b.distanceKm);
      }
    });
  }

  const userIds = Array.from(
    new Set([
      ...(options.memberIds ?? []),
      ...Object.keys(paidOutMinor),
      ...Object.keys(owedMinor),
      ...Object.keys(tripsAsDriver),
    ]),
  ).sort();

  const netMinor: Record<string, number> = {};
  const statements: UserStatement[] = userIds.map((userId) => {
    const paid = paidOutMinor[userId] ?? 0;
    const owed = owedMinor[userId] ?? 0;
    netMinor[userId] = paid - owed;

    return {
      userId,
      tripsAsDriver: tripsAsDriver[userId] ?? 0,
      tripsAsRider: tripsAsRider[userId] ?? 0,
      kmAsDriver: round1(kmAsDriver[userId] ?? 0),
      kmAsRider: round1(kmAsRider[userId] ?? 0),
      paidOut: fromMinor(paid),
      owedShare: fromMinor(owed),
      net: fromMinor(paid - owed),
    };
  });

  const transfers = minimizeTransfers(netMinor).map((t) => ({
    from: t.from,
    to: t.to,
    amount: fromMinor(t.amountMinor),
  }));

  const billed = breakdowns.filter((b) => b.billable);

  return {
    period,
    currency: policy.currency,
    policy,
    tripCount: breakdowns.length,
    totalKm: round1(breakdowns.reduce((s, b) => s + b.distanceKm, 0)),
    totalLitres: round2(breakdowns.reduce((s, b) => s + b.litres, 0)),
    totalCost: fromMinor(billed.reduce((s, b) => s + toMinor(b.totalCost), 0)),
    statements,
    transfers,
    breakdowns,
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

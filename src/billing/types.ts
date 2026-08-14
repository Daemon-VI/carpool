/**
 * Domain types for carpool cost sharing.
 *
 * Money in this module is always a plain decimal number in the group's currency
 * (e.g. 280.5 means ₹280.50). Internally the engine converts to integer minor
 * units before doing any arithmetic — see money.ts for why.
 */

/** A commute has two legs a day. Keeping them separate matters: the set of
 *  people in the car going home is often not the set that came in. */
export type Leg = 'morning' | 'evening';

export interface Trip {
  id: string;
  /** ISO calendar date, 'YYYY-MM-DD', in the group's local timezone. */
  date: string;
  leg: Leg;
  /** Whoever drove and paid for the fuel out of pocket. */
  driverId: string;
  distanceKm: number;
  /** Vehicle fuel efficiency, km per litre. */
  mileageKmPerL: number;
  /** Pump price per litre on the day of the trip. */
  fuelPricePerL: number;
  /** Passengers carried. The driver is NOT listed here; they are implied. */
  riderIds: string[];
  /** Tolls, parking, etc. Passed through at cost — never marked up. */
  extras?: number;
  notes?: string;
}

export interface BillingPolicy {
  /**
   * Whether the driver is counted as an occupant and pays a share of their own
   * trip.
   *
   * true  (default) — everyone in the car splits equally, driver included. Over
   *                   a month of rotating drivers this self-balances, and it is
   *                   what most commuter pools actually agree on.
   * false           — passengers cover the full cost; driving is treated as the
   *                   driver's contribution instead of money.
   */
  driverPaysShare: boolean;
  /**
   * Multiplier applied to the fuel cost to cover tyres, servicing and
   * depreciation. 1.0 = fuel only. 1.2 is a common "fuel plus wear" figure.
   * Never applied to `extras`, which are pass-through.
   */
  wearMultiplier: number;
  /** ISO 4217 code, used for display only. */
  currency: string;
}

export const DEFAULT_POLICY: BillingPolicy = {
  driverPaysShare: true,
  wearMultiplier: 1.0,
  currency: 'INR',
};

/** What a single trip cost and who was charged for it. */
export interface TripBreakdown {
  tripId: string;
  date: string;
  leg: Leg;
  driverId: string;
  distanceKm: number;
  litres: number;
  fuelCost: number;
  extras: number;
  /** fuelCost * wearMultiplier + extras, rounded to the minor unit. */
  totalCost: number;
  /** Everyone charged for this trip, in charge order. */
  occupantIds: string[];
  /** Per-occupant amount, aligned by index with occupantIds. Sums to totalCost. */
  shares: number[];
  /**
   * False when nobody could be charged (e.g. the driver travelled alone under a
   * passengers-only policy). Such a trip is the driver's personal expense and
   * contributes nothing to the group ledger.
   */
  billable: boolean;
}

export interface UserStatement {
  userId: string;
  tripsAsDriver: number;
  tripsAsRider: number;
  kmAsDriver: number;
  kmAsRider: number;
  /** Fuel money this person fronted while driving, for billable trips. */
  paidOut: number;
  /** Sum of this person's shares across every trip they rode in. */
  owedShare: number;
  /** paidOut - owedShare. Positive: the group owes them. Negative: they owe. */
  net: number;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export interface MonthlyBill {
  /** 'YYYY-MM'. */
  period: string;
  currency: string;
  policy: BillingPolicy;
  tripCount: number;
  totalKm: number;
  totalLitres: number;
  totalCost: number;
  statements: UserStatement[];
  /** Minimal set of payments that clears every balance. */
  transfers: Transfer[];
  breakdowns: TripBreakdown[];
}

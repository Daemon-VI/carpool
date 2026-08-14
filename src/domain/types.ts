import type { BillingPolicy } from '../billing';

export interface Member {
  id: string;
  name: string;
}

export interface GroupSettings {
  name: string;
  /**
   * Prefilled onto each new trip. A commuter pool drives the same route every
   * day, so typing the distance twice a day is pure friction — but it stays
   * editable for the days the route is different.
   *
   * Only ever a default: each trip stores the rates it was saved with, so
   * changing these never rewrites a bill anyone has already paid.
   */
  defaultDistanceKm: number;
  defaultMileageKmPerL: number;
  defaultFuelPricePerL: number;
  policy: BillingPolicy;
}

/**
 * Shown while a pool's real settings are still loading, so the first paint has
 * sensible numbers rather than zeroes or a spinner in every field.
 */
export const INITIAL_STATE: { group: GroupSettings } = {
  group: {
    name: 'Carpool',
    defaultDistanceKm: 20,
    defaultMileageKmPerL: 15,
    defaultFuelPricePerL: 105,
    policy: {
      driverPaysShare: true,
      wearMultiplier: 1,
      currency: 'INR',
    },
  },
};

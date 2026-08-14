import type { BillingPolicy, Trip } from '../billing';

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
   */
  defaultDistanceKm: number;
  defaultMileageKmPerL: number;
  defaultFuelPricePerL: number;
  policy: BillingPolicy;
}

export interface CarpoolState {
  /** Bumped when the persisted shape changes, so migrations have something to key off. */
  version: number;
  group: GroupSettings;
  members: Member[];
  trips: Trip[];
  /** Which member is using this phone. Drives the "you owe" framing everywhere. */
  currentUserId: string | null;
}

export const STATE_VERSION = 1;

export const INITIAL_STATE: CarpoolState = {
  version: STATE_VERSION,
  group: {
    name: 'My Carpool',
    defaultDistanceKm: 20,
    defaultMileageKmPerL: 15,
    defaultFuelPricePerL: 105,
    policy: {
      driverPaysShare: true,
      wearMultiplier: 1,
      currency: 'INR',
    },
  },
  members: [],
  trips: [],
  currentUserId: null,
};

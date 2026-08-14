import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildMonthlyBill, occupantsOf, priceTrip, TripValidationError } from './engine';
import { splitEvenly, toMinor } from './money';
import { minimizeTransfers } from './settle';
import { DEFAULT_POLICY, type BillingPolicy, type Trip } from './types';

const trip = (over: Partial<Trip> & Pick<Trip, 'id'>): Trip => ({
  date: '2026-08-03',
  leg: 'morning',
  driverId: 'asha',
  distanceKm: 40,
  mileageKmPerL: 15,
  fuelPricePerL: 105,
  riderIds: ['bhavya', 'chetan', 'divya'],
  ...over,
});

const policy = (over: Partial<BillingPolicy> = {}): BillingPolicy => ({
  ...DEFAULT_POLICY,
  ...over,
});

describe('splitEvenly', () => {
  it('sums back to the original total', () => {
    for (const total of [0, 1, 7, 99, 100, 10001, 28000]) {
      for (const count of [1, 2, 3, 4, 7]) {
        const parts = splitEvenly(total, count, 2);
        assert.equal(
          parts.reduce((a, b) => a + b, 0),
          total,
          `${total} split ${count} ways`,
        );
      }
    }
  });

  it('never spreads parts more than one minor unit apart', () => {
    const parts = splitEvenly(10001, 3);
    assert.equal(Math.max(...parts) - Math.min(...parts), 1);
  });

  it('moves the leftover unit as the offset changes', () => {
    const a = splitEvenly(100, 3, 0);
    const b = splitEvenly(100, 3, 1);
    assert.deepEqual(a, [34, 33, 33]);
    assert.deepEqual(b, [33, 34, 33]);
  });

  it('handles a zero-way split', () => {
    assert.deepEqual(splitEvenly(500, 0), []);
  });
});

describe('priceTrip', () => {
  it('prices fuel from distance, mileage and pump price', () => {
    // 40 km at 15 km/l = 2.667 l; at ₹105/l = ₹280.00
    const b = priceTrip(trip({ id: 't1' }), DEFAULT_POLICY);
    assert.equal(b.totalCost, 280);
    assert.equal(b.occupantIds.length, 4);
    assert.deepEqual(b.shares, [70, 70, 70, 70]);
  });

  it('charges the driver a share by default', () => {
    const b = priceTrip(trip({ id: 't1' }), DEFAULT_POLICY);
    assert.ok(b.occupantIds.includes('asha'));
  });

  it('exempts the driver when the policy says passengers-only', () => {
    const b = priceTrip(trip({ id: 't1' }), policy({ driverPaysShare: false }));
    assert.deepEqual(b.occupantIds, ['bhavya', 'chetan', 'divya']);

    // ₹280 over three is 9333.33 paise, so one person absorbs the extra paisa.
    // Which one depends on the date/leg seed and is not worth pinning down —
    // what matters is that the parts are within a paisa and sum exactly.
    const minor = b.shares.map(toMinor);
    assert.equal(minor.reduce((a, c) => a + c, 0), toMinor(280));
    assert.deepEqual(minor.slice().sort(), [9333, 9333, 9334]);
  });

  it('splits identically whether or not the trip has a server id yet', () => {
    // A trip logged offline carries a provisional id until it syncs. The split
    // must not change when the real id arrives, or a share visibly shifts by a
    // paisa after sync.
    const offline = priceTrip(trip({ id: 'local:pending' }), DEFAULT_POLICY);
    const synced = priceTrip(trip({ id: '8f14e45f-ea1c-4f2b-9d3a-000000000001' }), DEFAULT_POLICY);
    assert.deepEqual(offline.shares, synced.shares);
  });

  it('applies the wear multiplier to fuel but not to extras', () => {
    const b = priceTrip(trip({ id: 't1', extras: 60 }), policy({ wearMultiplier: 1.2 }));
    assert.equal(b.fuelCost, 336); // 280 * 1.2
    assert.equal(b.extras, 60);
    assert.equal(b.totalCost, 396);
  });

  it('does not double-charge a driver who is also ticked as a rider', () => {
    const b = priceTrip(trip({ id: 't1', riderIds: ['asha', 'bhavya'] }), DEFAULT_POLICY);
    assert.deepEqual(b.occupantIds, ['asha', 'bhavya']);
  });

  it('marks a solo drive non-billable under a passengers-only policy', () => {
    const b = priceTrip(trip({ id: 't1', riderIds: [] }), policy({ driverPaysShare: false }));
    assert.equal(b.billable, false);
    assert.deepEqual(b.shares, []);
  });

  it('splits shares to the paisa when the cost does not divide evenly', () => {
    // 33.3 km at 12 km/l = 2.775 l; at ₹101.5/l = ₹281.6625 -> ₹281.66, three ways
    const b = priceTrip(
      trip({ id: 'odd', distanceKm: 33.3, mileageKmPerL: 12, fuelPricePerL: 101.5, riderIds: ['bhavya', 'chetan'] }),
      DEFAULT_POLICY,
    );
    assert.equal(b.totalCost, 281.66);
    assert.equal(b.shares.reduce((a, c) => a + toMinor(c), 0), toMinor(281.66));
    // 28166 paise over 3 people leaves 2 paise, so two people pay 1 paise more.
    // Compared in minor units — subtracting the decimals gives 0.0100000000000051.
    const minor = b.shares.map(toMinor);
    assert.equal(Math.max(...minor) - Math.min(...minor), 1);
    assert.deepEqual(minor.slice().sort(), [9388, 9389, 9389]);
  });

  it('rejects a trip with impossible inputs', () => {
    assert.throws(() => priceTrip(trip({ id: 'bad', mileageKmPerL: 0 })), TripValidationError);
    assert.throws(() => priceTrip(trip({ id: 'bad', distanceKm: -5 })), TripValidationError);
    assert.throws(() => priceTrip(trip({ id: 'bad', date: '03-08-2026' })), TripValidationError);
  });
});

describe('occupantsOf', () => {
  it('deduplicates repeated riders', () => {
    const t = trip({ id: 't1', riderIds: ['bhavya', 'bhavya', 'chetan'] });
    assert.deepEqual(occupantsOf(t, DEFAULT_POLICY), ['asha', 'bhavya', 'chetan']);
  });
});

describe('minimizeTransfers', () => {
  it('clears every balance', () => {
    const net = { asha: 21000, bhavya: -7000, chetan: -7000, divya: -7000 };
    const transfers = minimizeTransfers(net);
    const applied = { ...net };
    for (const t of transfers) {
      applied[t.from as keyof typeof applied] += t.amountMinor;
      applied[t.to as keyof typeof applied] -= t.amountMinor;
    }
    assert.deepEqual(applied, { asha: 0, bhavya: 0, chetan: 0, divya: 0 });
  });

  it('uses at most n-1 transfers', () => {
    const net = { a: 5000, b: 3000, c: -2000, d: -6000 };
    assert.ok(minimizeTransfers(net).length <= 3);
  });

  it('returns nothing when everyone is square', () => {
    assert.deepEqual(minimizeTransfers({ a: 0, b: 0 }), []);
  });
});

describe('buildMonthlyBill', () => {
  const members = ['asha', 'bhavya', 'chetan', 'divya'];

  // A fortnight of a real-shaped pool: Asha drives most mornings, Bhavya takes
  // some evenings, and the roster in the car changes day to day.
  const month: Trip[] = [
    trip({ id: 'd1m', date: '2026-08-03', leg: 'morning' }),
    trip({ id: 'd1e', date: '2026-08-03', leg: 'evening', riderIds: ['bhavya', 'chetan'] }),
    trip({ id: 'd2m', date: '2026-08-04', leg: 'morning', driverId: 'bhavya', riderIds: ['asha', 'chetan', 'divya'] }),
    trip({ id: 'd2e', date: '2026-08-04', leg: 'evening', driverId: 'bhavya', riderIds: ['asha', 'divya'] }),
    trip({ id: 'd3m', date: '2026-08-05', leg: 'morning', riderIds: ['chetan'] }),
    trip({ id: 'd3e', date: '2026-08-05', leg: 'evening', riderIds: ['chetan', 'divya'], extras: 40 }),
  ];

  it('is zero-sum: every rupee charged is a rupee owed to someone', () => {
    const bill = buildMonthlyBill(month, '2026-08', DEFAULT_POLICY, { memberIds: members });
    const sum = bill.statements.reduce((s, st) => s + toMinor(st.net), 0);
    assert.equal(sum, 0);
  });

  it('settles fully — applying the transfers zeroes everyone out', () => {
    const bill = buildMonthlyBill(month, '2026-08', DEFAULT_POLICY, { memberIds: members });
    const balances = new Map(bill.statements.map((s) => [s.userId, toMinor(s.net)]));
    for (const t of bill.transfers) {
      balances.set(t.from, balances.get(t.from)! + toMinor(t.amount));
      balances.set(t.to, balances.get(t.to)! - toMinor(t.amount));
    }
    for (const [id, v] of balances) assert.equal(v, 0, `${id} left unsettled`);
  });

  it('total charged equals the sum of every share', () => {
    const bill = buildMonthlyBill(month, '2026-08', DEFAULT_POLICY, { memberIds: members });
    const shares = bill.statements.reduce((s, st) => s + toMinor(st.owedShare), 0);
    assert.equal(shares, toMinor(bill.totalCost));
  });

  it('ignores trips outside the requested month', () => {
    const withJuly = [...month, trip({ id: 'jul', date: '2026-07-30' })];
    const bill = buildMonthlyBill(withJuly, '2026-08', DEFAULT_POLICY, { memberIds: members });
    assert.equal(bill.tripCount, month.length);
  });

  it('lists members who never travelled, with a zero balance', () => {
    const bill = buildMonthlyBill([month[0]], '2026-08', DEFAULT_POLICY, {
      memberIds: [...members, 'eshan'],
    });
    const eshan = bill.statements.find((s) => s.userId === 'eshan');
    assert.ok(eshan, 'eshan should appear even with no trips');
    assert.equal(eshan!.net, 0);
    assert.equal(eshan!.tripsAsRider, 0);
  });

  it('credits the driver what they fronted and debits their own share', () => {
    const bill = buildMonthlyBill([trip({ id: 't1' })], '2026-08', DEFAULT_POLICY, {
      memberIds: members,
    });
    const asha = bill.statements.find((s) => s.userId === 'asha')!;
    assert.equal(asha.paidOut, 280);
    assert.equal(asha.owedShare, 70);
    assert.equal(asha.net, 210);
    assert.equal(asha.tripsAsDriver, 1);
    assert.equal(asha.tripsAsRider, 0);
  });

  it('evens out when everyone drives the same amount', () => {
    const fair: Trip[] = members.map((driver, i) =>
      trip({
        id: `fair-${i}`,
        date: `2026-08-${String(i + 10).padStart(2, '0')}`,
        driverId: driver,
        riderIds: members.filter((m) => m !== driver),
      }),
    );
    const bill = buildMonthlyBill(fair, '2026-08', DEFAULT_POLICY, { memberIds: members });
    for (const s of bill.statements) assert.equal(s.net, 0);
    assert.equal(bill.transfers.length, 0);
  });

  it('stays zero-sum with wear markup, extras and a passengers-only policy', () => {
    const p = policy({ driverPaysShare: false, wearMultiplier: 1.25 });
    const bill = buildMonthlyBill(month, '2026-08', p, { memberIds: members });
    assert.equal(
      bill.statements.reduce((s, st) => s + toMinor(st.net), 0),
      0,
    );
  });

  it('reports an empty month without failing', () => {
    const bill = buildMonthlyBill([], '2026-08', DEFAULT_POLICY, { memberIds: members });
    assert.equal(bill.tripCount, 0);
    assert.equal(bill.totalCost, 0);
    assert.equal(bill.transfers.length, 0);
    assert.equal(bill.statements.length, 4);
  });

  it('rejects a malformed period', () => {
    assert.throws(() => buildMonthlyBill([], '2026-8'), /period must be YYYY-MM/);
  });
});

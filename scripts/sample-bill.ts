// Renders a realistic month's bill to stdout — a quick way to eyeball the
// engine and the shared-text formatting without launching the app.
//   npm run sample-bill
import { buildMonthlyBill, type Trip } from '../src/billing';
import { billToText } from '../src/lib/summary';

const NAMES: Record<string, string> = {
  asha: 'Asha',
  bhavya: 'Bhavya',
  chetan: 'Chetan',
  divya: 'Divya',
};
const ids = Object.keys(NAMES);

// A realistic month: Asha drives most days, Bhavya covers some, and the car is
// not always full.
const trips: Trip[] = [];
for (let i = 0, day = 3; i < 21; i++, day++) {
  const date = `2026-08-${String(day).padStart(2, '0')}`;
  const dow = new Date(2026, 7, day).getDay();
  if (dow === 0 || dow === 6) continue; // no weekend commute

  const driver = i % 7 === 0 ? 'bhavya' : 'asha';
  const riders = ids.filter((p) => p !== driver && !(i % 5 === 0 && p === 'divya'));

  for (const leg of ['morning', 'evening'] as const) {
    trips.push({
      id: `t-${date}-${leg}`,
      date,
      leg,
      driverId: driver,
      distanceKm: 21.5,
      mileageKmPerL: 14.8,
      fuelPricePerL: 106.4,
      riderIds: leg === 'evening' ? riders.filter((r) => r !== 'chetan') : riders,
      extras: leg === 'morning' && i % 9 === 0 ? 40 : undefined,
    });
  }
}

const bill = buildMonthlyBill(
  trips,
  '2026-08',
  { driverPaysShare: true, wearMultiplier: 1, currency: 'INR' },
  { memberIds: ids },
);

console.log(billToText(bill, (id) => NAMES[id] ?? id, 'Office Pool'));

console.log('\n--- invariants ---');
console.log('balances sum to (paise):', bill.statements.reduce((s, x) => s + Math.round(x.net * 100), 0));
console.log(
  'transfers:',
  bill.transfers.length,
  '| people with a balance:',
  bill.statements.filter((s) => s.net !== 0).length,
);

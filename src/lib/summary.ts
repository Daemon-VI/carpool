import { formatMoney, type MonthlyBill } from '../billing';
import { formatPeriodLabel } from './date';

/**
 * Render a bill as plain text for pasting into WhatsApp.
 *
 * This is how the month actually gets communicated. Everyone in the pool has
 * the group chat; not everyone will have opened the app that week.
 */
export function billToText(
  bill: MonthlyBill,
  nameOf: (id: string) => string,
  groupName: string,
): string {
  const money = (n: number) => formatMoney(n, bill.currency);
  const lines: string[] = [];

  lines.push(`${groupName} — ${formatPeriodLabel(bill.period)}`);
  lines.push('');

  if (bill.tripCount === 0) {
    lines.push('No trips logged this month.');
    return lines.join('\n');
  }

  lines.push(
    `${bill.tripCount} trip${bill.tripCount === 1 ? '' : 's'} · ${bill.totalKm} km · ` +
      `${bill.totalLitres} L · ${money(bill.totalCost)}`,
  );
  lines.push('');

  const active = bill.statements.filter(
    (s) => s.tripsAsDriver > 0 || s.tripsAsRider > 0 || s.net !== 0,
  );
  const width = Math.max(...active.map((s) => nameOf(s.userId).length), 4);

  lines.push('BALANCES');
  const amounts = active.map((s) => `${s.net > 0 ? '+' : ''}${money(s.net)}`);
  const amountWidth = Math.max(...amounts.map((a) => a.length));
  active.forEach((s, i) => {
    const tail = s.net > 0 ? 'gets back' : s.net < 0 ? 'owes' : 'settled';
    lines.push(`${nameOf(s.userId).padEnd(width)}  ${amounts[i].padStart(amountWidth)}  ${tail}`);
  });
  lines.push('');

  if (bill.transfers.length === 0) {
    lines.push('Everyone is square — nothing to pay.');
  } else {
    lines.push('SETTLE UP');
    const pairs = bill.transfers.map((t) => `${nameOf(t.from)} → ${nameOf(t.to)}`);
    const pairWidth = Math.max(...pairs.map((s) => s.length));
    bill.transfers.forEach((t, i) => {
      lines.push(`${pairs[i].padEnd(pairWidth)}  ${money(t.amount)}`);
    });
  }

  const { policy } = bill;
  lines.push('');
  lines.push(
    policy.driverPaysShare
      ? 'Split equally between everyone in the car, driver included.'
      : 'Split between passengers; the driver does not pay a share.',
  );
  if (policy.wearMultiplier !== 1) {
    lines.push(`Fuel cost marked up ${policy.wearMultiplier}x to cover vehicle wear.`);
  }

  return lines.join('\n');
}

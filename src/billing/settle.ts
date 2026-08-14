/**
 * Turning net balances into an actual list of payments.
 *
 * A month of trips leaves everyone with a net position. Telling four people
 * "you're -820, you're +1400..." is not a bill; they need to know who to pay.
 * This produces that list, and keeps it short — nobody wants to make five
 * UPI transfers when two would do.
 */

export interface TransferMinor {
  from: string;
  to: string;
  amountMinor: number;
}

/**
 * Greedy largest-debtor-to-largest-creditor matching.
 *
 * Emits at most n-1 transfers for n people with non-zero balances. Finding the
 * provably minimum number of transfers is NP-hard, but the greedy result is
 * optimal for the shapes a commuter pool actually produces (one or two people
 * drive most of the month) and never does worse than n-1.
 *
 * `netMinor` must sum to zero — the engine guarantees this by construction.
 */
export function minimizeTransfers(netMinor: Record<string, number>): TransferMinor[] {
  // Sort by amount first, then id, so the output is stable across devices.
  const byAmountThenId = (a: [string, number], b: [string, number]) =>
    b[1] - a[1] || a[0].localeCompare(b[0]);

  const creditors = Object.entries(netMinor)
    .filter(([, v]) => v > 0)
    .sort(byAmountThenId);

  const debtors = Object.entries(netMinor)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => [id, -v] as [string, number])
    .sort(byAmountThenId);

  const transfers: TransferMinor[] = [];
  let ci = 0;
  let di = 0;

  while (ci < creditors.length && di < debtors.length) {
    const [creditorId, credit] = creditors[ci];
    const [debtorId, debt] = debtors[di];
    const amount = Math.min(credit, debt);

    if (amount > 0) {
      transfers.push({ from: debtorId, to: creditorId, amountMinor: amount });
    }

    creditors[ci] = [creditorId, credit - amount];
    debtors[di] = [debtorId, debt - amount];

    if (creditors[ci][1] === 0) ci++;
    if (debtors[di][1] === 0) di++;
  }

  return transfers;
}

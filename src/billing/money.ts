/**
 * Money helpers.
 *
 * Every arithmetic step in the billing engine runs on integer minor units
 * (paise / cents). Splitting a bill three ways in floating point and adding the
 * parts back up does not reliably give you the bill again, and a carpool ledger
 * that is off by a paisa every few days stops being trusted very quickly.
 */

/** Minor units per major unit. 100 covers INR, USD, EUR, GBP. */
export const MINOR_PER_MAJOR = 100;

export function toMinor(amount: number): number {
  return Math.round(amount * MINOR_PER_MAJOR);
}

export function fromMinor(minor: number): number {
  return minor / MINOR_PER_MAJOR;
}

/**
 * Split `total` minor units into `count` parts that sum back to exactly `total`.
 *
 * The indivisible remainder is handed out one unit at a time starting at
 * `offset`. Callers pass a per-trip offset so the leftover paise land on a
 * different person each trip rather than always taxing whoever sorts first.
 */
export function splitEvenly(total: number, count: number, offset = 0): number[] {
  if (count <= 0) return [];

  const negative = total < 0;
  const abs = Math.abs(total);
  const base = Math.floor(abs / count);
  const parts = new Array<number>(count).fill(base);

  let remainder = abs - base * count;
  const start = ((offset % count) + count) % count;
  for (let i = 0; remainder > 0; i++, remainder--) {
    parts[(start + i) % count] += 1;
  }

  return negative ? parts.map((p) => -p) : parts;
}

/**
 * Deterministic non-negative hash, used only to pick the rounding offset. It
 * needs to be stable across devices and rebuilds so two phones computing the
 * same month agree to the paisa — not to be cryptographically anything.
 */
export function stableOffset(key: string, modulo: number): number {
  if (modulo <= 0) return 0;
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (Math.imul(h, 31) + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % modulo;
}

/**
 * Group the integer part in threes: 4757.1 -> "4,757.10".
 *
 * Done by hand rather than via Intl.NumberFormat, whose availability depends on
 * how the JS engine was built. A monthly carpool bill never reaches the point
 * where Indian lakh grouping would differ from this anyway.
 */
function groupDigits(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatMoney(amount: number, currency = 'INR'): string {
  const symbols: Record<string, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
  };
  const symbol = symbols[currency] ?? `${currency} `;
  const sign = amount < 0 ? '-' : '';
  const [whole, decimals] = Math.abs(amount).toFixed(2).split('.');
  return `${sign}${symbol}${groupDigits(whole)}.${decimals}`;
}

/**
 * Short unique ids for members and trips.
 *
 * Ids must be stable once assigned: the billing engine seeds its rounding
 * offset from the trip id, so regenerating an id would quietly reshuffle who
 * absorbs the leftover paise on an already-issued bill.
 */
let counter = 0;

export function newId(prefix: string): string {
  counter = (counter + 1) % 46656; // 36^3
  const time = Date.now().toString(36);
  const seq = counter.toString(36).padStart(3, '0');
  const rand = Math.floor(Math.random() * 46656)
    .toString(36)
    .padStart(3, '0');
  return `${prefix}_${time}${seq}${rand}`;
}

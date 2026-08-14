import type { Leg } from '../billing';
import type { GroupSettings } from '../domain/types';
import type { SaveTripInput } from '../data/api';

/**
 * Writes that have not reached the server yet.
 *
 * Trips get logged in basement car parks and lift lobbies. Rather than failing
 * the write, the app applies it locally, parks it here, and drains the queue
 * the next time a request succeeds. Persisted to disk, so closing the app —
 * or the OS killing it — does not lose the morning's trip.
 *
 * Everything in this file is pure so it can be tested without a network,
 * a device, or a database.
 */

export type OutboxOp =
  | { kind: 'saveTrip'; key: string; at: number; input: SaveTripInput }
  | { kind: 'deleteTrip'; key: string; at: number; tripId: string }
  | { kind: 'updateGroup'; key: string; at: number; groupId: string; patch: Partial<GroupSettings> };

/**
 * Anything past this is a symptom, not a backlog — a device that has been
 * offline for weeks, or a write that fails forever. Keeping the newest ops and
 * dropping the oldest stops the queue growing without bound.
 */
export const MAX_QUEUE = 200;

/**
 * The natural key an operation targets.
 *
 * A trip is identified by its date and leg rather than its row id, because the
 * server upserts on exactly that pair. Two edits to Monday morning collapse
 * into one write no matter how many times they were made offline, and a delete
 * replaces a pending save for the same leg instead of racing it.
 */
export function tripKey(date: string, leg: Leg): string {
  return `trip:${date}:${leg}`;
}

export function groupKey(groupId: string): string {
  return `group:${groupId}`;
}

/**
 * Add an operation, replacing any pending one for the same target.
 *
 * Last write wins: if you edit the morning trip four times on the way to the
 * office, only the final version is ever sent.
 */
export function enqueue(queue: OutboxOp[], op: OutboxOp): OutboxOp[] {
  const withoutSameTarget = queue.filter((existing) => existing.key !== op.key);
  const next = [...withoutSameTarget, op];
  return next.length > MAX_QUEUE ? next.slice(next.length - MAX_QUEUE) : next;
}

/** Drop an operation once it has been accepted by the server. */
export function acknowledge(queue: OutboxOp[], op: OutboxOp): OutboxOp[] {
  // Compared by identity of target *and* time: if the user edited the trip
  // again while this request was in flight, the newer op must survive.
  return queue.filter((existing) => !(existing.key === op.key && existing.at === op.at));
}

/** Oldest first — operations replay in the order they were made. */
export function drainOrder(queue: OutboxOp[]): OutboxOp[] {
  return [...queue].sort((a, b) => a.at - b.at);
}

export function describeOp(op: OutboxOp): string {
  switch (op.kind) {
    case 'saveTrip':
      return `${op.input.date} ${op.input.leg} trip`;
    case 'deleteTrip':
      return 'a deleted trip';
    case 'updateGroup':
      return 'group settings';
  }
}

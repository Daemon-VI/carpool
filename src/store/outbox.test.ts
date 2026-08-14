import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  acknowledge,
  drainOrder,
  enqueue,
  groupKey,
  tripKey,
  MAX_QUEUE,
  type OutboxOp,
} from './outbox';

const save = (date: string, leg: 'morning' | 'evening', at: number, distanceKm = 20): OutboxOp => ({
  kind: 'saveTrip',
  key: tripKey(date, leg),
  at,
  input: {
    groupId: 'g1',
    date,
    leg,
    driverId: 'asha',
    distanceKm,
    mileageKmPerL: 15,
    fuelPricePerL: 105,
    riderIds: ['bhavya'],
  },
});

const del = (date: string, leg: 'morning' | 'evening', at: number): OutboxOp => ({
  kind: 'deleteTrip',
  key: tripKey(date, leg),
  at,
  tripId: 't1',
});

describe('outbox', () => {
  it('collapses repeated edits of the same trip into the latest', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1, 20));
    q = enqueue(q, save('2026-08-03', 'morning', 2, 25));
    q = enqueue(q, save('2026-08-03', 'morning', 3, 30));

    assert.equal(q.length, 1);
    assert.equal(q[0].kind === 'saveTrip' && q[0].input.distanceKm, 30);
  });

  it('keeps trips for different legs and days apart', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1));
    q = enqueue(q, save('2026-08-03', 'evening', 2));
    q = enqueue(q, save('2026-08-04', 'morning', 3));

    assert.equal(q.length, 3);
  });

  it('lets a delete replace a pending save for the same leg', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1));
    q = enqueue(q, del('2026-08-03', 'morning', 2));

    assert.equal(q.length, 1);
    assert.equal(q[0].kind, 'deleteTrip');
  });

  it('lets a save after a delete win, so re-logging a trip works offline', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, del('2026-08-03', 'morning', 1));
    q = enqueue(q, save('2026-08-03', 'morning', 2));

    assert.equal(q.length, 1);
    assert.equal(q[0].kind, 'saveTrip');
  });

  it('keeps group settings separate from trips', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1));
    q = enqueue(q, { kind: 'updateGroup', key: groupKey('g1'), at: 2, groupId: 'g1', patch: { name: 'Pool' } });

    assert.equal(q.length, 2);
  });

  it('drops the oldest work rather than growing without bound', () => {
    let q: OutboxOp[] = [];
    for (let i = 0; i < MAX_QUEUE + 50; i++) {
      q = enqueue(q, save(`2026-08-${String((i % 28) + 1).padStart(2, '0')}`, i % 2 ? 'morning' : 'evening', i));
    }
    assert.ok(q.length <= MAX_QUEUE, `queue grew to ${q.length}`);
  });

  it('acknowledges the exact operation that was sent', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1));
    const sent = q[0];
    q = acknowledge(q, sent);
    assert.equal(q.length, 0);
  });

  it('does not acknowledge away an edit made while the request was in flight', () => {
    let q: OutboxOp[] = [];
    q = enqueue(q, save('2026-08-03', 'morning', 1, 20));
    const sent = q[0];

    // User edits the same trip before the response lands.
    q = enqueue(q, save('2026-08-03', 'morning', 2, 40));
    q = acknowledge(q, sent);

    assert.equal(q.length, 1, 'the newer edit must survive');
    assert.equal(q[0].kind === 'saveTrip' && q[0].input.distanceKm, 40);
  });

  it('replays oldest first', () => {
    const q: OutboxOp[] = [save('2026-08-05', 'morning', 30), save('2026-08-03', 'morning', 10), save('2026-08-04', 'morning', 20)];
    assert.deepEqual(
      drainOrder(q).map((o) => o.at),
      [10, 20, 30],
    );
  });

  it('does not mutate the queue it is given', () => {
    const q: OutboxOp[] = [save('2026-08-03', 'morning', 1)];
    const before = JSON.stringify(q);
    enqueue(q, save('2026-08-04', 'morning', 2));
    drainOrder(q);
    acknowledge(q, q[0]);
    assert.equal(JSON.stringify(q), before);
  });
});

import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import type { Trip } from '../billing';
import { useAuth } from '../auth/AuthProvider';
import * as api from '../data/api';
import { friendlyError } from '../data/supabase';
import type { GroupSettings } from '../domain/types';
import { INITIAL_STATE } from '../domain/types';
import {
  acknowledge,
  drainOrder,
  enqueue,
  groupKey,
  tripKey,
  type OutboxOp,
} from './outbox';

const SELECTED_GROUP_KEY = 'carpool.selectedGroup';
const cacheKey = (groupId: string) => `carpool.cache.${groupId}`;
const outboxKey = (groupId: string) => `carpool.outbox.${groupId}`;

interface GroupData {
  group: GroupSettings;
  inviteCode: string;
  members: api.GroupMember[];
  trips: Trip[];
}

const EMPTY: GroupData = {
  group: INITIAL_STATE.group,
  inviteCode: '',
  members: [],
  trips: [],
};

interface CarpoolValue {
  /** Null until a pool has been created or joined. */
  groupId: string | null;
  data: GroupData;
  currentUserId: string | null;
  isGroupAdmin: boolean;
  /**
   * False when a platform admin is working inside a pool they do not belong to.
   * Worth surfacing: every screen otherwise looks exactly like your own pool,
   * and editing the wrong month is an easy mistake to make silently.
   */
  isMember: boolean;

  /** False until the cache has been read — render a spinner, not an empty state. */
  ready: boolean;
  /** A network round trip is in progress. */
  syncing: boolean;
  /** The last attempt to reach the server failed. */
  offline: boolean;
  /** Writes made on this device that the server has not accepted yet. */
  pendingCount: number;
  error: string | null;

  selectGroup(groupId: string | null): Promise<void>;
  refresh(): Promise<void>;
  saveTrip(input: Omit<api.SaveTripInput, 'groupId'>): Promise<void>;
  deleteTrip(trip: Trip): Promise<void>;
  updateGroup(patch: Partial<GroupSettings>): Promise<void>;
  setMemberRole(userId: string, role: 'member' | 'admin'): Promise<void>;
  removeMember(userId: string): Promise<void>;
  memberName(id: string): string;
}

const CarpoolContext = createContext<CarpoolValue | null>(null);

/** Network failures are retryable; a rejected write is not. */
function isNetworkError(err: unknown): boolean {
  const m = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    m.includes('network request failed') ||
    m.includes('failed to fetch') ||
    m.includes('timeout') ||
    m.includes('load failed')
  );
}

export function CarpoolProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const userId = session?.user?.id ?? null;

  const [groupId, setGroupId] = useState<string | null>(null);
  const [data, setData] = useState<GroupData>(EMPTY);
  const [queue, setQueue] = useState<OutboxOp[]>([]);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mirrors of state for use inside callbacks that must not re-create on every
  // render — flush() in particular is called from listeners.
  const queueRef = useRef<OutboxOp[]>([]);
  const groupIdRef = useRef<string | null>(null);
  const flushing = useRef(false);

  queueRef.current = queue;
  groupIdRef.current = groupId;

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  const persistQueue = useCallback(async (gid: string, q: OutboxOp[]) => {
    try {
      await AsyncStorage.setItem(outboxKey(gid), JSON.stringify(q));
    } catch (err) {
      console.warn('Could not save pending changes.', err);
    }
  }, []);

  const persistCache = useCallback(async (gid: string, d: GroupData) => {
    try {
      await AsyncStorage.setItem(cacheKey(gid), JSON.stringify(d));
    } catch (err) {
      console.warn('Could not cache group data.', err);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  const loadFromServer = useCallback(async (gid: string) => {
    const [group, members, trips] = await Promise.all([
      api.getGroupSettings(gid),
      api.listMembers(gid),
      api.listTrips(gid),
    ]);
    const { inviteCode, ...settings } = group;
    return { group: settings, inviteCode, members, trips } satisfies GroupData;
  }, []);

  /**
   * Send everything queued, oldest first.
   *
   * A network failure stops the drain and leaves the rest queued — retrying
   * later is the whole point. A rejected write (bad permissions, deleted group)
   * is dropped with a message, because retrying it forever would wedge the
   * queue and block every write behind it.
   */
  const flush = useCallback(async (): Promise<boolean> => {
    const gid = groupIdRef.current;
    if (!gid || flushing.current) return true;

    const pending = drainOrder(queueRef.current);
    if (pending.length === 0) return true;

    flushing.current = true;
    let allSent = true;

    try {
      for (const op of pending) {
        try {
          if (op.kind === 'saveTrip') {
            await api.saveTrip({ ...op.input, groupId: gid });
          } else if (op.kind === 'deleteTrip') {
            await api.deleteTrip(op.tripId);
          } else {
            await api.updateGroupSettings(op.groupId, op.patch);
          }

          const next = acknowledge(queueRef.current, op);
          queueRef.current = next;
          setQueue(next);
          void persistQueue(gid, next);
        } catch (err) {
          if (isNetworkError(err)) {
            allSent = false;
            setOffline(true);
            break;
          }
          // Permanently rejected — drop it rather than retry forever.
          console.warn('Dropping a change the server refused.', err);
          const next = acknowledge(queueRef.current, op);
          queueRef.current = next;
          setQueue(next);
          void persistQueue(gid, next);
          setError(friendlyError(err));
        }
      }
    } finally {
      flushing.current = false;
    }

    return allSent;
  }, [persistQueue]);

  const refresh = useCallback(async () => {
    const gid = groupIdRef.current;
    if (!gid) return;

    setSyncing(true);
    try {
      await flush();
      const fresh = await loadFromServer(gid);
      setData(fresh);
      setOffline(false);
      setError(null);
      void persistCache(gid, fresh);
    } catch (err) {
      if (isNetworkError(err)) {
        setOffline(true);
      } else {
        setError(friendlyError(err));
      }
    } finally {
      setSyncing(false);
    }
  }, [flush, loadFromServer, persistCache]);

  // Pick up the previously selected pool, its cache and its pending writes.
  useEffect(() => {
    let alive = true;

    (async () => {
      if (!userId) {
        setGroupId(null);
        setData(EMPTY);
        setQueue([]);
        setReady(true);
        return;
      }

      try {
        let gid = await AsyncStorage.getItem(SELECTED_GROUP_KEY);

        // First run on this device, or the stored pool is gone: fall back to
        // whichever pool the account belongs to.
        if (!gid) {
          const groups = await api.listMyGroups().catch(() => []);
          gid = groups[0]?.id ?? null;
          if (gid) await AsyncStorage.setItem(SELECTED_GROUP_KEY, gid);
        }

        if (!alive) return;
        setGroupId(gid);
        groupIdRef.current = gid;

        if (gid) {
          const [cached, savedQueue] = await Promise.all([
            AsyncStorage.getItem(cacheKey(gid)),
            AsyncStorage.getItem(outboxKey(gid)),
          ]);
          if (alive && cached) setData(JSON.parse(cached) as GroupData);
          if (alive && savedQueue) {
            const q = JSON.parse(savedQueue) as OutboxOp[];
            queueRef.current = q;
            setQueue(q);
          }
        }
      } catch (err) {
        console.warn('Could not restore saved carpool data.', err);
      } finally {
        if (alive) setReady(true);
      }
    })();

    return () => {
      alive = false;
    };
  }, [userId]);

  // Fetch once the group is known.
  useEffect(() => {
    if (ready && groupId) void refresh();
    // refresh is stable; re-running on groupId alone is what we want.
  }, [ready, groupId]);

  // Retry queued writes when the network comes back or the app returns to the
  // foreground — the two moments a stuck queue can start moving again.
  useEffect(() => {
    const unsubscribeNet = NetInfo.addEventListener((netState) => {
      if (netState.isConnected && queueRef.current.length > 0) void refresh();
    });

    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && groupIdRef.current) void refresh();
    });

    return () => {
      unsubscribeNet();
      appSub.remove();
    };
  }, [refresh]);

  // ---------------------------------------------------------------------------
  // Writes — applied locally first, queued, then sent
  // ---------------------------------------------------------------------------

  const queueOp = useCallback(
    async (op: OutboxOp) => {
      const gid = groupIdRef.current;
      if (!gid) return;

      const next = enqueue(queueRef.current, op);
      queueRef.current = next;
      setQueue(next);
      await persistQueue(gid, next);

      const sent = await flush();
      if (sent) await refresh();
    },
    [flush, persistQueue, refresh],
  );

  const saveTrip = useCallback(
    async (input: Omit<api.SaveTripInput, 'groupId'>) => {
      const gid = groupIdRef.current;
      if (!gid) return;

      // Optimistic: show the trip immediately. The provisional id is replaced
      // by the server's on the next refresh; the billing split does not depend
      // on it (see priceTrip).
      const existing = data.trips.find((t) => t.date === input.date && t.leg === input.leg);
      const optimistic: Trip = {
        id: existing?.id ?? `local:${input.date}:${input.leg}`,
        date: input.date,
        leg: input.leg,
        driverId: input.driverId,
        distanceKm: input.distanceKm,
        mileageKmPerL: input.mileageKmPerL,
        fuelPricePerL: input.fuelPricePerL,
        extras: input.extras,
        notes: input.notes,
        riderIds: input.riderIds,
      };

      setData((d) => ({
        ...d,
        trips: existing
          ? d.trips.map((t) => (t.id === existing.id ? optimistic : t))
          : [...d.trips, optimistic],
      }));

      await queueOp({
        kind: 'saveTrip',
        key: tripKey(input.date, input.leg),
        at: Date.now(),
        input: { ...input, groupId: gid },
      });
    },
    [data.trips, queueOp],
  );

  const deleteTrip = useCallback(
    async (trip: Trip) => {
      setData((d) => ({ ...d, trips: d.trips.filter((t) => t.id !== trip.id) }));

      // A trip that never reached the server has nothing to delete remotely —
      // dropping the queued save is the whole operation.
      if (trip.id.startsWith('local:')) {
        const gid = groupIdRef.current;
        const next = queueRef.current.filter((op) => op.key !== tripKey(trip.date, trip.leg));
        queueRef.current = next;
        setQueue(next);
        if (gid) await persistQueue(gid, next);
        return;
      }

      await queueOp({
        kind: 'deleteTrip',
        key: tripKey(trip.date, trip.leg),
        at: Date.now(),
        tripId: trip.id,
      });
    },
    [persistQueue, queueOp],
  );

  const updateGroup = useCallback(
    async (patch: Partial<GroupSettings>) => {
      const gid = groupIdRef.current;
      if (!gid) return;

      setData((d) => ({
        ...d,
        group: { ...d.group, ...patch, policy: { ...d.group.policy, ...patch.policy } },
      }));

      await queueOp({
        kind: 'updateGroup',
        key: groupKey(gid),
        at: Date.now(),
        groupId: gid,
        patch,
      });
    },
    [queueOp],
  );

  // Membership changes are rare, admin-only and need immediate feedback, so
  // they go straight to the server rather than through the offline queue.
  const setMemberRole = useCallback(
    async (uid: string, role: 'member' | 'admin') => {
      const gid = groupIdRef.current;
      if (!gid) return;
      try {
        await api.setMemberRole(gid, uid, role);
        await refresh();
      } catch (err) {
        setError(friendlyError(err));
      }
    },
    [refresh],
  );

  const removeMember = useCallback(
    async (uid: string) => {
      const gid = groupIdRef.current;
      if (!gid) return;
      try {
        await api.deactivateMember(gid, uid);
        await refresh();
      } catch (err) {
        setError(friendlyError(err));
      }
    },
    [refresh],
  );

  const selectGroup = useCallback(async (next: string | null) => {
    if (next) await AsyncStorage.setItem(SELECTED_GROUP_KEY, next);
    else await AsyncStorage.removeItem(SELECTED_GROUP_KEY);

    setData(EMPTY);
    setQueue([]);
    queueRef.current = [];
    setGroupId(next);
    groupIdRef.current = next;
  }, []);

  const value = useMemo<CarpoolValue>(() => {
    const names = new Map(data.members.map((m) => [m.id, m.name]));
    const me = data.members.find((m) => m.id === userId);

    return {
      groupId,
      data,
      currentUserId: userId,
      isGroupAdmin: me?.role === 'admin' || !!profile?.isPlatformAdmin,
      isMember: !!me,
      ready,
      syncing,
      offline,
      pendingCount: queue.length,
      error,
      selectGroup,
      refresh,
      saveTrip,
      deleteTrip,
      updateGroup,
      setMemberRole,
      removeMember,
      // Trips outlive membership, so an unknown id is expected, not a bug.
      memberName: (id: string) => names.get(id) ?? 'Former member',
    };
  }, [
    groupId, data, userId, profile?.isPlatformAdmin, ready, syncing, offline,
    queue.length, error, selectGroup, refresh, saveTrip, deleteTrip, updateGroup,
    setMemberRole, removeMember,
  ]);

  return <CarpoolContext.Provider value={value}>{children}</CarpoolContext.Provider>;
}

export function useCarpool(): CarpoolValue {
  const ctx = useContext(CarpoolContext);
  if (!ctx) throw new Error('useCarpool must be used inside a CarpoolProvider');
  return ctx;
}

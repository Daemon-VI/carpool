import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';

import type { Trip } from '../billing';
import {
  INITIAL_STATE,
  STATE_VERSION,
  type CarpoolState,
  type GroupSettings,
  type Member,
} from '../domain/types';
import { newId } from '../lib/id';

const STORAGE_KEY = 'carpool.state.v1';

type Action =
  | { type: 'hydrate'; state: CarpoolState }
  | { type: 'addMember'; name: string }
  | { type: 'renameMember'; id: string; name: string }
  | { type: 'removeMember'; id: string }
  | { type: 'setCurrentUser'; id: string | null }
  | { type: 'upsertTrip'; trip: Trip }
  | { type: 'deleteTrip'; id: string }
  | { type: 'updateGroup'; patch: Partial<GroupSettings> };

function reducer(state: CarpoolState, action: Action): CarpoolState {
  switch (action.type) {
    case 'hydrate':
      return action.state;

    case 'addMember': {
      const name = action.name.trim();
      if (!name) return state;
      const member: Member = { id: newId('m'), name };
      return {
        ...state,
        members: [...state.members, member],
        // First person added is assumed to be whoever set the group up.
        currentUserId: state.currentUserId ?? member.id,
      };
    }

    case 'renameMember':
      return {
        ...state,
        members: state.members.map((m) =>
          m.id === action.id ? { ...m, name: action.name.trim() || m.name } : m,
        ),
      };

    case 'removeMember': {
      // Trips are history — they keep referencing the removed member so past
      // bills stay reproducible. Only future trips lose them as an option.
      return {
        ...state,
        members: state.members.filter((m) => m.id !== action.id),
        currentUserId: state.currentUserId === action.id ? null : state.currentUserId,
      };
    }

    case 'setCurrentUser':
      return { ...state, currentUserId: action.id };

    case 'upsertTrip': {
      const exists = state.trips.some((t) => t.id === action.trip.id);
      return {
        ...state,
        trips: exists
          ? state.trips.map((t) => (t.id === action.trip.id ? action.trip : t))
          : [...state.trips, action.trip],
      };
    }

    case 'deleteTrip':
      return { ...state, trips: state.trips.filter((t) => t.id !== action.id) };

    case 'updateGroup':
      return { ...state, group: { ...state.group, ...action.patch } };

    default:
      return state;
  }
}

interface CarpoolContextValue {
  state: CarpoolState;
  ready: boolean;
  dispatch: React.Dispatch<Action>;
  memberName: (id: string) => string;
}

const CarpoolContext = createContext<CarpoolContextValue | null>(null);

/** Merge persisted state over defaults so a field added in a later version
 *  does not come back undefined on an existing install. */
function migrate(raw: unknown): CarpoolState {
  const parsed = raw as Partial<CarpoolState> | null;
  if (!parsed || typeof parsed !== 'object') return INITIAL_STATE;

  return {
    version: STATE_VERSION,
    group: {
      ...INITIAL_STATE.group,
      ...parsed.group,
      policy: { ...INITIAL_STATE.group.policy, ...parsed.group?.policy },
    },
    members: Array.isArray(parsed.members) ? parsed.members : [],
    trips: Array.isArray(parsed.trips) ? parsed.trips : [],
    currentUserId: parsed.currentUserId ?? null,
  };
}

export function CarpoolProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);
  const [ready, setReady] = useReducer(() => true, false);
  const hydrated = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!cancelled && raw) {
          dispatch({ type: 'hydrate', state: migrate(JSON.parse(raw)) });
        }
      } catch (err) {
        // A corrupt blob should not brick the app — fall back to defaults and
        // let the next successful write repair it.
        console.warn('Could not read saved carpool data, starting fresh.', err);
      } finally {
        if (!cancelled) {
          hydrated.current = true;
          setReady();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Skip the write that would otherwise fire with default state before the
    // saved state has loaded, which would wipe real data on every cold start.
    if (!hydrated.current) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch((err) =>
      console.warn('Could not save carpool data.', err),
    );
  }, [state]);

  const value = useMemo<CarpoolContextValue>(() => {
    const names = new Map(state.members.map((m) => [m.id, m.name]));
    return {
      state,
      ready,
      dispatch,
      // Trips outlive membership, so an unknown id is expected, not a bug.
      memberName: (id: string) => names.get(id) ?? 'Former member',
    };
  }, [state, ready]);

  return <CarpoolContext.Provider value={value}>{children}</CarpoolContext.Provider>;
}

export function useCarpool(): CarpoolContextValue {
  const ctx = useContext(CarpoolContext);
  if (!ctx) throw new Error('useCarpool must be used inside a CarpoolProvider');
  return ctx;
}

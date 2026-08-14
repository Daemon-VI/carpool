import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { Leg } from '../billing';

export type RootStackParamList = {
  Today: undefined;
  /** `tripId` present means editing an existing entry rather than adding one. */
  LogTrip: { date: string; leg: Leg; tripId?: string };
  Bill: undefined;
  Members: undefined;
  Settings: undefined;
  /** Platform-admin oversight of every pool. */
  Admin: undefined;
};

export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  T
>;

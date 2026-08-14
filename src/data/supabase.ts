import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

/**
 * The Supabase connection.
 *
 * Credentials come from EXPO_PUBLIC_* env vars, which Expo inlines at build
 * time. The anon key is designed to ship inside the app — it grants nothing on
 * its own, because every table is behind row level security. The service_role
 * key must never appear in this codebase.
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/** False when the app was built without credentials — the UI explains rather than crashing. */
export const isConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient = createClient(
  url || 'http://localhost:54321',
  anonKey || 'anon-key-missing',
  {
    auth: {
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      // Deep-link session detection is a browser concern and breaks native.
      detectSessionInUrl: Platform.OS === 'web',
      flowType: 'pkce',
    },
    global: {
      headers: { 'x-application-name': 'carpool' },
    },
  },
);

/**
 * Turn whatever Supabase threw into something worth showing a user.
 *
 * The raw messages are written for developers ("JWT expired",
 * "duplicate key value violates unique constraint"), and putting those on
 * screen in a carpool app helps nobody.
 */
export function friendlyError(err: unknown): string {
  const raw =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : ((err as { message?: string } | null)?.message ?? '');

  const m = raw.toLowerCase();

  if (!raw) return 'Something went wrong. Please try again.';
  if (m.includes('failed to fetch') || m.includes('network request failed')) {
    return 'No connection. Your change is saved on this phone and will sync when you are back online.';
  }
  if (m.includes('invalid login credentials')) return 'That email and password do not match.';
  if (m.includes('user already registered')) return 'An account with that email already exists — sign in instead.';
  if (m.includes('email not confirmed')) return 'Check your email and confirm the address first.';
  if (m.includes('password should be at least')) return 'Use a password of at least 6 characters.';
  if (m.includes('no group with that invite code')) return 'No pool matches that code. Check it and try again.';
  if (m.includes('row-level security') || m.includes('permission denied')) {
    return 'You do not have permission to do that.';
  }
  if (m.includes('duplicate key')) return 'That entry already exists.';
  if (m.includes('jwt') || m.includes('token')) return 'Your session expired. Please sign in again.';

  return raw;
}

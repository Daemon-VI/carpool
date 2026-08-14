import type { Session } from '@supabase/supabase-js';
import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getMyProfile, type Profile } from '../data/api';
import { supabase } from '../data/supabase';

interface AuthValue {
  session: Session | null;
  profile: Profile | null;
  /** True until the stored session has been read from disk. */
  loading: boolean;
  /**
   * The user arrived through a password-reset link and owes us a new password
   * before they can do anything else. Supabase signs them in to do it, so
   * without this flag they would land on the app with the old password intact.
   */
  passwordRecovery: boolean;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  reloadProfile(): Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    let alive = true;

    // Restore whatever session is on disk before deciding what to render, so a
    // signed-in user does not see the login screen flash on every cold start.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (alive) setSession(data.session);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    // Fires on sign in, sign out, and every token refresh. Without this the app
    // keeps a stale session object after the refresh token rotates.
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!alive) return;
      setSession(next);

      // Clicking a reset link signs the user in with a recovery session. Unless
      // we intercept it they land straight in the app, still on the old
      // password, wondering whether the reset worked.
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'SIGNED_OUT') setPasswordRecovery(false);
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // The profile carries the display name and the platform-admin flag, neither
  // of which lives on the auth session.
  useEffect(() => {
    let alive = true;
    if (!session) {
      setProfile(null);
      return;
    }
    getMyProfile()
      .then((p) => {
        if (alive) setProfile(p);
      })
      .catch((err) => {
        console.warn('Could not load profile.', err);
      });
    return () => {
      alive = false;
    };
  }, [session?.user?.id]);

  const value = useMemo<AuthValue>(
    () => ({
      session,
      profile,
      loading,
      passwordRecovery,

      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (error) throw error;
      },

      async signUp(email, password, name) {
        const { error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          // Read by the handle_new_user trigger to seed profiles.name.
          options: { data: { name: name.trim() } },
        });
        if (error) throw error;
      },

      async signOut() {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
        setProfile(null);
      },

      async sendPasswordReset(email) {
        // The link has to come back to this app. On web that is wherever it is
        // hosted; on a native build there is no URL to return to, so Supabase
        // falls back to the project's configured Site URL.
        const redirectTo =
          typeof window !== 'undefined' && window.location ? window.location.origin : undefined;

        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          redirectTo ? { redirectTo } : undefined,
        );
        if (error) throw error;
      },

      async updatePassword(password) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPasswordRecovery(false);

        // Strip the recovery tokens out of the address bar so a refresh — or a
        // shared link — does not drop the next person back into this flow.
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState(null, '', window.location.pathname);
        }
      },

      async reloadProfile() {
        setProfile(await getMyProfile());
      },
    }),
    [session, profile, loading, passwordRecovery],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider');
  return ctx;
}

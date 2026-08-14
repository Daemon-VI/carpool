import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { friendlyError, isConfigured } from '../data/supabase';
import { Body, Button, Card, Field, LinkButton, Screen, Title } from '../ui/components';
import { spacing, usePalette } from '../ui/theme';

type Mode = 'signIn' | 'signUp' | 'reset';

export default function SignInScreen() {
  const p = usePalette();
  const { signIn, signUp, sendPasswordReset } = useAuth();

  const [mode, setMode] = useState<Mode>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isConfigured) {
    return (
      <Screen>
        <Card>
          <Title>Not connected</Title>
          <Body muted>
            This build has no server credentials, so accounts cannot work. Set
            EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in a .env file and restart —
            see README.md.
          </Body>
        </Card>
      </Screen>
    );
  }

  const canSubmit =
    email.trim().length > 3 &&
    (mode === 'reset' || password.length >= 6) &&
    (mode !== 'signUp' || name.trim().length > 0);

  async function submit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signIn') {
        await signIn(email, password);
      } else if (mode === 'signUp') {
        await signUp(email, password, name);
        // Depending on the project's email-confirmation setting the user is
        // either signed in already or waiting on an email. Say so either way
        // rather than leaving them on a screen that looks like it did nothing.
        setNotice('Account created. If your project requires email confirmation, check your inbox before signing in.');
        setMode('signIn');
      } else {
        await sendPasswordReset(email);
        setNotice('If that address has an account, a reset link is on its way.');
        setMode('signIn');
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'signIn' ? 'Sign in' : mode === 'signUp' ? 'Create an account' : 'Reset password';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={{ paddingVertical: spacing.xl, gap: spacing.xs }}>
          <Title style={{ fontSize: 28 }}>Carpool</Title>
          <Body muted>Share the ride, split the fuel, settle up once a month.</Body>
        </View>

        <Card>
          <Title style={{ fontSize: 18 }}>{title}</Title>

          {mode === 'signUp' ? (
            <Field label="Your name" value={name} onChangeText={setName} placeholder="Asha" />
          ) : null}

          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email"
          />

          {mode !== 'reset' ? (
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="At least 6 characters"
              secureTextEntry
            />
          ) : null}

          {error ? <Body style={{ color: p.negative }}>{error}</Body> : null}
          {notice ? <Body style={{ color: p.positive }}>{notice}</Body> : null}

          <Button
            label={busy ? 'Please wait…' : title}
            onPress={submit}
            disabled={!canSubmit || busy}
          />
        </Card>

        <Card style={{ gap: spacing.md }}>
          {mode !== 'signIn' ? (
            <LinkButton label="I already have an account" onPress={() => { setMode('signIn'); setError(null); }} />
          ) : null}
          {mode !== 'signUp' ? (
            <LinkButton label="Create a new account" onPress={() => { setMode('signUp'); setError(null); }} />
          ) : null}
          {mode !== 'reset' ? (
            <LinkButton label="I forgot my password" onPress={() => { setMode('reset'); setError(null); }} />
          ) : null}
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

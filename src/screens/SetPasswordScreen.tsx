import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../data/supabase';
import { Body, Button, Card, Field, LinkButton, Screen, Title } from '../ui/components';
import { spacing, usePalette } from '../ui/theme';

/**
 * Shown after arriving through a password-reset link.
 *
 * Supabase signs the user in to let them do this, so this screen sits in front
 * of the whole app: without it they would land on their trips still holding the
 * old password, with no sign the reset had worked.
 */
export default function SetPasswordScreen() {
  const p = usePalette();
  const { updatePassword, signOut } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tooShort = password.length > 0 && password.length < 6;
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit = password.length >= 6 && password === confirm && !busy;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={{ paddingVertical: spacing.xl, gap: spacing.xs }}>
          <Title style={{ fontSize: 24 }}>Choose a new password</Title>
          <Body muted>You followed a reset link. Set a password and you are back in.</Body>
        </View>

        <Card>
          <Field
            label="New password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            secureTextEntry
            autoFocus
          />
          <Field
            label="Type it again"
            value={confirm}
            onChangeText={setConfirm}
            placeholder="Repeat the password"
            secureTextEntry
          />

          {tooShort ? <Body style={{ color: p.warning }}>Use at least 6 characters.</Body> : null}
          {mismatch ? <Body style={{ color: p.warning }}>Those two do not match.</Body> : null}
          {error ? <Body style={{ color: p.negative }}>{error}</Body> : null}

          <Button label={busy ? 'Saving…' : 'Save and continue'} onPress={submit} disabled={!canSubmit} />
        </Card>

        <Card>
          <Body muted>
            Did not mean to reset anything? Signing out leaves your old password unchanged.
          </Body>
          <LinkButton label="Sign out instead" onPress={signOut} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

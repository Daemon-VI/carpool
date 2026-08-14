import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import * as api from '../data/api';
import { friendlyError } from '../data/supabase';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Button, Card, Divider, Field, LinkButton, Row, Screen, SectionTitle, Title } from '../ui/components';
import { spacing, usePalette } from '../ui/theme';

/**
 * Shown when the signed-in account belongs to no pool yet — the step between
 * having an account and having something to log trips against.
 */
export default function GroupGateScreen() {
  const p = usePalette();
  const { profile, signOut } = useAuth();
  const { selectGroup } = useCarpool();

  const [mode, setMode] = useState<'choose' | 'create' | 'join'>('choose');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<api.GroupSummary[]>([]);
  const [allPools, setAllPools] = useState<api.AdminGroupRow[]>([]);

  // The account may already be in a pool joined from another device.
  useEffect(() => {
    api.listMyGroups().then(setExisting).catch(() => setExisting([]));
  }, []);

  // A platform admin may belong to no pool at all — an ops-only account. Without
  // this they would be stranded on this screen with no route to the pools they
  // are supposed to be overseeing.
  useEffect(() => {
    if (!profile?.isPlatformAdmin) return;
    api.adminGroupOverview().then(setAllPools).catch(() => setAllPools([]));
  }, [profile?.isPlatformAdmin]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const id = await api.createGroup(name.trim());
      await selectGroup(id);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const id = await api.joinGroupByCode(code);
      await selectGroup(id);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ paddingVertical: spacing.lg, gap: spacing.xs }}>
        <Title style={{ fontSize: 24 }}>Hello{profile?.name ? `, ${profile.name}` : ''}</Title>
        <Body muted>You are not in a carpool yet.</Body>
      </View>

      {existing.length > 0 ? (
        <>
          <SectionTitle>Your pools</SectionTitle>
          <Card>
            {existing.map((g, i) => (
              <View key={g.id} style={{ gap: spacing.sm }}>
                {i > 0 ? <Divider /> : null}
                <Row left={g.name} right={g.isAdmin ? 'admin' : 'member'} emphasis />
                <Button label={`Open ${g.name}`} onPress={() => selectGroup(g.id)} kind="secondary" />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {mode === 'choose' ? (
        <Card style={{ gap: spacing.lg }}>
          <Body muted>
            One person sets the pool up and shares its invite code. Everyone else joins with that
            code, so you are all looking at the same trips and the same bill.
          </Body>
          <Button label="Start a new pool" onPress={() => setMode('create')} />
          <Button label="Join with an invite code" onPress={() => setMode('join')} kind="secondary" />
        </Card>
      ) : null}

      {mode === 'create' ? (
        <Card>
          <Title style={{ fontSize: 17 }}>Start a new pool</Title>
          <Field label="Pool name" value={name} onChangeText={setName} placeholder="Office Pool" autoFocus />
          {error ? <Body style={{ color: p.negative }}>{error}</Body> : null}
          <Button label={busy ? 'Creating…' : 'Create'} onPress={create} disabled={!name.trim() || busy} />
          <LinkButton label="Back" onPress={() => { setMode('choose'); setError(null); }} />
        </Card>
      ) : null}

      {mode === 'join' ? (
        <Card>
          <Title style={{ fontSize: 17 }}>Join a pool</Title>
          <Field
            label="Invite code"
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            placeholder="A1B2C3"
            autoFocus
          />
          {error ? <Body style={{ color: p.negative }}>{error}</Body> : null}
          <Button label={busy ? 'Joining…' : 'Join'} onPress={join} disabled={code.trim().length < 4 || busy} />
          <LinkButton label="Back" onPress={() => { setMode('choose'); setError(null); }} />
        </Card>
      ) : null}

      {profile?.isPlatformAdmin && allPools.length > 0 ? (
        <>
          <SectionTitle hint="You are a platform admin. Opening one lets you correct its trips.">
            Every pool
          </SectionTitle>
          <Card>
            {allPools.map((g, i) => {
              const alreadyMine = existing.some((e) => e.id === g.groupId);
              return (
                <View key={g.groupId} style={{ gap: spacing.sm }}>
                  {i > 0 ? <Divider /> : null}
                  <Row
                    left={g.groupName}
                    right={`${g.memberCount} people · ${g.tripCount} trips`}
                    emphasis
                  />
                  <Button
                    label={alreadyMine ? `Open ${g.groupName}` : `Manage ${g.groupName}`}
                    kind="secondary"
                    onPress={() => selectGroup(g.groupId)}
                  />
                </View>
              );
            })}
          </Card>
        </>
      ) : null}

      <Card>
        <LinkButton label="Sign out" onPress={signOut} />
      </Card>
    </Screen>
  );
}

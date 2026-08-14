import React, { useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { confirmDestructive } from '../lib/confirm';
import { shareText } from '../lib/share';
import { useCarpool } from '../store/CarpoolProvider';
import {
  Body,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  LinkButton,
  Row,
  Screen,
  SectionTitle,
  Title,
} from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

export default function MembersScreen(_props: ScreenProps<'Members'>) {
  const p = usePalette();
  const { signOut, profile } = useAuth();
  const { data, currentUserId, isGroupAdmin, setMemberRole, removeMember, selectGroup } = useCarpool();
  const [shared, setShared] = useState<string | null>(null);

  const { members, inviteCode, group, trips } = data;

  async function shareInvite() {
    const result = await shareText(
      `Join our carpool "${group.name}" — open the Carpool app, tap "Join with an invite code" and enter:\n\n${inviteCode}`,
    );
    setShared(result === 'copied' ? 'Invite copied to the clipboard.' : null);
  }

  function remove(id: string, name: string) {
    const involved = trips.filter((t) => t.driverId === id || t.riderIds.includes(id)).length;
    confirmDestructive({
      title: `Remove ${name}?`,
      message:
        involved > 0
          ? `They stay on the ${involved} trip${involved === 1 ? '' : 's'} already logged, so past bills do not change. They just will not appear on new ones.`
          : 'They have no trips yet, so nothing else changes.',
      cancelLabel: 'Keep',
      confirmLabel: 'Remove',
      onConfirm: () => removeMember(id),
    });
  }

  return (
    <Screen>
      <SyncBanner />

      <SectionTitle hint="Anyone with this code can join the pool and see its bills.">
        Invite code
      </SectionTitle>
      <Card>
        <Title style={{ fontSize: 32, letterSpacing: 6, textAlign: 'center' }}>
          {inviteCode || '······'}
        </Title>
        <Button label="Share the invite" onPress={shareInvite} />
        {shared ? <Body muted style={{ textAlign: 'center' }}>{shared}</Body> : null}
      </Card>

      <SectionTitle>People</SectionTitle>

      {members.length === 0 ? (
        <Card>
          <EmptyState title="Nobody here yet" body="Share the invite code above to get the pool started." />
        </Card>
      ) : (
        <Card>
          {members.map((m, i) => (
            <View key={m.id} style={{ gap: spacing.sm }}>
              {i > 0 ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <Title style={{ fontSize: 15 }}>
                    {m.name}
                    {m.id === currentUserId ? '  (you)' : ''}
                  </Title>
                  <Body muted>{m.role === 'admin' ? 'Admin — can change rates and rules' : 'Member'}</Body>
                </View>
                {isGroupAdmin && m.id !== currentUserId ? (
                  <Chip
                    label={m.role === 'admin' ? 'Admin' : 'Make admin'}
                    selected={m.role === 'admin'}
                    onPress={() => setMemberRole(m.id, m.role === 'admin' ? 'member' : 'admin')}
                  />
                ) : null}
              </View>
              {isGroupAdmin && m.id !== currentUserId ? (
                <LinkButton label={`Remove ${m.name}`} onPress={() => remove(m.id, m.name)} />
              ) : null}
            </View>
          ))}
        </Card>
      )}

      {!isGroupAdmin ? (
        <Card>
          <Body muted>
            Only an admin can change who is in the pool or how costs are split. Anyone can log a
            drive.
          </Body>
        </Card>
      ) : null}

      <SectionTitle>Account</SectionTitle>
      <Card style={{ gap: spacing.lg }}>
        <Row left="Signed in as" right={profile?.name ?? '—'} />
        {profile?.isPlatformAdmin ? <Row left="Platform admin" right="yes" /> : null}
        <Divider />
        <LinkButton label="Switch to a different pool" onPress={() => selectGroup(null)} />
        <Divider />
        <LinkButton label="Sign out" onPress={signOut} />
      </Card>
    </Screen>
  );
}

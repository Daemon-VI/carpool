import React, { useState } from 'react';
import { View } from 'react-native';

import { confirmDestructive } from '../lib/confirm';
import { useCarpool } from '../store/CarpoolProvider';
import {
  Body,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  Field,
  LinkButton,
  Screen,
  SectionTitle,
  Title,
} from '../ui/components';
import { spacing } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

export default function MembersScreen(_props: ScreenProps<'Members'>) {
  const { state, dispatch } = useCarpool();
  const [name, setName] = useState('');

  const { members, currentUserId, trips } = state;

  function add() {
    const trimmed = name.trim();
    if (!trimmed) return;
    dispatch({ type: 'addMember', name: trimmed });
    setName('');
  }

  function remove(id: string, memberName: string) {
    const involved = trips.filter((t) => t.driverId === id || t.riderIds.includes(id)).length;
    confirmDestructive({
      title: `Remove ${memberName}?`,
      message:
        involved > 0
          ? `They stay on the ${involved} trip${involved === 1 ? '' : 's'} already logged, so past bills do not change. They just will not appear on new ones.`
          : 'They have no trips yet, so nothing else changes.',
      cancelLabel: 'Keep',
      confirmLabel: 'Remove',
      onConfirm: () => dispatch({ type: 'removeMember', id }),
    });
  }

  return (
    <Screen>
      <SectionTitle hint="Everyone who shares the ride, including the drivers.">People</SectionTitle>

      {members.length === 0 ? (
        <Card>
          <EmptyState title="No one yet" body="Add the people in your pool to start logging drives." />
        </Card>
      ) : (
        <Card>
          {members.map((m, i) => (
            <View key={m.id} style={{ gap: spacing.sm }}>
              {i > 0 ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Title style={{ fontSize: 15, flex: 1 }}>{m.name}</Title>
                <Chip
                  label={m.id === currentUserId ? 'You' : 'This is me'}
                  selected={m.id === currentUserId}
                  onPress={() => dispatch({ type: 'setCurrentUser', id: m.id })}
                />
              </View>
              <LinkButton label={`Remove ${m.name}`} onPress={() => remove(m.id, m.name)} />
            </View>
          ))}
        </Card>
      )}

      <SectionTitle>Add someone</SectionTitle>
      <Card>
        <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Bhavya" />
        <Button label="Add to the pool" onPress={add} disabled={!name.trim()} />
      </Card>

      {!currentUserId && members.length > 0 ? (
        <Card>
          <Body muted>
            Tap “This is me” next to your own name. The app uses it to show what you personally owe or
            get back.
          </Body>
        </Card>
      ) : null}
    </Screen>
  );
}

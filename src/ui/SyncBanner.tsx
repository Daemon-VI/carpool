import React from 'react';
import { View } from 'react-native';

import { useCarpool } from '../store/CarpoolProvider';
import { Body, LinkButton } from './components';
import { radius, spacing, usePalette } from './theme';

function Strip({ tone, children }: { tone: string; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View
      style={{
        backgroundColor: p.surfaceAlt,
        borderRadius: radius.md,
        borderLeftWidth: 3,
        borderLeftColor: tone,
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.lg,
        gap: spacing.xs,
      }}
    >
      {children}
    </View>
  );
}

/**
 * Warns a platform admin that they are inside somebody else's pool.
 *
 * Without it every screen looks identical to your own carpool, and deleting the
 * wrong month is a silent, easy mistake.
 */
function AdminModeStrip() {
  const p = usePalette();
  const { isMember, groupId, data, selectGroup } = useCarpool();

  if (isMember || !groupId) return null;

  return (
    <Strip tone={p.warning}>
      <Body style={{ color: p.warning }}>
        Admin mode — you are editing “{data.group.name}”, which you are not a member of. Changes
        affect their bill.
      </Body>
      <LinkButton label="Leave and pick another pool" onPress={() => selectGroup(null)} />
    </Strip>
  );
}

/**
 * Tells the user whether what they are looking at has reached the server.
 *
 * Silent when everything is synced. A carpool bill is about money between
 * colleagues, so "did my trip actually save?" needs an answer on screen rather
 * than a guess.
 */
function SyncStrip() {
  const p = usePalette();
  const { offline, pendingCount, syncing, error } = useCarpool();

  if (!offline && pendingCount === 0 && !error) return null;

  const [tone, message] = error
    ? [p.negative, error]
    : offline
      ? [
          p.warning,
          pendingCount > 0
            ? `Offline — ${pendingCount} change${pendingCount === 1 ? '' : 's'} saved here, waiting to sync.`
            : 'Offline — showing the last data this phone downloaded.',
        ]
      : [p.accent, syncing ? 'Syncing…' : `${pendingCount} change${pendingCount === 1 ? '' : 's'} waiting to sync.`];

  return (
    <Strip tone={tone}>
      <Body style={{ color: tone }}>{message}</Body>
    </Strip>
  );
}

export function SyncBanner() {
  return (
    <>
      <AdminModeStrip />
      <SyncStrip />
    </>
  );
}

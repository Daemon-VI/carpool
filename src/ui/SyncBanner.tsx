import React from 'react';
import { View } from 'react-native';

import { useCarpool } from '../store/CarpoolProvider';
import { Body } from './components';
import { radius, spacing, usePalette } from './theme';

/**
 * Tells the user whether what they are looking at has reached the server.
 *
 * Silent when everything is synced. A carpool bill is about money between
 * colleagues, so "did my trip actually save?" needs an answer on screen rather
 * than a guess.
 */
export function SyncBanner() {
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
    <View
      style={{
        backgroundColor: p.surfaceAlt,
        borderRadius: radius.md,
        borderLeftWidth: 3,
        borderLeftColor: tone,
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.lg,
      }}
    >
      <Body style={{ color: tone }}>{message}</Body>
    </View>
  );
}

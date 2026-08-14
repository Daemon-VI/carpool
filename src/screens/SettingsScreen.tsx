import React from 'react';
import { Alert, View } from 'react-native';

import type { BillingPolicy } from '../billing';
import type { GroupSettings } from '../domain/types';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Button, Card, Chip, Field, Screen, SectionTitle, Toggle } from '../ui/components';
import { spacing } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];

export default function SettingsScreen(_props: ScreenProps<'Settings'>) {
  const { state, dispatch } = useCarpool();
  const { group, trips } = state;
  const { policy } = group;

  const setGroup = (patch: Partial<GroupSettings>) => dispatch({ type: 'updateGroup', patch });

  const setPolicy = (patch: Partial<BillingPolicy>) =>
    dispatch({ type: 'updateGroup', patch: { policy: { ...policy, ...patch } } });

  /** Keep the last valid value if the field is mid-edit and unparseable. */
  const numeric = (raw: string, fallback: number) => {
    const v = Number(raw.replace(',', '.'));
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };

  function clearTrips() {
    Alert.alert(
      'Delete every logged trip?',
      `This removes all ${trips.length} trips and every past bill with them. People and rates are kept. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: () => trips.forEach((t) => dispatch({ type: 'deleteTrip', id: t.id })),
        },
      ],
    );
  }

  return (
    <Screen>
      <SectionTitle>Group</SectionTitle>
      <Card>
        <Field label="Group name" value={group.name} onChangeText={(v) => setGroup({ name: v })} />
        <View style={{ gap: spacing.sm }}>
          <Body muted>Currency</Body>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {CURRENCIES.map((c) => (
              <Chip key={c} label={c} selected={policy.currency === c} onPress={() => setPolicy({ currency: c })} />
            ))}
          </View>
        </View>
      </Card>

      <SectionTitle hint="Prefilled onto every new trip so daily logging stays a few taps.">
        Default rates
      </SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Field
            label="Distance per leg"
            value={String(group.defaultDistanceKm)}
            onChangeText={(v) => setGroup({ defaultDistanceKm: numeric(v, group.defaultDistanceKm) })}
            keyboardType="decimal-pad"
            suffix="km"
          />
          <Field
            label="Mileage"
            value={String(group.defaultMileageKmPerL)}
            onChangeText={(v) => setGroup({ defaultMileageKmPerL: numeric(v, group.defaultMileageKmPerL) })}
            keyboardType="decimal-pad"
            suffix="km/L"
          />
        </View>
        <Field
          label="Fuel price"
          value={String(group.defaultFuelPricePerL)}
          onChangeText={(v) => setGroup({ defaultFuelPricePerL: numeric(v, group.defaultFuelPricePerL) })}
          keyboardType="decimal-pad"
          suffix="per litre"
        />
      </Card>

      <SectionTitle hint="Changing these re-prices every bill, including past months.">
        Splitting rules
      </SectionTitle>
      <Card>
        <Toggle
          label="Driver pays a share too"
          hint={
            policy.driverPaysShare
              ? 'Everyone in the car splits equally, driver included. With drivers rotating, this evens itself out over a month.'
              : 'Passengers cover the whole cost. Driving counts as the driver’s contribution instead of money.'
          }
          value={policy.driverPaysShare}
          onChange={(v) => setPolicy({ driverPaysShare: v })}
        />
      </Card>
      <Card>
        <Field
          label="Wear & tear multiplier"
          value={String(policy.wearMultiplier)}
          onChangeText={(v) => setPolicy({ wearMultiplier: numeric(v, policy.wearMultiplier) })}
          keyboardType="decimal-pad"
          suffix="×"
        />
        <Body muted>
          1.0 charges fuel only. Raise it to about 1.2 if the pool agreed to cover tyres, servicing and
          depreciation as well. Tolls and parking are always passed through at cost.
        </Body>
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <Body muted>
          Everything is stored on this phone. Trips are kept exactly as logged, so a bill you shared last
          month can always be reproduced.
        </Body>
        <Button label="Delete all trips" kind="danger" onPress={clearTrips} />
      </Card>
    </Screen>
  );
}

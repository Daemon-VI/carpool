import React from 'react';
import { View } from 'react-native';

import type { BillingPolicy } from '../billing';
import type { GroupSettings } from '../domain/types';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Card, Chip, Field, Row, Screen, SectionTitle, Toggle } from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { spacing } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];

export default function SettingsScreen(_props: ScreenProps<'Settings'>) {
  const { data, isGroupAdmin, updateGroup } = useCarpool();
  const { group } = data;
  const { policy } = group;

  const setGroup = (patch: Partial<GroupSettings>) => updateGroup(patch);
  const setPolicy = (patch: Partial<BillingPolicy>) => updateGroup({ policy: { ...policy, ...patch } });

  /** Keep the last valid value if the field is mid-edit and unparseable. */
  const numeric = (raw: string, fallback: number) => {
    const v = Number(raw.replace(',', '.'));
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };

  // These settings re-price every bill in the pool, for everybody. Letting any
  // member change them turns a shared ledger into an argument.
  const editable = isGroupAdmin;

  return (
    <Screen>
      <SyncBanner />

      {!editable ? (
        <Card>
          <Body muted>
            Only an admin can change these. They are shown here so you can see exactly how your
            share is worked out.
          </Body>
        </Card>
      ) : null}

      <SectionTitle>Group</SectionTitle>
      <Card>
        <Field
          label="Group name"
          value={group.name}
          onChangeText={(v) => setGroup({ name: v })}
          editable={editable}
        />
        <View style={{ gap: spacing.sm }}>
          <Body muted>Currency</Body>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {CURRENCIES.map((c) => (
              <Chip
                key={c}
                label={c}
                selected={policy.currency === c}
                onPress={() => editable && setPolicy({ currency: c })}
              />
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
            editable={editable}
          />
          <Field
            label="Mileage"
            value={String(group.defaultMileageKmPerL)}
            onChangeText={(v) => setGroup({ defaultMileageKmPerL: numeric(v, group.defaultMileageKmPerL) })}
            keyboardType="decimal-pad"
            suffix="km/L"
            editable={editable}
          />
        </View>
        <Field
          label="Fuel price"
          value={String(group.defaultFuelPricePerL)}
          onChangeText={(v) => setGroup({ defaultFuelPricePerL: numeric(v, group.defaultFuelPricePerL) })}
          keyboardType="decimal-pad"
          suffix="per litre"
          editable={editable}
        />
        <Body muted>
          Changing these only affects trips logged from now on. Every trip keeps the rates it was
          saved with, so a fuel price change never rewrites a bill anyone has already paid.
        </Body>
      </Card>

      <SectionTitle hint="These re-price every bill, including past months.">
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
          onChange={(v) => editable && setPolicy({ driverPaysShare: v })}
        />
      </Card>
      <Card>
        <Field
          label="Wear & tear multiplier"
          value={String(policy.wearMultiplier)}
          onChangeText={(v) => setPolicy({ wearMultiplier: numeric(v, policy.wearMultiplier) })}
          keyboardType="decimal-pad"
          suffix="×"
          editable={editable}
        />
        <Body muted>
          1.0 charges fuel only. Raise it to about 1.2 if the pool agreed to cover tyres, servicing
          and depreciation as well. Tolls and parking are always passed through at cost.
        </Body>
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <Row left="Trips logged" right={String(data.trips.length)} />
        <Row left="People" right={String(data.members.length)} />
        <Body muted>
          Trips live on the server so everyone sees the same bill, and are cached on this phone so
          the app still works with no signal. Delete a trip you logged by mistake from its own
          screen — there is deliberately no way to wipe the whole pool's history from here.
        </Body>
      </Card>
    </Screen>
  );
}

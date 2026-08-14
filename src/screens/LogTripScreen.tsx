import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { formatMoney, priceTrip, type Trip } from '../billing';
import { confirmDestructive } from '../lib/confirm';
import { formatDayLabel } from '../lib/date';
import { useCarpool } from '../store/CarpoolProvider';
import {
  Body,
  Button,
  Card,
  Chip,
  Divider,
  Field,
  Row,
  Screen,
  SectionTitle,
  Title,
} from '../ui/components';
import { spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

const num = (s: string) => {
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
};

export default function LogTripScreen({ route, navigation }: ScreenProps<'LogTrip'>) {
  const p = usePalette();
  const { data, currentUserId, saveTrip, deleteTrip } = useCarpool();
  const { date, leg } = route.params;
  const { group, members, trips } = data;

  const existing = trips.find((t) => t.date === date && t.leg === leg);

  // Default the driver to you — unless you are not in this pool at all, which
  // is the case for a platform admin fixing someone else's month. Defaulting to
  // them there would log a trip driven by a non-member and quietly corrupt the
  // bill.
  const iAmInThisPool = members.some((m) => m.id === currentUserId);
  const defaultDriver = (iAmInThisPool ? currentUserId : members[0]?.id) ?? '';

  const [driverId, setDriverId] = useState(existing?.driverId ?? defaultDriver);
  const [riderIds, setRiderIds] = useState<string[]>(
    existing?.riderIds ??
      // Assume a full car: it is faster to untick the one person who took the
      // bus than to tick the four who did not.
      members.filter((m) => m.id !== defaultDriver).map((m) => m.id),
  );
  const [distance, setDistance] = useState(String(existing?.distanceKm ?? group.defaultDistanceKm));
  const [mileage, setMileage] = useState(String(existing?.mileageKmPerL ?? group.defaultMileageKmPerL));
  const [price, setPrice] = useState(String(existing?.fuelPricePerL ?? group.defaultFuelPricePerL));
  const [extras, setExtras] = useState(existing?.extras ? String(existing.extras) : '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [busy, setBusy] = useState(false);

  const currency = group.policy.currency;

  function chooseDriver(id: string) {
    setDriverId(id);
    // Nobody is both driver and passenger; the engine guards against it too,
    // but the list should not show a contradiction.
    setRiderIds((prev) => prev.filter((r) => r !== id));
  }

  function toggleRider(id: string) {
    setRiderIds((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]));
  }

  const draft: Trip | null = useMemo(() => {
    const d = num(distance);
    const m = num(mileage);
    const f = num(price);
    const e = extras.trim() ? num(extras) : 0;
    if (!driverId || !(d > 0) || !(m > 0) || !(f >= 0) || !(e >= 0)) return null;

    return {
      id: existing?.id ?? 'preview',
      date,
      leg,
      driverId,
      distanceKm: d,
      mileageKmPerL: m,
      fuelPricePerL: f,
      riderIds,
      extras: e || undefined,
      notes: notes.trim() || undefined,
    };
  }, [driverId, riderIds, distance, mileage, price, extras, notes, date, leg, existing?.id]);

  const preview = useMemo(() => {
    if (!draft) return null;
    try {
      return priceTrip(draft, group.policy);
    } catch {
      return null;
    }
  }, [draft, group.policy]);

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await saveTrip({
        date,
        leg,
        driverId: draft.driverId,
        distanceKm: draft.distanceKm,
        mileageKmPerL: draft.mileageKmPerL,
        fuelPricePerL: draft.fuelPricePerL,
        extras: draft.extras,
        notes: draft.notes,
        riderIds: draft.riderIds,
      });
      navigation.goBack();
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    if (!existing) return;
    confirmDestructive({
      title: 'Delete this trip?',
      message: 'It will be removed from this month’s bill for everyone in the pool.',
      cancelLabel: 'Keep',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        await deleteTrip(existing);
        navigation.goBack();
      },
    });
  }

  return (
    <Screen>
      <Card>
        <Title style={{ fontSize: 16 }}>
          {leg === 'morning' ? 'Morning' : 'Evening'} · {formatDayLabel(date)}
        </Title>
        <Body muted>
          The driver pays for fuel now and gets it back in the monthly settlement.
        </Body>
      </Card>

      <SectionTitle>Who drove</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {members.map((m) => (
          <Chip key={m.id} label={m.name} selected={m.id === driverId} onPress={() => chooseDriver(m.id)} />
        ))}
      </View>

      <SectionTitle hint="Tap to remove anyone who did not ride.">Who was in the car</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {members
          .filter((m) => m.id !== driverId)
          .map((m) => (
            <Chip
              key={m.id}
              label={m.name}
              selected={riderIds.includes(m.id)}
              onPress={() => toggleRider(m.id)}
              tone="neutral"
            />
          ))}
        {members.length <= 1 ? <Body muted>Nobody else has joined this pool yet.</Body> : null}
      </View>

      <SectionTitle>The numbers</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Field label="Distance" value={distance} onChangeText={setDistance} keyboardType="decimal-pad" suffix="km" />
          <Field label="Mileage" value={mileage} onChangeText={setMileage} keyboardType="decimal-pad" suffix="km/L" />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Field label="Fuel price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" suffix="/L" />
          <Field
            label="Tolls / parking"
            value={extras}
            onChangeText={setExtras}
            keyboardType="decimal-pad"
            placeholder="0"
          />
        </View>
        <Field label="Note (optional)" value={notes} onChangeText={setNotes} placeholder="Detour to airport" />
      </Card>

      <Card>
        {preview ? (
          <>
            <Row left="Fuel used" right={`${preview.litres.toFixed(2)} L`} />
            <Row left="Fuel cost" right={formatMoney(preview.fuelCost, currency)} />
            {preview.extras > 0 ? <Row left="Tolls / parking" right={formatMoney(preview.extras, currency)} /> : null}
            <Divider />
            <Row left="Trip total" right={formatMoney(preview.totalCost, currency)} emphasis />
            {preview.billable ? (
              <Row
                left={`Split ${preview.occupantIds.length} way${preview.occupantIds.length === 1 ? '' : 's'}`}
                right={`${formatMoney(preview.shares[0], currency)} each`}
                emphasis
              />
            ) : (
              <Body style={{ color: p.warning }}>
                Nobody is being charged — under your current rules the driver covers this trip alone.
              </Body>
            )}
          </>
        ) : (
          <Body style={{ color: p.warning }}>
            Fill in a driver, distance, mileage and fuel price to see the split.
          </Body>
        )}
      </Card>

      <Button
        label={busy ? 'Saving…' : existing ? 'Save changes' : 'Save trip'}
        onPress={save}
        disabled={!preview || busy}
      />
      {existing ? <Button label="Delete trip" kind="danger" onPress={remove} /> : null}
      <Button label="Cancel" kind="secondary" onPress={() => navigation.goBack()} />
    </Screen>
  );
}

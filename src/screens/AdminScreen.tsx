import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { buildMonthlyBill, formatMoney, type Leg, type Trip } from '../billing';
import * as api from '../data/api';
import { friendlyError } from '../data/supabase';
import { addMonths, currentPeriod, formatDayLabel, formatPeriodLabel } from '../lib/date';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Button, Card, Divider, EmptyState, Row, Screen, SectionTitle, Title } from '../ui/components';
import { radius, spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

/**
 * Platform-admin oversight: every pool in the deployment, and the money inside
 * any one of them.
 *
 * Editing works by switching the whole app into the chosen pool rather than
 * duplicating a trip editor here. The normal screens already handle logging,
 * correcting and deleting, and the database grants a platform admin the same
 * rights in any pool — so a second code path would be more surface area for no
 * extra capability. `SyncBanner` shows a standing warning while you are inside
 * someone else's pool.
 */
export default function AdminScreen({ navigation }: ScreenProps<'Admin'>) {
  const p = usePalette();
  const { selectGroup } = useCarpool();

  const [rows, setRows] = useState<api.AdminGroupRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<api.AdminGroupRow | null>(null);
  const [period, setPeriod] = useState(currentPeriod());
  const [detail, setDetail] = useState<{ trips: Trip[]; members: api.GroupMember[] } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    api
      .adminGroupOverview()
      .then(setRows)
      .catch((err) => {
        setError(friendlyError(err));
        setRows([]);
      });
  }, []);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let alive = true;
    setLoadingDetail(true);
    Promise.all([api.listTrips(selected.groupId), api.listMembers(selected.groupId)])
      .then(([trips, members]) => {
        if (alive) setDetail({ trips, members });
      })
      .catch((err) => {
        if (alive) setError(friendlyError(err));
      })
      .finally(() => {
        if (alive) setLoadingDetail(false);
      });
    return () => {
      alive = false;
    };
  }, [selected?.groupId]);

  const bill = useMemo(() => {
    if (!detail || !selected) return null;
    return buildMonthlyBill(
      detail.trips,
      period,
      // The admin view prices with default rules; the group's own splitting
      // policy is shown on its settings screen, not re-litigated here.
      { driverPaysShare: true, wearMultiplier: 1, currency: selected.currency },
      { memberIds: detail.members.map((m) => m.id) },
    );
  }, [detail, period, selected]);

  const nameOf = (id: string) => detail?.members.find((m) => m.id === id)?.name ?? 'Former member';

  /** Point the whole app at this pool, with the admin's write rights. */
  async function manage(groupId: string) {
    await selectGroup(groupId);
    navigation.navigate('Today');
  }

  /** Same, but land straight on the trip being corrected. */
  async function editTrip(groupId: string, tripDate: string, leg: Leg) {
    await selectGroup(groupId);
    navigation.navigate('LogTrip', { date: tripDate, leg });
  }

  if (rows === null) {
    return (
      <Screen>
        <Card>
          <Body muted>Loading every pool…</Body>
        </Card>
      </Screen>
    );
  }

  if (selected) {
    return (
      <Screen>
        <Card>
          <Title style={{ fontSize: 18 }}>{selected.groupName}</Title>
          <Body muted>
            {selected.memberCount} people · {selected.tripCount} trips
            {selected.lastTrip ? ` · last on ${selected.lastTrip}` : ''}
          </Body>
          <Button label="Manage this pool" onPress={() => manage(selected.groupId)} />
          <Body muted>
            Switches the app into this pool so you can add, correct or delete its trips using the
            normal screens. A warning stays on screen until you leave.
          </Body>
          <Button label="Back to all pools" kind="secondary" onPress={() => setSelected(null)} />
        </Card>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Step label="‹" onPress={() => setPeriod(addMonths(period, -1))} />
          <Title style={{ flex: 1, textAlign: 'center', fontSize: 16 }}>{formatPeriodLabel(period)}</Title>
          <Step label="›" onPress={() => setPeriod(addMonths(period, 1))} disabled={period >= currentPeriod()} />
        </View>

        {loadingDetail ? (
          <Card>
            <Body muted>Loading trips…</Body>
          </Card>
        ) : !bill || bill.tripCount === 0 ? (
          <Card>
            <EmptyState title="Nothing that month" body="This pool logged no trips in the selected month." />
          </Card>
        ) : (
          <>
            <Card>
              <Row left="Trips" right={String(bill.tripCount)} />
              <Row left="Distance" right={`${bill.totalKm} km`} />
              <Row left="Fuel" right={`${bill.totalLitres} L`} />
              <Divider />
              <Row left="Total cost" right={formatMoney(bill.totalCost, bill.currency)} emphasis />
            </Card>

            <SectionTitle>Who owes what</SectionTitle>
            <Card>
              {bill.statements
                .filter((s) => s.tripsAsDriver > 0 || s.tripsAsRider > 0 || s.net !== 0)
                .map((s, i) => (
                  <View key={s.userId} style={{ gap: spacing.sm }}>
                    {i > 0 ? <Divider /> : null}
                    <Row
                      left={nameOf(s.userId)}
                      right={`${s.net > 0 ? '+' : ''}${formatMoney(s.net, bill.currency)}`}
                      emphasis
                    />
                    <Body muted>
                      drove {s.tripsAsDriver}, rode {s.tripsAsRider} · paid{' '}
                      {formatMoney(s.paidOut, bill.currency)}
                    </Body>
                  </View>
                ))}
            </Card>

            <SectionTitle>Settle up</SectionTitle>
            <Card>
              {bill.transfers.length === 0 ? (
                <Body muted>Everyone is square.</Body>
              ) : (
                bill.transfers.map((t, i) => (
                  <Row
                    key={`${t.from}-${t.to}-${i}`}
                    left={`${nameOf(t.from)} → ${nameOf(t.to)}`}
                    right={formatMoney(t.amount, bill.currency)}
                  />
                ))
              )}
            </Card>

            <SectionTitle hint="Tap one to correct or delete it.">Trips this month</SectionTitle>
            {bill.breakdowns
              .slice()
              .sort((a, b) => a.date.localeCompare(b.date) || a.leg.localeCompare(b.leg))
              .map((b) => (
                <Pressable key={b.tripId} onPress={() => editTrip(selected.groupId, b.date, b.leg)}>
                  <Card>
                    <Row
                      left={`${formatDayLabel(b.date)} · ${b.leg}`}
                      right={formatMoney(b.totalCost, bill.currency)}
                      emphasis
                    />
                    <Body muted>
                      {nameOf(b.driverId)} drove {b.distanceKm} km
                      {b.billable ? ` · split ${b.occupantIds.length} ways` : ' · not charged'}
                    </Body>
                    <Body muted style={{ color: p.accent }}>
                      Tap to edit or delete
                    </Body>
                  </Card>
                </Pressable>
              ))}

            <Button
              label="Add a trip to this pool"
              kind="secondary"
              onPress={() => manage(selected.groupId)}
            />
          </>
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <SectionTitle hint="Every pool using this app.">All carpools</SectionTitle>

      {error ? (
        <Card>
          <Body style={{ color: p.negative }}>{error}</Body>
        </Card>
      ) : null}

      {rows.length === 0 && !error ? (
        <Card>
          <EmptyState title="No pools yet" body="Groups will appear here as people create them." />
        </Card>
      ) : null}

      {rows.map((r) => (
        <Pressable key={r.groupId} onPress={() => setSelected(r)}>
          <Card>
            <Row left={r.groupName} right={`${r.tripCount} trips`} emphasis />
            <Body muted>
              {r.memberCount} people · {r.currency}
              {r.lastTrip ? ` · last trip ${r.lastTrip}` : ' · no trips yet'}
            </Body>
            <Body muted style={{ color: p.accent }}>
              Tap to see the money
            </Body>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

function Step({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: radius.md,
        backgroundColor: p.surface,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.3 : pressed ? 0.7 : 1,
      })}
    >
      <Title style={{ fontSize: 22 }}>{label}</Title>
    </Pressable>
  );
}

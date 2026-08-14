import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { buildMonthlyBill, formatMoney } from '../billing';
import { addMonths, currentPeriod, formatDayLabel, formatPeriodLabel } from '../lib/date';
import { shareText } from '../lib/share';
import { billToText } from '../lib/summary';
import { SyncBanner } from '../ui/SyncBanner';
import { useCarpool } from '../store/CarpoolProvider';
import {
  Body,
  Button,
  Card,
  Divider,
  EmptyState,
  Row,
  Screen,
  SectionTitle,
  Title,
} from '../ui/components';
import { radius, spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

export default function BillScreen(_props: ScreenProps<'Bill'>) {
  const p = usePalette();
  const { data, currentUserId, memberName } = useCarpool();
  const [period, setPeriod] = useState(currentPeriod());
  const [showTrips, setShowTrips] = useState(false);

  const { group, members, trips } = data;
  const currency = group.policy.currency;

  const bill = useMemo(
    () => buildMonthlyBill(trips, period, group.policy, { memberIds: members.map((m) => m.id) }),
    [trips, period, group.policy, members],
  );

  const active = bill.statements.filter(
    (s) => s.tripsAsDriver > 0 || s.tripsAsRider > 0 || s.net !== 0,
  );

  const [shareResult, setShareResult] = useState<'copied' | 'failed' | null>(null);

  async function share() {
    const outcome = await shareText(billToText(bill, memberName, group.name));
    setShareResult(outcome === 'shared' ? null : outcome);
  }

  return (
    <Screen>
      <SyncBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Step label="‹" onPress={() => setPeriod(addMonths(period, -1))} />
        <Title style={{ flex: 1, textAlign: 'center', fontSize: 17 }}>{formatPeriodLabel(period)}</Title>
        <Step label="›" onPress={() => setPeriod(addMonths(period, 1))} disabled={period >= currentPeriod()} />
      </View>

      {bill.tripCount === 0 ? (
        <Card>
          <EmptyState
            title="Nothing logged this month"
            body="Trips you record on the home screen will roll up here into a bill everyone can settle from."
          />
        </Card>
      ) : (
        <>
          <Card>
            <Row left="Trips" right={String(bill.tripCount)} />
            <Row left="Distance" right={`${bill.totalKm} km`} />
            <Row left="Fuel used" right={`${bill.totalLitres} L`} />
            <Divider />
            <Row left="Total cost" right={formatMoney(bill.totalCost, currency)} emphasis />
          </Card>

          <SectionTitle hint="Positive means the group owes them for fuel they paid for.">
            Balances
          </SectionTitle>
          <Card>
            {active.map((s, i) => {
              const isMe = s.userId === currentUserId;
              const colour = s.net === 0 ? p.textMuted : s.net > 0 ? p.positive : p.negative;
              return (
                <View key={s.userId} style={{ gap: spacing.sm }}>
                  {i > 0 ? <Divider /> : null}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Title style={{ fontSize: 15 }}>
                        {memberName(s.userId)}
                        {isMe ? '  (you)' : ''}
                      </Title>
                      <Body muted>
                        drove {s.tripsAsDriver}, rode {s.tripsAsRider} · paid{' '}
                        {formatMoney(s.paidOut, currency)} · used {formatMoney(s.owedShare, currency)}
                      </Body>
                    </View>
                    <Title style={{ fontSize: 16, color: colour }}>
                      {s.net > 0 ? '+' : ''}
                      {formatMoney(s.net, currency)}
                    </Title>
                  </View>
                </View>
              );
            })}
          </Card>

          <SectionTitle>Settle up</SectionTitle>
          <Card>
            {bill.transfers.length === 0 ? (
              <Body muted>Everyone is square this month — no payments needed.</Body>
            ) : (
              bill.transfers.map((t, i) => (
                <View key={`${t.from}-${t.to}-${i}`} style={{ gap: spacing.sm }}>
                  {i > 0 ? <Divider /> : null}
                  <Row
                    left={`${memberName(t.from)} → ${memberName(t.to)}`}
                    right={formatMoney(t.amount, currency)}
                    emphasis={t.from === currentUserId || t.to === currentUserId}
                  />
                </View>
              ))
            )}
          </Card>

          <Button label="Share this bill" onPress={share} />
          {shareResult ? (
            <Body muted style={{ textAlign: 'center' }}>
              {shareResult === 'copied'
                ? 'Copied to the clipboard — paste it into the group chat.'
                : 'Could not share the bill from this device.'}
            </Body>
          ) : null}

          <Pressable onPress={() => setShowTrips((v) => !v)}>
            <Card>
              <Row left={showTrips ? 'Hide every trip' : `Show all ${bill.tripCount} trips`} right={showTrips ? '−' : '+'} />
            </Card>
          </Pressable>

          {showTrips
            ? bill.breakdowns
                .slice()
                .sort((a, b) => a.date.localeCompare(b.date) || a.leg.localeCompare(b.leg))
                .map((b) => (
                  <Card key={b.tripId}>
                    <Row
                      left={`${formatDayLabel(b.date)} · ${b.leg}`}
                      right={formatMoney(b.totalCost, currency)}
                      emphasis
                    />
                    <Body muted>
                      {memberName(b.driverId)} drove {b.distanceKm} km
                      {b.billable
                        ? ` · split ${b.occupantIds.length} ways`
                        : ' · not charged to the group'}
                    </Body>
                    {b.billable ? (
                      <Body muted>
                        {b.occupantIds
                          .map((id, i) => `${memberName(id)} ${formatMoney(b.shares[i], currency)}`)
                          .join(' · ')}
                      </Body>
                    ) : null}
                  </Card>
                ))
            : null}
        </>
      )}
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

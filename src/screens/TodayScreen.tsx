import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { buildMonthlyBill, formatMoney, priceTrip, type BillingPolicy, type Leg, type Trip } from '../billing';
import { useAuth } from '../auth/AuthProvider';
import { addDays, currentPeriod, formatDayLabel, isToday, isWeekend, todayISO } from '../lib/date';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Button, Card, Divider, LinkButton, Row, SectionTitle, Title } from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { radius, spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

const LEGS: { leg: Leg; label: string }[] = [
  { leg: 'morning', label: 'Morning' },
  { leg: 'evening', label: 'Evening' },
];

export default function TodayScreen({ navigation }: ScreenProps<'Today'>) {
  const p = usePalette();
  const { profile } = useAuth();
  const { data, currentUserId, memberName, syncing, refresh } = useCarpool();
  const [date, setDate] = useState(todayISO());

  const { group, members, trips } = data;
  const currency = group.policy.currency;

  const dayTrips = useMemo(() => trips.filter((t) => t.date === date), [trips, date]);

  const bill = useMemo(
    () =>
      buildMonthlyBill(trips, currentPeriod(), group.policy, {
        memberIds: members.map((m) => m.id),
      }),
    [trips, group.policy, members],
  );

  const myStatement = bill.statements.find((s) => s.userId === currentUserId);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={syncing} onRefresh={refresh} tintColor={p.accent} />}
    >
      <SyncBanner />

      {/* Where you stand this month, up top — the question people open the app for. */}
      <Pressable onPress={() => navigation.navigate('Bill')}>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ gap: 2 }}>
              <Body muted>This month so far</Body>
              <Title
                style={{
                  fontSize: 30,
                  color: !myStatement || myStatement.net === 0 ? p.text : myStatement.net > 0 ? p.positive : p.negative,
                }}
              >
                {formatMoney(Math.abs(myStatement?.net ?? 0), currency)}
              </Title>
              <Body muted>
                {!myStatement || myStatement.net === 0
                  ? 'You are square'
                  : myStatement.net > 0
                    ? 'you get back'
                    : 'you owe'}
              </Body>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Body muted>{bill.tripCount} trips</Body>
              <Body muted>{bill.totalKm} km</Body>
              <Body muted>{formatMoney(bill.totalCost, currency)}</Body>
            </View>
          </View>
          <Divider />
          <LinkButton label="See the full monthly bill →" onPress={() => navigation.navigate('Bill')} />
        </Card>
      </Pressable>

      <SectionTitle>Log a drive</SectionTitle>

      {/* Date stepper. A calendar picker is overkill: you log today's commute
          today, or yesterday's when you forgot. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <StepButton label="‹" onPress={() => setDate(addDays(date, -1))} />
        <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
          <Title style={{ fontSize: 16 }}>{isToday(date) ? 'Today' : formatDayLabel(date)}</Title>
          <Body muted>{isToday(date) ? formatDayLabel(date) : isWeekend(date) ? 'Weekend' : ' '}</Body>
        </View>
        <StepButton label="›" onPress={() => setDate(addDays(date, 1))} disabled={date >= todayISO()} />
      </View>

      {!isToday(date) ? <LinkButton label="Jump back to today" onPress={() => setDate(todayISO())} /> : null}

      {members.length <= 1 ? (
        <Card>
          <Body muted>
            You are the only person in this pool so far. Share the invite code from People so the
            others can join — a trip needs passengers before there is anything to split.
          </Body>
          <Button label="Show the invite code" kind="secondary" onPress={() => navigation.navigate('Members')} />
        </Card>
      ) : null}

      {LEGS.map(({ leg, label }) => {
        const trip = dayTrips.find((t) => t.leg === leg);
        return (
          <LegCard
            key={leg}
            label={label}
            trip={trip}
            currency={currency}
            currentUserId={currentUserId}
            policy={group.policy}
            memberName={memberName}
            onPress={() => navigation.navigate('LogTrip', { date, leg, tripId: trip?.id })}
          />
        );
      })}

      <SectionTitle>Group</SectionTitle>
      <Card style={{ gap: spacing.lg }}>
        <LinkButton label={`People (${members.length})`} onPress={() => navigation.navigate('Members')} />
        <Divider />
        <LinkButton label="Rates & splitting rules" onPress={() => navigation.navigate('Settings')} />
        {profile?.isPlatformAdmin ? (
          <>
            <Divider />
            <LinkButton label="Admin — every pool" onPress={() => navigation.navigate('Admin')} />
          </>
        ) : null}
      </Card>
    </ScrollView>
  );
}

function StepButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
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
      <Title style={{ fontSize: 22, color: p.text }}>{label}</Title>
    </Pressable>
  );
}

function LegCard({
  label,
  trip,
  currency,
  currentUserId,
  policy,
  memberName,
  onPress,
}: {
  label: string;
  trip?: Trip;
  currency: string;
  currentUserId: string | null;
  policy: BillingPolicy;
  memberName: (id: string) => string;
  onPress: () => void;
}) {
  const p = usePalette();

  if (!trip) {
    return (
      <Card>
        <Row left={label} right="Not logged" />
        <Button label={`Log the ${label.toLowerCase()} drive`} onPress={onPress} kind="secondary" />
      </Card>
    );
  }

  const breakdown = priceTrip(trip, policy);
  const myIndex = currentUserId ? breakdown.occupantIds.indexOf(currentUserId) : -1;
  const riderNames = trip.riderIds.map(memberName).join(', ') || 'nobody else';
  const unsynced = trip.id.startsWith('local:');

  return (
    <Pressable onPress={onPress}>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Title style={{ fontSize: 16 }}>{label}</Title>
          <Title style={{ fontSize: 16 }}>{formatMoney(breakdown.totalCost, currency)}</Title>
        </View>
        <Divider />
        <Row left="Driver" right={memberName(trip.driverId)} />
        <Row left="Riding" right={riderNames} />
        <Row left="Distance" right={`${trip.distanceKm} km · ${breakdown.litres.toFixed(2)} L`} />
        {myIndex >= 0 ? (
          <Row left="Your share" right={formatMoney(breakdown.shares[myIndex], currency)} emphasis />
        ) : (
          <Row left="Your share" right="not in the car" />
        )}
        <Body muted style={{ color: unsynced ? p.warning : p.accent }}>
          {unsynced ? 'Saved on this phone — not synced yet · tap to edit' : 'Tap to edit'}
        </Body>
      </Card>
    </Pressable>
  );
}

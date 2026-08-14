import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { buildMonthlyBill, formatMoney, priceTrip, type Leg, type Trip } from '../billing';
import { addDays, currentPeriod, formatDayLabel, isToday, isWeekend, todayISO } from '../lib/date';
import { useCarpool } from '../store/CarpoolProvider';
import { Body, Button, Card, Divider, EmptyState, LinkButton, Row, Screen, SectionTitle, Title } from '../ui/components';
import { radius, spacing, usePalette } from '../ui/theme';
import type { ScreenProps } from '../navigation/types';

const LEGS: { leg: Leg; label: string }[] = [
  { leg: 'morning', label: 'Morning' },
  { leg: 'evening', label: 'Evening' },
];

export default function TodayScreen({ navigation }: ScreenProps<'Today'>) {
  const p = usePalette();
  const { state, memberName } = useCarpool();
  const [date, setDate] = useState(todayISO());

  const { group, members, trips, currentUserId } = state;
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

  if (members.length === 0) {
    return (
      <Screen>
        <Card>
          <EmptyState
            title="Set up your pool"
            body="Add everyone who shares the ride. You can change the list later — past trips keep their original names."
          />
          <Button label="Add people" onPress={() => navigation.navigate('Members')} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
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
                {myStatement && myStatement.net !== 0
                  ? formatMoney(Math.abs(myStatement.net), currency)
                  : formatMoney(0, currency)}
              </Title>
              <Body muted>
                {!currentUserId
                  ? 'Tell the app which member you are'
                  : !myStatement || myStatement.net === 0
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

      {/* Date stepper. A physical date picker is overkill: you log today's
          commute today, or yesterday's when you forgot. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <StepButton label="‹" onPress={() => setDate(addDays(date, -1))} />
        <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
          <Title style={{ fontSize: 16 }}>{isToday(date) ? 'Today' : formatDayLabel(date)}</Title>
          <Body muted>{isToday(date) ? formatDayLabel(date) : isWeekend(date) ? 'Weekend' : ''}</Body>
        </View>
        <StepButton label="›" onPress={() => setDate(addDays(date, 1))} disabled={date >= todayISO()} />
      </View>

      {!isToday(date) ? <LinkButton label="Jump back to today" onPress={() => setDate(todayISO())} /> : null}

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
      </Card>
    </Screen>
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
  policy: Parameters<typeof priceTrip>[1];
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
        <Body muted style={{ color: p.accent }}>
          Tap to edit
        </Body>
      </Card>
    </Pressable>
  );
}

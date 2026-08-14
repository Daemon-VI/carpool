import React, { type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { radius, spacing, usePalette, type Palette } from './theme';

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const p = usePalette();
  if (!scroll) {
    return <View style={{ flex: 1, backgroundColor: p.bg }}>{children}</View>;
  }
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.md }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  return (
    <View
      style={[
        {
          backgroundColor: p.surface,
          borderRadius: radius.lg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: p.border,
          padding: spacing.lg,
          gap: spacing.md,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: 2, marginTop: spacing.sm }}>
      <Text style={{ color: p.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>
        {String(children).toUpperCase()}
      </Text>
      {hint ? <Text style={{ color: p.textMuted, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const p = usePalette();
  return <Text style={[{ color: p.text, fontSize: 20, fontWeight: '700' }, style]}>{children}</Text>;
}

export function Body({
  children,
  muted,
  style,
}: {
  children: ReactNode;
  muted?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const p = usePalette();
  return (
    <Text style={[{ color: muted ? p.textMuted : p.text, fontSize: 14, lineHeight: 20 }, style]}>
      {children}
    </Text>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger';

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.accent : kind === 'danger' ? p.negative : p.surfaceAlt;
  const fg = kind === 'secondary' ? p.text : kind === 'danger' ? '#FFFFFF' : p.accentText;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          backgroundColor: bg,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
          paddingVertical: 14,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          alignItems: 'center',
        },
        style,
      ]}
    >
      <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
      {({ pressed }) => (
        <Text style={{ color: p.accent, fontWeight: '600', fontSize: 14, opacity: pressed ? 0.6 : 1 }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  keyboardType = 'default',
  placeholder,
  suffix,
  autoFocus,
  secureTextEntry,
  editable = true,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  keyboardType?: 'default' | 'decimal-pad' | 'email';
  placeholder?: string;
  suffix?: string;
  autoFocus?: boolean;
  secureTextEntry?: boolean;
  editable?: boolean;
}) {
  const p = usePalette();
  const isEmail = keyboardType === 'email';

  return (
    <View style={{ gap: spacing.xs, flex: 1 }}>
      <Text style={{ color: p.textMuted, fontSize: 12, fontWeight: '600' }}>{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: p.surfaceAlt,
          borderRadius: radius.md,
          paddingHorizontal: spacing.md,
          opacity: editable ? 1 : 0.6,
        }}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType={isEmail ? 'email-address' : keyboardType}
          placeholder={placeholder}
          placeholderTextColor={p.textMuted}
          autoFocus={autoFocus}
          secureTextEntry={secureTextEntry}
          editable={editable}
          // Autocapitalising an email address is the single most common way to
          // fail a login on a phone.
          autoCapitalize={isEmail || secureTextEntry ? 'none' : 'sentences'}
          autoCorrect={!isEmail && !secureTextEntry}
          textContentType={isEmail ? 'emailAddress' : secureTextEntry ? 'password' : 'none'}
          style={{ flex: 1, color: p.text, fontSize: 16, paddingVertical: 12 }}
        />
        {suffix ? <Text style={{ color: p.textMuted, fontSize: 13 }}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

export function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>
        {hint ? <Text style={{ color: p.textMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text> : null}
      </View>
      <View
        style={{
          width: 48,
          height: 28,
          borderRadius: radius.pill,
          backgroundColor: value ? p.accent : p.border,
          padding: 3,
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: radius.pill,
            backgroundColor: p.surface,
            alignSelf: value ? 'flex-end' : 'flex-start',
          }}
        />
      </View>
    </Pressable>
  );
}

/** Selectable person / option chip. */
export function Chip({
  label,
  selected,
  onPress,
  tone = 'accent',
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  tone?: 'accent' | 'neutral';
}) {
  const p = usePalette();
  const activeBg = tone === 'accent' ? p.accent : p.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: selected ? activeBg : p.surfaceAlt,
        borderRadius: radius.pill,
        paddingVertical: 9,
        paddingHorizontal: spacing.lg,
        opacity: pressed ? 0.75 : 1,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: selected ? activeBg : p.border,
      })}
    >
      <Text
        style={{
          color: selected ? (tone === 'accent' ? p.accentText : p.bg) : p.text,
          fontWeight: '600',
          fontSize: 14,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Row({
  left,
  right,
  emphasis,
}: {
  left: ReactNode;
  right: ReactNode;
  emphasis?: boolean;
}) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
      <Text style={{ color: emphasis ? p.text : p.textMuted, fontSize: 14, fontWeight: emphasis ? '700' : '400', flex: 1 }}>
        {left}
      </Text>
      <Text style={{ color: p.text, fontSize: 14, fontWeight: emphasis ? '700' : '600' }}>{right}</Text>
    </View>
  );
}

export function Divider() {
  const p = usePalette();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.border }} />;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  const p = usePalette();
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl }}>
      <Text style={{ color: p.text, fontSize: 16, fontWeight: '700' }}>{title}</Text>
      <Text style={{ color: p.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 }}>{body}</Text>
    </View>
  );
}

export type { Palette };

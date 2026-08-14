import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from './src/auth/AuthProvider';
import AdminScreen from './src/screens/AdminScreen';
import BillScreen from './src/screens/BillScreen';
import GroupGateScreen from './src/screens/GroupGateScreen';
import LogTripScreen from './src/screens/LogTripScreen';
import MembersScreen from './src/screens/MembersScreen';
import SetPasswordScreen from './src/screens/SetPasswordScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SignInScreen from './src/screens/SignInScreen';
import TodayScreen from './src/screens/TodayScreen';
import { CarpoolProvider, useCarpool } from './src/store/CarpoolProvider';
import { ErrorBoundary } from './src/ui/ErrorBoundary';
import type { RootStackParamList } from './src/navigation/types';
import { useIsDark, usePalette } from './src/ui/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

function Loading() {
  const p = usePalette();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bg }}>
      <ActivityIndicator color={p.accent} />
    </View>
  );
}

/** Screens shown before navigation exists have no header to sit under. */
function Bare({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>{children}</SafeAreaView>;
}

function MainStack() {
  const p = usePalette();
  const isDark = useIsDark();
  const { data } = useCarpool();
  const { profile } = useAuth();

  const base = isDark ? DarkTheme : DefaultTheme;
  const theme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: p.accent,
      background: p.bg,
      card: p.surface,
      text: p.text,
      border: p.border,
    },
  };

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerTintColor: p.accent, headerTitleStyle: { color: p.text } }}>
        <Stack.Screen name="Today" component={TodayScreen} options={{ title: data.group.name }} />
        <Stack.Screen name="LogTrip" component={LogTripScreen} options={{ title: 'Log a drive' }} />
        <Stack.Screen name="Bill" component={BillScreen} options={{ title: 'Monthly bill' }} />
        <Stack.Screen name="Members" component={MembersScreen} options={{ title: 'People' }} />
        <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Rates & rules' }} />
        {profile?.isPlatformAdmin ? (
          <Stack.Screen name="Admin" component={AdminScreen} options={{ title: 'All carpools' }} />
        ) : null}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** Signed in, but the account may not belong to a pool yet. */
function GroupRouter() {
  const { ready, groupId } = useCarpool();

  if (!ready) return <Loading />;
  if (!groupId) {
    return (
      <Bare>
        <GroupGateScreen />
      </Bare>
    );
  }
  return <MainStack />;
}

function Root() {
  const { session, loading, passwordRecovery } = useAuth();

  // Rendering the login screen before the stored session is read would flash it
  // at every already-signed-in user on every cold start.
  if (loading) return <Loading />;

  if (!session) {
    return (
      <Bare>
        <SignInScreen />
      </Bare>
    );
  }

  // A recovery link signs the user in, so this has to come before everything
  // else — otherwise they reach their trips with the old password still live.
  if (passwordRecovery) {
    return (
      <Bare>
        <SetPasswordScreen />
      </Bare>
    );
  }

  return (
    <CarpoolProvider>
      <GroupRouter />
    </CarpoolProvider>
  );
}

export default function App() {
  const isDark = useIsDark();
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <AuthProvider>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <Root />
        </AuthProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

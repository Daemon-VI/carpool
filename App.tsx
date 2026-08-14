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
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BillScreen from './src/screens/BillScreen';
import LogTripScreen from './src/screens/LogTripScreen';
import MembersScreen from './src/screens/MembersScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import TodayScreen from './src/screens/TodayScreen';
import { CarpoolProvider, useCarpool } from './src/store/CarpoolProvider';
import type { RootStackParamList } from './src/navigation/types';
import { useIsDark, usePalette } from './src/ui/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

function Navigation() {
  const p = usePalette();
  const isDark = useIsDark();
  const { state, ready } = useCarpool();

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

  // Rendering the stack before saved data lands would flash the "set up your
  // pool" empty state at anyone who already has a pool.
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bg }}>
        <ActivityIndicator color={p.accent} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerTintColor: p.accent, headerTitleStyle: { color: p.text } }}>
        <Stack.Screen name="Today" component={TodayScreen} options={{ title: state.group.name }} />
        <Stack.Screen name="LogTrip" component={LogTripScreen} options={{ title: 'Log a drive' }} />
        <Stack.Screen name="Bill" component={BillScreen} options={{ title: 'Monthly bill' }} />
        <Stack.Screen name="Members" component={MembersScreen} options={{ title: 'People' }} />
        <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Rates & rules' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const isDark = useIsDark();
  return (
    <SafeAreaProvider>
      <CarpoolProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Navigation />
      </CarpoolProvider>
    </SafeAreaProvider>
  );
}

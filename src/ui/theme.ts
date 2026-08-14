import { useColorScheme } from 'react-native';

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  positive: string;
  negative: string;
  warning: string;
}

const light: Palette = {
  bg: '#F4F6F8',
  surface: '#FFFFFF',
  surfaceAlt: '#EDF1F5',
  border: '#DDE3EA',
  text: '#101828',
  textMuted: '#667085',
  accent: '#0F766E',
  accentText: '#FFFFFF',
  positive: '#047857',
  negative: '#B42318',
  warning: '#B54708',
};

const dark: Palette = {
  bg: '#0B1017',
  surface: '#151C26',
  surfaceAlt: '#1E2733',
  border: '#2A3542',
  text: '#E8EDF3',
  textMuted: '#94A3B4',
  accent: '#2DD4BF',
  accentText: '#04211E',
  positive: '#34D399',
  negative: '#F87171',
  warning: '#FBBF24',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export function useIsDark(): boolean {
  return useColorScheme() === 'dark';
}

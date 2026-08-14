import { Alert, Platform } from 'react-native';

/**
 * Ask before doing something destructive.
 *
 * react-native-web does not implement `Alert.alert` — calling it there does
 * nothing at all, so the confirm never appears and the action silently never
 * runs. On web this falls back to the browser's own confirm dialog so the
 * preview behaves like the phone build.
 */
export function confirmDestructive({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
}): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

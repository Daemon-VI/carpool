import { Platform, Share } from 'react-native';

/**
 * Hand a block of text to whatever the platform uses for sharing.
 *
 * On a phone that is the native share sheet, which is the point — the bill goes
 * straight into the group's WhatsApp. In a browser there may be no share sheet
 * at all, so it falls back to the clipboard rather than failing quietly.
 *
 * Returns how the text left the app, so callers can tell the user.
 */
export async function shareText(message: string): Promise<'shared' | 'copied' | 'failed'> {
  if (Platform.OS !== 'web') {
    try {
      await Share.share({ message });
      return 'shared';
    } catch (err) {
      console.warn('Native share failed.', err);
      return 'failed';
    }
  }

  const nav = typeof navigator === 'undefined' ? undefined : navigator;

  if (nav?.share) {
    try {
      await nav.share({ text: message });
      return 'shared';
    } catch {
      // Usually the user dismissing the sheet — fall through to the clipboard.
    }
  }

  try {
    await nav?.clipboard?.writeText(message);
    return 'copied';
  } catch (err) {
    console.warn('Could not copy the bill.', err);
    return 'failed';
  }
}

import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { Button } from './components';

/**
 * Last line of defence.
 *
 * A render error anywhere below this becomes a white screen on a phone with no
 * console attached, which is indistinguishable from the app being broken
 * forever. Catching it means the user gets an explanation and a way out, and
 * the message is on screen where they can read it back to you.
 */
interface State {
  error: Error | null;
  info: string | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error', error, info.componentStack);
    this.setState({ info: info.componentStack ?? null });
  }

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;

    return (
      <View style={{ flex: 1, backgroundColor: '#0B1017', padding: 24, paddingTop: 72, gap: 16 }}>
        <Text style={{ color: '#E8EDF3', fontSize: 22, fontWeight: '700' }}>Something broke</Text>
        <Text style={{ color: '#94A3B4', fontSize: 14, lineHeight: 20 }}>
          The app hit an error it could not recover from. Your logged trips are safe — they are
          stored on this phone and on the server, not in the screen that failed.
        </Text>

        <ScrollView style={{ maxHeight: 260 }}>
          <Text selectable style={{ color: '#F87171', fontSize: 12, fontFamily: 'monospace' }}>
            {error.message}
          </Text>
          {info ? (
            <Text selectable style={{ color: '#667085', fontSize: 10, fontFamily: 'monospace', marginTop: 12 }}>
              {info.trim().split('\n').slice(0, 12).join('\n')}
            </Text>
          ) : null}
        </ScrollView>

        <Button label="Try again" onPress={() => this.setState({ error: null, info: null })} />
      </View>
    );
  }
}

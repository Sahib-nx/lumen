import { Component, type ErrorInfo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';

import { AppButton } from './AppButton';
import { Card } from './Card';

interface ErrorBoundaryProps {
  children: ReactNode;
  routeName?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Route-level boundary prevents app crash and offers immediate recovery
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <Card style={styles.card}>
          <View style={styles.iconWrap}>
            <AlertTriangle size={24} color="#B93A34" strokeWidth={1.75} />
          </View>
          <Text style={styles.title}>
            {this.props.routeName ? `${this.props.routeName} hit a snag` : 'Something went wrong'}
          </Text>
          <Text style={styles.message}>{this.state.error.message}</Text>
          <AppButton label="Retry" onPress={this.handleRetry} variant="primary" />
        </Card>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F1F1E',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 440,
  },
  iconWrap: {
    marginBottom: 12,
  },
  title: {
    color: '#EAF2F0',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  message: {
    color: '#9AB2AE',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
});

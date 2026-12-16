import { StyleSheet, Text, View } from 'react-native';

import { getFirebaseServices } from '@/lib/firebase';

export default function HomeScreen() {
  const projectId = getFirebaseServices()?.config.projectId;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Lumen</Text>
      <Text style={styles.subtitle}>Zero-effort AI expense tracker</Text>
      {projectId ? (
        <View style={styles.pill}>
          <Text style={styles.pillText}>Firebase connected: {projectId}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B0820',
    padding: 24,
  },
  title: {
    color: '#F5F7FF',
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: '#A7AEDB',
    fontSize: 16,
    marginTop: 8,
  },
  pill: {
    marginTop: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '600',
  },
});

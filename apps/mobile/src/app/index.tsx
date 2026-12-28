import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getHealth } from '@/api';

const messages = {
  checking: 'Checking the API…',
  connected: 'API connected',
  database: 'API is running, but the database is down',
  failed: 'Cannot reach the API',
};

async function checkApi(): Promise<keyof typeof messages> {
  try {
    const health = await getHealth();
    return health.status === 'ok' ? 'connected' : 'database';
  } catch {
    return 'failed';
  }
}

// Temporary screen for step 01. Splash and Welcome replace it in step 02.
export default function SetupCheck() {
  const [state, setState] = useState<keyof typeof messages>('checking');

  useEffect(() => {
    checkApi().then(setState);
  }, []);

  const retry = useCallback(() => {
    setState('checking');
    checkApi().then(setState);
  }, []);

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Chakam</Text>
      <Text style={styles.message} accessibilityLiveRegion="polite">
        {messages[state]}
      </Text>
      <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
        <Text style={styles.buttonText}>Check again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
    backgroundColor: '#0B0C10',
  },
  title: { color: '#FFFFFF', fontSize: 27, fontWeight: '700' },
  message: { color: '#A9AEBA', fontSize: 16, textAlign: 'center' },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 24,
    borderRadius: 999,
    backgroundColor: '#FFD02E',
  },
  buttonText: { color: '#0B0C10', fontSize: 16, fontWeight: '600' },
});

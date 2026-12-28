import { healthSchema, type Health } from '@chakam/shared';
import Constants from 'expo-constants';

// In development the API runs on the same computer as Metro, so reuse its address.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';

export const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? `http://${devHost}:4000`;

export async function getHealth(): Promise<Health> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${apiUrl}/health`, { signal: controller.signal });
    return healthSchema.parse(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

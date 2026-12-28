import { apiErrorSchema } from '@chakam/shared';
import Constants from 'expo-constants';

// In development the API runs on the same computer as Metro, so reuse its address.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
export const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? `http://${devHost}:4000`;

/** The server answered, and said no. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: object;
  token?: string;
  key?: string;
};

/** One request. Throws ApiError if the server refused, or another error if it never answered. */
export async function request(path: string, { method = 'GET', body, token, key }: Options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${apiUrl}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        ...(body && { 'content-type': 'application/json' }),
        // Lets the server spot a repeat of something that must only happen once.
        ...(key && { 'idempotency-key': key }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (response.ok) return data;
    const { error, message } = apiErrorSchema.parse(data);
    throw new ApiError(response.status, error, message);
  } finally {
    clearTimeout(timer);
  }
}

export function messageFor(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return 'We can’t reach Chakam. Check your internet and try again.';
}

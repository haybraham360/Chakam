import { randomInt } from 'node:crypto';

import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { LiveUpdates, type LiveOptions } from '../src/modules/payments/live';
import { Simulator } from '../src/providers/simulator';
import { createTestDatabase } from './database';

export const testConfig = (env: Record<string, string> = {}) =>
  loadConfig({
    DATABASE_URL: 'postgres://unused',
    JWT_SECRET: 'test-jwt-secret'.padEnd(32, '.'),
    PIN_PEPPER: 'test-pin-pepper'.padEnd(32, '.'),
    SIMULATOR_WEBHOOK_SECRET: 'test-webhook-secret'.padEnd(32, '.'),
    ...env,
  });

/** The real app on its own database. Texts are kept in `codes`, and logs in `logs`. */
export async function createTestApp(env?: Record<string, string>, liveOptions?: LiveOptions) {
  const { pool, owner, drop } = await createTestDatabase();
  const codes: { phone: string; code: string }[] = [];
  const logs: string[] = [];
  const routes: string[] = [];
  const config = testConfig(env);
  const simulator = new Simulator(pool, config.SIMULATOR_WEBHOOK_SECRET);
  let eventSaved: (eventId: string) => Promise<unknown> = async () => {};
  let withdrawalSaved: (id: string) => Promise<unknown> = async () => {};
  const live = new LiveUpdates(pool, liveOptions);
  const app = buildApp({
    pool,
    live,
    provider: simulator,
    config,
    onEventSaved: (eventId) => eventSaved(eventId),
    onWithdrawalSaved: (id) => withdrawalSaved(id),
    onRoute: (method, url) => void routes.push(`${method} ${url}`),
    sendCode: (phone, code) => void codes.push({ phone, code }),
    logger: { level: 'trace', stream: { write: (line: string) => void logs.push(line) } },
  });

  async function call(
    method: 'POST' | 'PUT' | 'GET' | 'DELETE',
    url: string,
    body?: object,
    {
      token,
      ip = '10.0.0.1',
      key,
      cookie,
    }: { token?: string; ip?: string; key?: string; cookie?: string } = {},
  ) {
    const response = await app.inject({
      method,
      url,
      payload: body,
      remoteAddress: ip,
      headers: {
        // What the host's proxy adds online. Ignored everywhere else.
        'x-forwarded-proto': 'https',
        ...(token && { authorization: `Bearer ${token}` }),
        ...(cookie && { cookie }),
        ...(key && { 'idempotency-key': key }),
      },
    });
    return { status: response.statusCode, body: response.body ? response.json() : undefined };
  }

  const lastCode = () => codes.at(-1)?.code ?? '';

  /** Goes through both steps and returns the reply of the second. */
  async function signIn(phone = `0803${randomInt(1_000_000, 9_999_999)}`) {
    await call('POST', '/auth/code', { phone });
    const { status, body } = await call('POST', '/auth/verify', { phone, code: lastCode() });
    if (status !== 200) throw new Error(`Sign in failed: ${status} ${JSON.stringify(body)}`);
    return body as {
      accessToken: string;
      refreshToken: string;
      user: { phone: string; hasPin: boolean };
    };
  }

  const close = async () => {
    await app.close();
    await drop();
  };
  return {
    app,
    pool,
    owner,
    config,
    routes,
    simulator,
    live,
    providers: { simulator },
    books: { name: 'simulator', provider: simulator },
    onEventSaved: (listener: typeof eventSaved) => void (eventSaved = listener),
    onWithdrawalSaved: (listener: typeof withdrawalSaved) => void (withdrawalSaved = listener),
    codes,
    logs,
    call,
    lastCode,
    signIn,
    close,
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

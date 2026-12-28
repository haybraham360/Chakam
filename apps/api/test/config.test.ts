import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config';

const valid = {
  DATABASE_URL: 'postgres://localhost/test',
  JWT_SECRET: 'x'.repeat(32),
  PIN_PEPPER: 'x'.repeat(32),
  SIMULATOR_WEBHOOK_SECRET: 'x'.repeat(32),
  PAYSTACK_SECRET_KEY: '',
};

describe('loadConfig', () => {
  it('uses the simulator by default', () => {
    expect(loadConfig(valid).PAYMENT_PROVIDER).toBe('simulator');
  });

  it('refuses a live Paystack key without printing it', () => {
    const load = () => loadConfig({ ...valid, PAYSTACK_SECRET_KEY: 'sk_live_abc123' });
    expect(load).toThrow('Live Paystack keys are not allowed');
    expect(load).not.toThrow('abc123');
  });

  it('refuses a missing secret', () => {
    expect(() => loadConfig({ ...valid, JWT_SECRET: undefined })).toThrow('JWT_SECRET');
  });
});

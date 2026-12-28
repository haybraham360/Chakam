import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { testConfig } from './app';

const connectionString =
  process.env.TEST_DATABASE_URL ?? 'postgres://chakam:chakam@localhost:5433/chakam_test';

describe('GET /health', () => {
  const pool = new Pool({ connectionString });
  afterAll(() => pool.end());

  it('answers ok when the database is up', async () => {
    const response = await buildApp({ pool, config: testConfig() }).inject('/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', database: 'up' });
  });

  it('answers 503 when the database is down', async () => {
    const broken = new Pool({ connectionString: 'postgres://nobody@127.0.0.1:1/none' });
    const response = await buildApp({ pool: broken, config: testConfig() }).inject('/health');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'error', database: 'down' });
    await broken.end();
  });
});

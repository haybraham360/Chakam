import { randomUUID } from 'node:crypto';

import { Pool } from 'pg';

import { grantAccess, saveApiUser } from '../src/db/access';
import { runMigrations } from '../src/db/migrate';

const adminUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://chakam:chakam@localhost:5433/chakam_test';

/** Not the name used in development, so tests never change that password. */
const API_USER = 'chakam_test_api';

async function admin(work: string | ((pool: Pool) => Promise<unknown>)) {
  const pool = new Pool({ connectionString: adminUrl, max: 1 });
  try {
    await (typeof work === 'string' ? pool.query(work) : work(pool));
  } finally {
    await pool.end();
  }
}

/** Once for a whole run, because every test database shares it. */
export const setup = () => admin((pool) => saveApiUser(pool, API_USER, API_USER));

/**
 * A new, empty, migrated database, so tests never see each other's money. `pool` is the API's own
 * limited user, so every test also proves that it can do its job. `owner` is for breaking things.
 */
export async function createTestDatabase() {
  const name = `chakam_test_${randomUUID().replaceAll('-', '')}`;
  await admin(`create database ${name}`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const owner = new Pool({ connectionString: url.toString(), max: 2 });
  url.username = url.password = API_USER;
  const pool = new Pool({ connectionString: url.toString(), max: 20 });

  const drop = async () => {
    await Promise.all([pool.end(), owner.end()]);
    await admin(`drop database ${name}`);
  };
  try {
    await runMigrations(owner);
    await grantAccess(owner, API_USER);
  } catch (error) {
    await drop();
    throw error;
  }
  return { pool, owner, drop };
}

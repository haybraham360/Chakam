import { randomUUID } from 'node:crypto';

import { Pool } from 'pg';

import { runMigrations } from '../src/db/migrate';

const adminUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://chakam:chakam@localhost:5433/chakam_test';

async function admin(sql: string) {
  const pool = new Pool({ connectionString: adminUrl, max: 1 });
  try {
    await pool.query(sql);
  } finally {
    await pool.end();
  }
}

/** A new, empty, migrated database, so tests never see each other's money. */
export async function createTestDatabase() {
  const name = `chakam_test_${randomUUID().replaceAll('-', '')}`;
  await admin(`create database ${name}`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString(), max: 20 });

  const drop = async () => {
    await pool.end();
    await admin(`drop database ${name}`);
  };
  try {
    await runMigrations(pool);
  } catch (error) {
    await drop();
    throw error;
  }
  return { pool, drop };
}

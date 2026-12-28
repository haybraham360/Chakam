import { Pool } from 'pg';

import { loadConfig } from './config';
import { grantAccess, saveApiUser } from './db/access';
import { runMigrations } from './db/migrate';

// Only this command signs in as the owner. The API never reads this setting.
const ownerUrl = process.env.MIGRATE_DATABASE_URL;
if (!ownerUrl) {
  throw new Error('Set MIGRATE_DATABASE_URL to the owner of the database.');
}
const { username, password } = new URL(loadConfig(process.env).DATABASE_URL);
const name = decodeURIComponent(username);

const pool = new Pool({ connectionString: ownerUrl });
try {
  await saveApiUser(pool, name, decodeURIComponent(password));
  await runMigrations(pool);
  await grantAccess(pool, name);
  console.log('Database is up to date');
} finally {
  await pool.end();
}

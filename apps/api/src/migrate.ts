import { Pool } from 'pg';

import { grantAccess, saveApiUser } from './db/access';
import { runMigrations } from './db/migrate';

// Only this command signs in as the owner. The API never reads this setting.
const ownerUrl = process.env.MIGRATE_DATABASE_URL;
const apiUrl = process.env.DATABASE_URL;
if (!ownerUrl || !apiUrl) {
  throw new Error('Set MIGRATE_DATABASE_URL to the owner of the database, and DATABASE_URL.');
}
const { username, password } = new URL(apiUrl);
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

import { Pool } from 'pg';

import { loadConfig } from './config';
import { runMigrations } from './db/migrate';

const pool = new Pool({ connectionString: loadConfig(process.env).DATABASE_URL });
try {
  await runMigrations(pool);
  console.log('Database is up to date');
} finally {
  await pool.end();
}

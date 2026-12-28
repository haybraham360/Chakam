import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';

const migrationsFolder = fileURLToPath(new URL('../../migrations', import.meta.url));

/** Runs the migrations this database has not had yet. */
export async function runMigrations(pool: Pool) {
  await migrate(drizzle(pool), { migrationsFolder });
}

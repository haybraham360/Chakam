/**
 * Makes an admin, or gives one a new password. The password is shown once and never saved.
 *
 *   npm run admin:add -- ada
 */
import { adminSignInSchema } from '@chakam/shared';
import { Pool } from 'pg';

import { loadConfig } from './config';
import { saveAdmin } from './modules/admin/admins';

const username = adminSignInSchema.shape.username.safeParse(process.argv[2]);
if (!username.success) {
  console.error('Use it like this: npm run admin:add -- ada');
  process.exit(1);
}
const config = loadConfig(process.env);
const pool = new Pool({ connectionString: config.DATABASE_URL });
const password = await saveAdmin(pool, config, username.data);
await pool.end();
console.log(
  `\n  Name: ${username.data}\n  Password: ${password}\n\n  Keep it now. It is not shown again.\n`,
);

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** Makes a .env for a computer that has none, with new secrets. Never changes one that exists. */
const target = new URL('../.env', import.meta.url);
if (existsSync(target)) {
  console.log('Keeping the .env you already have.');
} else {
  const secret = () => randomBytes(32).toString('hex');
  const database = (user, password, name) =>
    `postgres://${user}:${password}@localhost:5433/${name}`;
  const values = {
    DATABASE_URL: database('chakam_api', secret(), 'chakam_dev'),
    MIGRATE_DATABASE_URL: database('chakam', 'chakam', 'chakam_dev'),
    TEST_DATABASE_URL: database('chakam', 'chakam', 'chakam_test'),
    JWT_SECRET: secret(),
    PIN_PEPPER: secret(),
    SIMULATOR_WEBHOOK_SECRET: secret(),
  };
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const filled = example.replace(/^(\w+)=$/gm, (line, name) => line + (values[name] ?? ''));
  writeFileSync(target, filled, { mode: 0o600, flag: 'wx' });
  console.log('Made .env with new secrets.');
}

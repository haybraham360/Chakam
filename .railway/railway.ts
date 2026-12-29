import { defineRailway, github, postgres, project, service } from 'railway/iac';

/**
 * Everything the online demo runs on. `railway config plan` shows what would change, and
 * `railway config apply` does it. Secrets are made by Railway and are never written here.
 */
export default defineRailway(() => {
  const source = github('haybraham360/Chakam', { branch: 'main' });
  const build = {
    builder: 'DOCKERFILE' as const,
    dockerfilePath: 'Dockerfile',
    watchPatterns: [
      'apps/api/**',
      'apps/admin/**',
      'packages/shared/**',
      'package-lock.json',
      'Dockerfile',
    ],
  };
  const secret = () => ({ generator: '${{secret(48)}}', isSealed: true });

  // Amsterdam, for both, so the API is right beside its database.
  const region = 'europe-west4-drams3a';

  // Railway's short name for the same place. The long one would make it plan a move.
  const db = postgres('postgres', { region: 'ams' });

  const api = service('api', {
    source,
    build,
    healthcheck: '/health',
    regions: { [region]: 1 },
    deploy: { restartPolicyType: 'ALWAYS' },
    env: {
      NODE_ENV: 'production',
      DEMO_MODE: 'true',
      ON_RAILWAY: 'true',
      WEB_APP: 'https://chakam-demo.vercel.app',
      // Letters and digits only, because it goes into an address below.
      API_DB_PASSWORD: {
        generator:
          '${{secret(48, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}}',
      },
      // Its own user, which cannot change the ledger's tables.
      DATABASE_URL: `postgres://chakam_api:\${{API_DB_PASSWORD}}@${db.env.PGHOST}:${db.env.PGPORT}/${db.env.PGDATABASE}`,
      JWT_SECRET: secret(),
      PIN_PEPPER: secret(),
      SIMULATOR_WEBHOOK_SECRET: secret(),
    },
  });

  // Runs once for each release, then stops. It is apart from the API because only it may know the
  // owner of the database.
  const migrate = service('migrate', {
    source,
    build,
    start: 'node --import tsx src/migrate.ts',
    regions: { [region]: 1 },
    deploy: { restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 10 },
    env: {
      DATABASE_URL: api.env.DATABASE_URL,
      MIGRATE_DATABASE_URL: db.env.DATABASE_URL,
    },
  });

  return project('chakam', {
    // Added by hand in Railway, if at all.
    variables: { ignore: ['RAILWAY_*', 'api/SENTRY_DSN'] },
    resources: [db, api, migrate],
  });
});

import type { Pool } from 'pg';

/**
 * The API signs in to the database as its own user, not as the owner of the tables. Even if someone
 * breaks into the API, they cannot rewrite the ledger or switch off the triggers that protect it.
 */

/** Makes the user the API signs in as, or gives it a new password. Only the owner can do this. */
export async function saveApiUser(owner: Pool, name: string, password: string) {
  const { rows } = await owner.query<{ name: string; exists: boolean }>(
    `select current_user as name, exists (select from pg_roles where rolname = $1) as exists`,
    [name],
  );
  if (rows[0]?.name === name) {
    throw new Error('DATABASE_URL and MIGRATE_DATABASE_URL must be two different users');
  }
  const verb = rows[0]?.exists ? 'alter' : 'create';
  await run(owner, `${verb} role %I login nocreatedb nocreaterole password %L`, name, password);
  // Lets the owner hand over the job queue below. It gives the API's user nothing.
  await run(owner, 'grant %I to current_user', name);
}

/** What that user may do. Runs after every migration, so new tables are covered too. */
export async function grantAccess(owner: Pool, name: string) {
  const client = await owner.connect();
  try {
    await client.query('begin');
    for (const statement of [
      'revoke create on schema public from public',
      'grant usage on schema public to %1$I',
      'revoke all on all tables in schema public from %1$I',
      // No delete anywhere. Things end or are cancelled, and their history stays.
      'grant select, insert, update on all tables in schema public to %1$I',
      'revoke update on ledger_entries, ledger_transactions, ledger_accounts, audit_log from %1$I',
      'grant update (balance_kobo) on ledger_accounts to %1$I',
      // pg-boss looks after its own tables, so it needs to own them.
      'create schema if not exists pgboss',
      'alter schema pgboss owner to %1$I',
    ]) {
      await run(client, statement, name);
    }
    // From when the API still signed in as the owner.
    const { rows } = await client.query<{ statement: string }>(
      `select format('alter table %s owner to %I', c.oid::regclass, $1::text) as statement
         from pg_class c
        where c.relnamespace = 'pgboss'::regnamespace and c.relkind in ('r', 'p', 'v')
       union all
       select format('alter function %s owner to %I', p.oid::regprocedure, $1::text)
         from pg_proc p where p.pronamespace = 'pgboss'::regnamespace
       union all
       select format('alter type %s owner to %I', t.oid::regtype, $1::text)
         from pg_type t where t.typnamespace = 'pgboss'::regnamespace and t.typtype = 'e'`,
      [name],
    );
    for (const { statement } of rows) await client.query(statement);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** The API refuses to start with more power than it needs. */
export async function refuseOwner(pool: Pool) {
  const { rows } = await pool.query<{ owner: boolean }>(
    `select pg_has_role(current_user, relowner, 'member') as owner
       from pg_class where oid = 'public.ledger_entries'::regclass`,
  );
  if (rows[0]?.owner !== false) {
    throw new Error(
      'DATABASE_URL can change the ledger’s tables. Give it a user of its own, put the owner in MIGRATE_DATABASE_URL, and run npm run db:migrate.',
    );
  }
}

/** Names and passwords cannot be sent as values here, so the database quotes them itself. */
async function run(client: Pick<Pool, 'query'>, statement: string, ...values: string[]) {
  const places = values.map((_, index) => `, $${index + 2}::text`).join('');
  const { rows } = await client.query<{ sql: string }>(`select format($1${places}) as sql`, [
    statement,
    ...values,
  ]);
  await client.query(rows[0]!.sql);
}

import type { Pool, PoolClient } from 'pg';

declare const open: unique symbol;

/** A connection with a transaction open. Only withTransaction can make one. */
export type Tx = PoolClient & { readonly [open]: true };

/** Everything inside `work` is saved together, or not at all. */
export async function withTransaction<Result>(
  pool: Pool,
  work: (tx: Tx) => Promise<Result>,
): Promise<Result> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('begin');
    const result = await work(client as Tx);
    await client.query('commit');
    return result;
  } catch (error) {
    // If even the rollback fails, the connection is unusable, so the pool must throw it away.
    await client.query('rollback').catch((rollbackError: Error) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// The ledger tables are left out on purpose. They are plain SQL, and only src/ledger may touch them.

const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time('created_at').notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  phone: text('phone').notNull().unique(),
  name: text('name'),
  pinHash: text('pin_hash'),
  pinTries: integer('pin_tries').notNull().default(0),
  pinLockedUntil: time('pin_locked_until'),
  createdAt: createdAt(),
});

/**
 * One row per refresh token. Each swap adds a row with the same chain, so a chain is one sign-in on
 * one phone. Used tokens are kept, which is how we notice one being used again.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chainId: uuid('chain_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: text('token_hash').notNull().unique(),
    device: text('device'),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    endedAt: time('ended_at'),
  },
  (table) => [index('sessions_chain').on(table.chainId), index('sessions_user').on(table.userId)],
);

export const loginCodes = pgTable(
  'login_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    tries: integer('tries').notNull().default(0),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
  },
  (table) => [index('login_codes_phone').on(table.phone, table.createdAt)],
);

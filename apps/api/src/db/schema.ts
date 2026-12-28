import { reconcileResults, type FlagReason, type LedgerChecks } from '@chakam/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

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
  /** When their phone last connected or left. */
  lastSeenAt: time('last_seen_at'),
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

/** Us, not shops. Kept apart from users, so signing in to the app can never make an admin. */
export const admins = pgTable('admins', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: createdAt(),
});

export const adminSessions = pgTable('admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminId: uuid('admin_id')
    .notNull()
    .references(() => admins.id),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: createdAt(),
  expiresAt: time('expires_at').notNull(),
  endedAt: time('ended_at'),
});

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

export const shops = pgTable('shops', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  // Unique, because version 1 has one shop for each owner. It also stops a double tap.
  ownerId: uuid('owner_id')
    .notNull()
    .unique()
    .references(() => users.id),
  status: text('status', { enum: ['pending', 'active'] })
    .notNull()
    .default('pending'),
  kycStatus: text('kyc_status', { enum: ['passed'] }).notNull(),
  /** Never the full number. */
  bvnLast4: text('bvn_last4').notNull(),
  /** The next sale is one more than this. */
  lastSaleNumber: integer('last_sale_number').notNull().default(0),
  eveningPayout: boolean('evening_payout').notNull().default(false),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    role: text('role', { enum: ['owner', 'staff'] }).notNull(),
    status: text('status', { enum: ['active', 'removed'] })
      .notNull()
      .default('active'),
    createdAt: createdAt(),
  },
  (table) => [unique('memberships_user_shop').on(table.userId, table.shopId)],
);

/** Someone joins by signing in with the invited number. */
export const staffInvites = pgTable(
  'staff_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    acceptedAt: time('accepted_at'),
    cancelledAt: time('cancelled_at'),
  },
  (table) => [
    index('staff_invites_phone').on(table.phone),
    index('staff_invites_shop').on(table.shopId),
  ],
);

export const virtualAccounts = pgTable('virtual_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  shopId: uuid('shop_id')
    .notNull()
    .unique()
    .references(() => shops.id),
  accountNumber: text('account_number').notNull().unique(),
  bankName: text('bank_name').notNull(),
  providerRef: text('provider_ref').notNull().unique(),
  createdAt: createdAt(),
});

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    number: integer('number').notNull(),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    note: text('note'),
    status: text('status', {
      enum: ['waiting', 'part_paid', 'paid', 'accepted_short', 'cancelled', 'expired'],
    })
      .notNull()
      .default('waiting'),
    startedBy: uuid('started_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (table) => [
    unique('sales_shop_number').on(table.shopId, table.number),
    index('sales_open')
      .on(table.shopId, table.createdAt)
      .where(sql`${table.status} in ('waiting', 'part_paid')`),
    check('sales_amount_positive', sql`${table.amountKobo} > 0`),
  ],
);

/** The first answer to each request that must only happen once. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    key: uuid('key').notNull(),
    /** So the same key cannot be used for something else. */
    requestHash: text('request_hash').notNull(),
    response: jsonb('response'),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] })],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    shopId: uuid('shop_id').references(() => shops.id),
    /** Empty when an admin or our own job did it. */
    userId: uuid('user_id').references(() => users.id),
    adminId: uuid('admin_id').references(() => admins.id),
    action: text('action', {
      enum: [
        'shop_created',
        'account_opened',
        'sale_cancelled',
        'sale_part_accepted',
        'payment_matched',
        'bank_account_changed',
        'withdrawal_requested',
        'evening_payout_sent',
        'evening_payout_on',
        'evening_payout_off',
        'staff_invited',
        'invite_cancelled',
        'staff_joined',
        'staff_removed',
        'admin_signed_in',
        'reconciliation_run',
        'payment_recovered',
        'flag_reviewed',
      ],
    }).notNull(),
    /** The person or bank it was about, as they were called then. */
    about: text('about'),
    /** What the action was about, when there is a sale. */
    saleId: uuid('sale_id').references(() => sales.id),
    amountKobo: bigint('amount_kobo', { mode: 'number' }),
    createdAt: createdAt(),
  },
  (table) => [index('audit_log_shop').on(table.shopId, table.createdAt)],
);

/** Where the owner's money goes. A change adds a row, and the newest one is used. */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    bankName: text('bank_name').notNull(),
    /** Never the full number. */
    last4: text('last4').notNull(),
    /** The provider's name for this account. */
    recipientRef: text('recipient_ref').notNull(),
    /** No money goes to it before this. */
    readyAt: time('ready_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('bank_accounts_shop').on(table.shopId, table.createdAt)],
);

export const withdrawals = pgTable(
  'withdrawals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id),
    /** Empty for the evening payout. */
    requestedBy: uuid('requested_by').references(() => users.id),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    /** Kept with it, because our fee may change later and this one must be given back exactly. */
    feeKobo: bigint('fee_kobo', { mode: 'number' }).notNull(),
    reference: text('reference').notNull().unique(),
    status: text('status', { enum: ['created', 'processing', 'success', 'failed', 'reversed'] })
      .notNull()
      .default('created'),
    createdAt: createdAt(),
    sentAt: time('sent_at'),
    arrivedAt: time('arrived_at'),
    returnedAt: time('returned_at'),
    /** Why the money came back. */
    reason: text('reason'),
    /** When to ask the provider again. Empty once it has ended. */
    nextCheckAt: time('next_check_at'),
    /** Why a person must look at it. */
    reviewNote: text('review_note', { enum: ['no_answer', 'conflicting_result'] }),
    /** When the fraud checks looked at it. */
    checkedAt: time('checked_at'),
  },
  (table) => [
    index('withdrawals_shop').on(table.shopId, table.createdAt),
    index('withdrawals_unfinished')
      .on(table.nextCheckAt)
      .where(sql`${table.status} in ('created', 'processing')`),
    index('withdrawals_unchecked')
      .on(table.createdAt)
      .where(sql`${table.checkedAt} is null`),
    check('withdrawals_amounts', sql`${table.amountKobo} > 0 and ${table.feeKobo} >= 0`),
  ],
);

/** The simulator's own record of what it was asked to pay out, like simulator_accounts below. */
export const simulatorPayouts = pgTable('simulator_payouts', {
  reference: text('reference').primaryKey(),
  recipientRef: text('recipient_ref').notNull(),
  amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
  result: text('result', { enum: ['success', 'failed'] }).notNull(),
  /** Pending until this time. */
  dueAt: time('due_at').notNull(),
  /** Sent back at this time, if ever. */
  reversesAt: time('reverses_at'),
});

/** Belongs to the simulator, not to us. It stands in for the provider's own database. */
export const simulatorAccounts = pgTable('simulator_accounts', {
  shopId: uuid('shop_id').primaryKey(),
  accountNumber: text('account_number').notNull().unique(),
});

/** Also the simulator's own: every payment a customer made, whether its webhook reached us or not. */
export const simulatorPayments = pgTable(
  'simulator_payments',
  {
    reference: text('reference').primaryKey(),
    accountNumber: text('account_number').notNull(),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    senderName: text('sender_name').notNull(),
    senderBank: text('sender_bank').notNull(),
    paidAt: time('paid_at').notNull(),
  },
  (table) => [index('simulator_payments_paid').on(table.paidAt)],
);

/** One comparison of the provider's list with ours. Running a day again adds a row. */
export const reconciliationRuns = pgTable(
  'reconciliation_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    day: date('day', { mode: 'string' }).notNull(),
    provider: text('provider').notNull(),
    /** Empty for the nightly job. */
    adminId: uuid('admin_id').references(() => admins.id),
    ledger: jsonb('ledger').$type<LedgerChecks>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('reconciliation_runs_day').on(table.day, table.createdAt)],
);

export const reconciliationItems = pgTable(
  'reconciliation_items',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => reconciliationRuns.id),
    reference: text('reference').notNull(),
    providerKobo: bigint('provider_kobo', { mode: 'number' }),
    ledgerKobo: bigint('ledger_kobo', { mode: 'number' }),
    result: text('result', { enum: reconcileResults }).notNull(),
    shop: text('shop'),
  },
  (table) => [primaryKey({ columns: [table.runId, table.reference] })],
);

/** Every webhook, exactly as it arrived. */
export const providerEvents = pgTable(
  'provider_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    eventKey: text('event_key').notNull(),
    rawBody: text('raw_body').notNull(),
    status: text('status', { enum: ['received', 'done', 'ignored', 'needs_review'] })
      .notNull()
      .default('received'),
    /** Why a person must look at it. */
    note: text('note', {
      enum: [
        'unreadable',
        'unknown_account',
        'reference_reused',
        'unknown_withdrawal',
        'conflicting_result',
      ],
    }),
    receivedAt: time('received_at').notNull().defaultNow(),
    processedAt: time('processed_at'),
  },
  (table) => [
    // The first guard against a double credit: the same event is stored once.
    unique('provider_events_key').on(table.provider, table.eventKey),
    index('provider_events_waiting')
      .on(table.receivedAt)
      .where(sql`${table.status} = 'received'`),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    senderName: text('sender_name').notNull(),
    senderBank: text('sender_bank').notNull(),
    provider: text('provider').notNull(),
    providerRef: text('provider_ref').notNull(),
    status: text('status', { enum: ['not_matched', 'part_paid', 'paid'] })
      .notNull()
      .default('not_matched'),
    saleId: uuid('sale_id').references(() => sales.id),
    /** Empty when Chakam matched it by itself. */
    matchedBy: uuid('matched_by').references(() => users.id),
    /** When the customer paid, by the provider's clock. createdAt is when we recorded it. */
    paidAt: time('paid_at').notNull(),
    createdAt: createdAt(),
    /** When the fraud checks looked at it. */
    checkedAt: time('checked_at'),
  },
  (table) => [
    // The second guard: the same payment is stored once, even under a different event.
    unique('payments_provider_ref').on(table.provider, table.providerRef),
    index('payments_sale').on(table.saleId),
    index('payments_paid').on(table.provider, table.paidAt),
    index('payments_shop').on(table.shopId, table.createdAt, table.id),
    index('payments_shop_paid').on(table.shopId, table.paidAt),
    index('payments_unchecked')
      .on(table.createdAt)
      .where(sql`${table.checkedAt} is null`),
    check('payments_amount_positive', sql`${table.amountKobo} > 0`),
  ],
);

/** Something for a person to look at. The money has already moved, and a flag never changes that. */
export const flags = pgTable(
  'flags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    kind: text('kind', {
      enum: ['large_payment', 'many_payments', 'new_bank_account'],
    }).notNull(),
    /** What set it off. One of the two. */
    paymentId: uuid('payment_id').references(() => payments.id),
    withdrawalId: uuid('withdrawal_id').references(() => withdrawals.id),
    reason: jsonb('reason').$type<FlagReason>().notNull(),
    createdAt: createdAt(),
    reviewedAt: time('reviewed_at'),
    reviewedBy: uuid('reviewed_by').references(() => admins.id),
    result: text('result', { enum: ['fine', 'suspicious'] }),
    note: text('note'),
  },
  (table) => [
    // However often the checks run, the same thing is flagged once.
    uniqueIndex('flags_payment').on(table.kind, table.paymentId),
    uniqueIndex('flags_withdrawal').on(table.kind, table.withdrawalId),
    index('flags_waiting')
      .on(table.shopId)
      .where(sql`${table.reviewedAt} is null`),
    check('flags_about_one', sql`num_nonnulls(${table.paymentId}, ${table.withdrawalId}) = 1`),
  ],
);

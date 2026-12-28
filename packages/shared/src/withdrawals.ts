import { z } from 'zod';

import { pinSchema } from './auth';

/** ₦100 for each one, and ₦200,000 a day in this demo. The fee is not counted. */
export const SMALLEST_WITHDRAWAL = 10_000;
export const LARGEST_DAILY_WITHDRAWAL = 20_000_000;

/** The codes Nigerian banks use for each other. */
export const BANKS = [
  { code: '044', name: 'Access Bank' },
  { code: '011', name: 'First Bank' },
  { code: '058', name: 'GTBank' },
  { code: '999992', name: 'OPay' },
  { code: '033', name: 'UBA' },
  { code: '057', name: 'Zenith Bank' },
] as const;

/** Only made-up numbers, so nobody can enter their real account. */
export const isTestAccount = (accountNumber: string) => accountNumber.startsWith('000000');

export const newBankAccountSchema = z.object({
  bankCode: z.enum(BANKS.map(({ code }) => code)),
  accountNumber: z
    .string()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{10}$/)),
  pin: pinSchema,
});

export const bankAccountSchema = z.object({
  id: z.string(),
  bank: z.string(),
  last4: z.string(),
  /** A new account waits before money can go to it. That limits the harm of a stolen phone. */
  ready: z.boolean(),
  readyAt: z.string(),
});
export const bankAccountReplySchema = z.object({ bankAccount: bankAccountSchema });
export type BankAccount = z.infer<typeof bankAccountSchema>;

/** Everything the Withdraw screen needs, read together. */
export const withdrawalSetupSchema = z.object({
  bankAccount: bankAccountSchema.nullable(),
  availableKobo: z.int(),
  feeKobo: z.int(),
  leftTodayKobo: z.int(),
  /** Sends everything at 8:00 PM each day. */
  eveningPayout: z.boolean(),
});
export type WithdrawalSetup = z.infer<typeof withdrawalSetupSchema>;

/** The most they can receive now, after the fee and today's limit. */
export const mostToWithdraw = ({
  availableKobo,
  feeKobo,
  leftTodayKobo,
}: Pick<WithdrawalSetup, 'availableKobo' | 'feeKobo' | 'leftTodayKobo'>) =>
  Math.max(0, Math.min(availableKobo - feeKobo, leftTodayKobo));

export const newWithdrawalSchema = z.object({
  amountKobo: z.int().positive(),
  /** The account they saw when they approved. Refused if it has changed since. */
  bankAccountId: z.uuid(),
  pin: pinSchema,
});

/** Turning it on needs the PIN, because it moves money. Turning it off does not. */
export const eveningPayoutSchema = z.object({ on: z.boolean(), pin: pinSchema.optional() });

export const withdrawalStatusSchema = z.enum([
  'created',
  'processing',
  'success',
  'failed',
  'reversed',
]);
export type WithdrawalStatus = z.infer<typeof withdrawalStatusSchema>;

export const withdrawalSchema = z.object({
  id: z.string(),
  reference: z.string(),
  amountKobo: z.int().positive(),
  feeKobo: z.int(),
  status: withdrawalStatusSchema,
  bank: z.string(),
  last4: z.string(),
  /** When each stage happened. Null means it has not. */
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  arrivedAt: z.string().nullable(),
  returnedAt: z.string().nullable(),
  /** Why the money came back. */
  reason: z.string().nullable(),
});
export type Withdrawal = z.infer<typeof withdrawalSchema>;

export const withdrawalReplySchema = z.object({ withdrawal: withdrawalSchema });
export const withdrawalsSchema = z.object({ withdrawals: z.array(withdrawalSchema) });

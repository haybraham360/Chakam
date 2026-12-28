import { z } from 'zod';

// An empty value in .env means "not set".
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  PIN_PEPPER: z.string().min(32),
  PAYMENT_PROVIDER: z.enum(['simulator', 'paystack']).default('simulator'),
  SIMULATOR_WEBHOOK_SECRET: z.string().min(32),
  PAYSTACK_SECRET_KEY: optional.refine((key) => !key?.startsWith('sk_live_'), {
    message: 'Live Paystack keys are not allowed. Chakam runs on test money only.',
  }),
  PAYSTACK_WEBHOOK_SECRET: optional,
  WITHDRAWAL_FEE_KOBO: z.coerce.number().int().nonnegative().default(2500),
});

export type Config = z.infer<typeof schema>;

/** Reports which names are wrong, never their values, so secrets stay out of logs. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  return result.data;
}

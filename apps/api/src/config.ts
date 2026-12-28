import { phoneSchema } from '@chakam/shared';
import { z } from 'zod';

// An empty value in .env means "not set".
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z
  .object({
    NODE_ENV: optional,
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
    /** Where the host's proxy calls from. Private addresses, which nobody outside can have. */
    TRUSTED_PROXIES: optional.transform((value) => value ?? 'loopback,linklocal,uniquelocal'),
    WITHDRAWAL_FEE_KOBO: z.coerce.number().int().nonnegative().default(2500),
    // The public demo. Only these numbers can sign in, with the code 000000.
    DEMO_MODE: z
      .enum(['true', 'false', ''])
      .optional()
      .transform((value) => value === 'true'),
    DEMO_PHONES: optional.transform((value) => value?.split(',') ?? []).pipe(z.array(phoneSchema)),
  })
  .refine((config) => config.NODE_ENV !== 'production' || config.DEMO_MODE, {
    path: ['DEMO_MODE'],
    message: 'must be true in production, because we cannot text codes to people',
  });

export type Config = z.infer<typeof schema>;

/** Only here may we do unsafe things to make testing easy. */
export const isDevelopment = (config: Config) =>
  config.NODE_ENV !== 'production' && !config.DEMO_MODE;

/** Reports which names are wrong, never their values, so secrets stay out of logs. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  return result.data;
}

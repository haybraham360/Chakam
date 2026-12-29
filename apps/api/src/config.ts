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
    /** Railway's proxy writes who is calling, whatever the caller claims. See callerAddress. */
    ON_RAILWAY: z
      .enum(['true', 'false', ''])
      .optional()
      .transform((value) => value === 'true'),
    /** Where to send errors. Empty means nowhere. */
    SENTRY_DSN: optional,
    /** The built admin page, when the API serves it. */
    ADMIN_PAGE: optional,
    /** The web version of the app, which is on another address. Only it may call from a browser. */
    WEB_APP: optional,
    WITHDRAWAL_FEE_KOBO: z.coerce.number().int().nonnegative().default(2500),
    // The public demo. Only the two numbers in packages/shared/src/demo.ts can sign in.
    DEMO_MODE: z
      .enum(['true', 'false', ''])
      .optional()
      .transform((value) => value === 'true'),
  })
  .refine((config) => config.NODE_ENV !== 'production' || config.DEMO_MODE, {
    path: ['DEMO_MODE'],
    message: 'must be true in production, because we cannot text codes to people',
  });

export type Config = z.infer<typeof schema>;

/** Only here may we do unsafe things to make testing easy. */
export const isDevelopment = (config: Config) =>
  config.NODE_ENV !== 'production' && !config.DEMO_MODE;

/** The pretend customer and the pretend bank. In the online demo too, but never with real money. */
export const hasDemoTools = (config: Config) => config.DEMO_MODE || isDevelopment(config);

/** Reports which names are wrong, never their values, so secrets stay out of logs. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  return result.data;
}

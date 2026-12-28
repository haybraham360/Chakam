import { z } from 'zod';

/** Accepts 0803…, 234803… and +234803…, with spaces or dashes. Always gives +234803…. */
export const phoneSchema = z.string().transform((input, context) => {
  const match = /^(?:\+?234|0)([789][01]\d{8})$/.exec(input.replace(/[\s()-]/g, ''));
  if (!match) {
    context.addIssue({ code: 'custom', message: 'Enter a Nigerian mobile number' });
    return z.NEVER;
  }
  return `+234${match[1]}`;
});

export const codeSchema = z.string().regex(/^\d{6}$/);
export const pinSchema = z.string().regex(/^\d{4}$/);

/** 0000, 7777, 1234, 4321 and other simple runs are the first ones a thief tries. */
export function isWeakPin(pin: string): boolean {
  const steps = new Set<number>();
  for (let index = 1; index < pin.length; index += 1) {
    steps.add(Number(pin[index]) - Number(pin[index - 1]));
  }
  // Every digit the same, or each one higher or lower than the last.
  return steps.size === 1 && [0, 1, -1].includes([...steps][0]!);
}

export const tokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string() });
export type Tokens = z.infer<typeof tokensSchema>;

/** `code` is only there in development, where no text is sent. */
export const codeSentSchema = z.object({ sent: z.literal(true), code: codeSchema.optional() });
export type CodeSent = z.infer<typeof codeSentSchema>;

export const signInSchema = tokensSchema.extend({
  user: z.object({ phone: z.string(), hasPin: z.boolean() }),
});
export type SignIn = z.infer<typeof signInSchema>;

/** Every refused request looks like this. `message` can be shown to people as it is. */
export const apiErrorSchema = z.object({ error: z.string(), message: z.string() });

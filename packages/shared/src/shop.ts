import { z } from 'zod';

const name = (max: number) => z.string().trim().min(2).max(max);

export const createShopSchema = z.object({
  shopName: name(40),
  ownerName: name(80),
  bvn: z
    .string()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{11}$/)),
});

export const shopSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(['owner', 'staff']),
  /** Pending means the account number is still being made. */
  status: z.enum(['pending', 'active']),
  /** The name of the person asking. Staff may not have given one yet. */
  userName: z.string().nullable(),
  account: z.object({ number: z.string(), bank: z.string() }).nullable(),
});
export type Shop = z.infer<typeof shopSchema>;

/** `shop` is null for someone who has not set one up yet. */
export const currentShopSchema = z.object({ shop: shopSchema.nullable() });

/** Blessing Eze becomes Blessing. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** 9012345678 is easier to read out as 9012 345 678. */
export function groupAccountNumber(accountNumber: string): string {
  return accountNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3');
}

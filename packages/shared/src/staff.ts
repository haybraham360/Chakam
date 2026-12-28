import { z } from 'zod';

import { phoneSchema } from './auth';

export const newInviteSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
});

export const staffMemberSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string(),
  /** Their phone is connected at this moment. */
  activeNow: z.boolean(),
  lastSeenAt: z.string().nullable(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const inviteSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  expiresAt: z.string(),
});
export type Invite = z.infer<typeof inviteSchema>;

export const staffListSchema = z.object({
  staff: z.array(staffMemberSchema),
  invites: z.array(inviteSchema),
});
export type StaffList = z.infer<typeof staffListSchema>;

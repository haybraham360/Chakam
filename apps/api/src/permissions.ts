export type Role = 'owner' | 'staff';

/**
 * Who may do what. Every route behind sign-in names one of these, and the server checks it on every
 * request. The app hides buttons too, but only to be tidy: anyone can call an API without the app.
 */
export const permissions = {
  sell: ['owner', 'staff'],
  see_payments: ['owner', 'staff'],
  see_balance: ['owner'],
  withdraw: ['owner'],
  manage_staff: ['owner'],
  see_reports: ['owner'],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof permissions;

export const isAllowed = (role: Role, action: Action) =>
  (permissions[action] as readonly Role[]).includes(role);

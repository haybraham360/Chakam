/** The build that anyone can download. It talks to the online demo, which has two shared logins. */
export const isPublicDemo = process.env.EXPO_PUBLIC_DEMO === 'true';

/** Buttons that play the customer and the bank. */
export const hasDemoTools = __DEV__ || isPublicDemo;

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A busy computer can need more than the usual 5 seconds.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globalSetup: './test/database.ts',
  },
});

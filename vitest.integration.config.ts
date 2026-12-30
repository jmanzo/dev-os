import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts', 'tests/parity/**/*.test.ts'],
    testTimeout: 30_000,
    globalSetup: ['tests/support/sweep-temp-databases.ts'],
  },
});

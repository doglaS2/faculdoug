import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/web/e2e/**/*.spec.ts'],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
    globals: true,
    globalSetup: 'apps/web/e2e/support/global-setup.ts',
    setupFiles: ['apps/web/e2e/support/fixture.ts'],
    env: { FACULDOUG_PHASE: process.env.FACULDOUG_PHASE ?? '3' },
  },
});

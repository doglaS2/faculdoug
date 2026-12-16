import { defineConfig } from 'vitest/config';

/** O teste de custo do push roda sozinho, com `gc` exposto (design §17 da change add-push-notifications). */
const BUDGET_TEST = 'apps/server/src/push/budget.test.ts';

export default defineConfig({
  test: {
    env: { TZ: 'UTC' },
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-server.ts', 'packages/core/src/index.ts', '**/types.ts', '**/api-types.ts'],
      thresholds: { lines: 85, branches: 80 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['packages/**/src/**/*.test.ts', 'apps/**/src/**/*.test.{ts,tsx}', 'apps/**/scripts/**/*.test.ts', 'scripts/**/*.test.ts'],
          exclude: ['**/node_modules/**', 'apps/web/e2e/**', BUDGET_TEST],
        },
      },
      {
        extends: true,
        test: { name: 'budget', include: [BUDGET_TEST], execArgv: ['--expose-gc'] },
      },
    ],
  },
});

import { defineConfig } from 'vitest/config';

import { alias } from './vite.config.ts';

export default defineConfig({
  resolve: { alias },
  test: {
    coverage: {
      include: ['packages/domain/**/*.ts'],
      exclude: ['**/__tests__/**', '**/index.ts', '**/model.ts'],
      thresholds: { lines: 98, branches: 95 },
    },
    projects: [
      {
        extends: true,
        test: { name: 'domain', globals: true, include: ['packages/domain/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'web',
          globals: true,
          environment: 'jsdom',
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          globals: true,
          include: ['tests/{rules,integration}/*.test.ts'],
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});

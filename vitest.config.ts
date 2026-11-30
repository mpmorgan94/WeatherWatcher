import { defineConfig } from 'vitest/config';

// Unit + integration tests (no network). Live data checks: `npm run test:live`.
export default defineConfig({
  test: {
    include: ['tests/worker/**/*.test.ts', 'tests/frontend/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
});

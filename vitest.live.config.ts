import { defineConfig } from 'vitest/config';

// Hits the deployed API with real places. Override target with LIVE_URL.
export default defineConfig({
  test: {
    include: ['tests/live/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60000,
    fileParallelism: false,
  },
});

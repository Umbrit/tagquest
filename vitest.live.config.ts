import { defineConfig } from 'vitest/config';

// Live checks against public relays (needs internet). Run with: npm run test:live
export default defineConfig({
  test: {
    include: ['test/live/**/*.live.test.ts'],
    environment: 'node',
    testTimeout: 150000,
    hookTimeout: 60000,
  },
});

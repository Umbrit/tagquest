import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Live checks need the internet: run them with `npm run test:live`.
    exclude: [...configDefaults.exclude, 'test/live/**'],
    environment: 'node',
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});

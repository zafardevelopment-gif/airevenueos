import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Isolation tests share fixture tenants; parallel runs would race on them.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});

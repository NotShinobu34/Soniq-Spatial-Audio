import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    clearMocks: true,
    mockReset: true,
    globals: false,
    testTimeout: 10000,
    hookTimeout: 10000,
  },
});

import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 15000,
    hookTimeout: 25000,
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test_db',
      LOG_LEVEL: 'fatal',
      JWT_SECRET: 'a'.repeat(32),
      ENCRYPTION_KEY: 'b'.repeat(32),
      NODE_ENV: 'test',
      FORCE_MOCK_DB: 'true',
      FORCE_MOCK_REDIS: 'true',
    },
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});

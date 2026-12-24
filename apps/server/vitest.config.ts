import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 45_000, include: ['test/**/*.test.ts'], maxWorkers: 4 } });

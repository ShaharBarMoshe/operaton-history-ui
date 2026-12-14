import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Fixtures were recorded in Asia/Jerusalem (+0200 in December). Unit tests pin the zone so date-bound
// requests built by the app match the recorded query strings, and DST tests have a known transition.
process.env.TZ = 'Asia/Jerusalem';

const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) };

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['src/**/*.it.test.ts', 'node_modules/**'],
          setupFiles: ['./src/test/setup.ts'],
          restoreMocks: true,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['src/**/*.it.test.ts'],
          setupFiles: ['./src/test/it/setup.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
          // One engine, shared: keep files sequential so concurrency assertions stay meaningful.
          fileParallelism: false,
        },
      },
    ],
  },
});

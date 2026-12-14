import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against the full stack: `npm run dev` (Vite on :5173, proxying /engine-rest with Basic auth from
 * .env.local) and the running, seeded engine on :8080. An already running dev server is reused.
 * Tests compare the UI with direct REST calls made in the same test (data can change via simulate).
 */
const timezoneId = Intl.DateTimeFormat().resolvedOptions().timeZone;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // One shared engine and dev server: keep the load and the data changes predictable.
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    // The browser and the test process must agree on "today" for preset windows.
    timezoneId,
    locale: 'en-US',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /perf\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
    {
      // P10.3: the performance budget applies to the production build, not to Vite's unbundled dev server.
      name: 'perf',
      testMatch: /perf\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
        baseURL: process.env.E2E_PERF_BASE_URL ?? 'http://localhost:4173',
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'npm run dev',
          url: 'http://localhost:5173',
          reuseExistingServer: true,
          timeout: 60_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
        {
          // `vite preview` serves dist/ with the same /engine-rest proxy (vite.config.ts `preview.proxy`)
          command: 'npm run build && npx vite preview --port 4173 --strictPort',
          url: 'http://localhost:4173',
          reuseExistingServer: true,
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
      ],
});

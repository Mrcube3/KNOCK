import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the real local server and Stellar TESTNET.
// Every test is a new visitor with their own accounts, so tests can run side by
// side. LIMIT_SCALE raises the public limits, which are per address.
const BASE_URL = `http://127.0.0.1:${process.env.PORT || 8787}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 3,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // Use the full Chromium build (the default headless shell is a separate
    // download); both are installed by `npx playwright install chromium`.
    channel: 'chromium',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'npm run build && LIMIT_SCALE=20 node app/server/server.mjs',
    cwd: '..',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});

import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 2,
  use: { baseURL: process.env.GAME_TEST_URL ?? 'http://127.0.0.1:4174', trace: 'retain-on-failure', serviceWorkers: 'block' },
  webServer: process.env.GAME_TEST_URL ? undefined : {
    command: 'npm run dev -- --host 127.0.0.1 --port 4174',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'landscape-mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 844, height: 390 } } },
  ],
});

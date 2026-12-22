import { defineConfig, devices } from '@playwright/test';
import { localDbUrl } from './server/db/url.ts';

// Tests run against a separate database (market_test) on port 3100, reset and seeded at start.
const PORT = 3100;
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? localDbUrl('market_test');

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: `http://localhost:${PORT}`, channel: process.env.PW_CHANNEL ?? 'chrome', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run db:reset && npm run db:seed && npm run build:web && tsx server/index.ts',
    url: `http://localhost:${PORT}/api/health`,
    env: { PORT: String(PORT), DATABASE_URL },
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'api', testMatch: /api\/.*\.spec\.ts/ },
    { name: 'desktop', testMatch: /ui\/.*\.spec\.ts/, use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', testMatch: /ui\/.*\.spec\.ts/, use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL ?? 'chrome' } },
  ],
});

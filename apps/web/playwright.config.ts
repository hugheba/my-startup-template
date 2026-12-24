import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

/* Browser tests: `pnpm -F web test:e2e`, which first makes the production build. */
export default defineConfig({
  testDir: './e2e',
  // Not *.test.ts: Vitest would run those too.
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
  },
});

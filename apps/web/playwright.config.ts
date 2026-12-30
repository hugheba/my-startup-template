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
  use: {
    ...devices['Desktop Chrome'],
    // A host name like the ones Amplify gives out, answered by this machine: browsers
    // have special cookie rules for amplifyapp.com, and none of them show on localhost.
    baseURL: `http://dev.e2e.amplifyapp.com:${PORT}`,
    launchOptions: { args: ['--host-resolver-rules=MAP *.amplifyapp.com 127.0.0.1'] },
  },
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
  },
});

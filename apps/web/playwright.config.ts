import { defineConfig, devices } from '@playwright/test';

export const PORT = 3100;
/** The same build with tracing on, and the collector that e2e/tracing.e2e.ts starts. */
export const TRACED_PORT = 3101;
export const COLLECTOR_PORT = 3102;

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
  webServer: [
    {
      command: `pnpm exec next start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      // Only what a host can set by itself. It must not turn tracing on.
      env: {
        TRACING_COLLECTOR_URL: '',
        OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${COLLECTOR_PORT}/host`,
        OTEL_TRACES_EXPORTER: 'otlp',
      },
    },
    {
      command: `pnpm exec next start -p ${TRACED_PORT}`,
      url: `http://localhost:${TRACED_PORT}`,
      env: { TRACING_COLLECTOR_URL: `http://127.0.0.1:${COLLECTOR_PORT}` },
    },
  ],
});

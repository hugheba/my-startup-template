import { afterEach, expect, it, vi } from 'vitest';

import { register } from './instrumentation';

import { startTracing } from '@/lib/tracing';

vi.mock('@/lib/tracing', () => ({ startTracing: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(startTracing).mockClear();
});

it('starts tracing with the address of the collector', async () => {
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('TRACING_COLLECTOR_URL', 'http://jaeger:4318');
  vi.stubEnv('TRACING_COLLECTOR_HEADERS', 'x-key=1');
  await register();
  expect(startTracing).toHaveBeenCalledExactlyOnceWith('http://jaeger:4318', 'x-key=1');
});

// A host can set the standard variables by itself. They must not turn tracing on.
it.each([undefined, ''])('does nothing when the address is %j', async (address) => {
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('TRACING_COLLECTOR_URL', address);
  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://host-collector:4318');
  vi.stubEnv('OTEL_TRACES_EXPORTER', 'otlp');
  await register();
  expect(startTracing).not.toHaveBeenCalled();
});

it('does nothing outside the Node.js runtime, where the SDK does not work', async () => {
  vi.stubEnv('NEXT_RUNTIME', 'edge');
  vi.stubEnv('TRACING_COLLECTOR_URL', 'http://jaeger:4318');
  await register();
  expect(startTracing).not.toHaveBeenCalled();
});

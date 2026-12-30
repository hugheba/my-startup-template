// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ProxyTracerProvider } from '@opentelemetry/api';
import { context, propagation, trace } from '@opentelemetry/api';
import type { TracerProvider } from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { register } from '@/instrumentation';

/** A collector that keeps each request it gets. */
const requests: { url?: string; body: string }[] = [];
const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    requests.push({ url: request.url, body });
    response.setHeader('content-type', 'application/json').end('{}');
  });
});
let address: string;

beforeEach(async () => {
  requests.length = 0;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  // What a host can set by itself.
  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', `${address}/host`);
  vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', `${address}/host`);
  vi.stubEnv('OTEL_TRACES_EXPORTER', 'otlp');
  vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'host.name=SECRET');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  trace.disable();
  context.disable();
  propagation.disable();
  await new Promise((done) => server.close(done));
});

function visit() {
  const span = trace.getTracer('next.js').startSpan('GET /u/[id]', {
    attributes: { 'http.route': '/u/[id]', 'http.target': '/u/SECRET?token=SECRET' },
  });
  span.recordException(new Error('SECRET'));
  span.end();
  return span;
}

it('sends the trace to our address only, without the secret parts', async () => {
  vi.stubEnv('TRACING_COLLECTOR_URL', address);
  await register();
  const span = visit();

  const provider = (trace.getTracerProvider() as ProxyTracerProvider).getDelegate();
  await (provider as TracerProvider).shutdown();
  expect(requests.map(({ url }) => url)).toEqual(['/v1/traces']);
  expect(requests[0]?.body).toContain(span.spanContext().traceId);
  expect(requests[0]?.body).toContain('/u/[id]');
  expect(requests[0]?.body).not.toContain('SECRET');
});

it('records and sends nothing without our address', async () => {
  vi.stubEnv('TRACING_COLLECTOR_URL', undefined);
  await register();
  expect(visit().isRecording()).toBe(false);
  await new Promise((done) => setTimeout(done, 200));
  expect(requests).toEqual([]);
});

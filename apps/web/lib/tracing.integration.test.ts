// @vitest-environment node
import type { IncomingHttpHeaders } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ProxyTracerProvider } from '@opentelemetry/api';
import { context, propagation, trace } from '@opentelemetry/api';
import type { TracerProvider } from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { register } from '@/instrumentation';

/** A collector that keeps each request it gets. */
const requests: { url?: string; headers: IncomingHttpHeaders; body: string }[] = [];
let answer: 'at once' | 'never ends' | 'refused' = 'at once';
const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    requests.push({ url: request.url, headers: request.headers, body });
    if (answer === 'never ends') return response.write('{');
    response.statusCode = answer === 'refused' ? 401 : 200;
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
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'authorization=HOST-KEY');
  vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_HEADERS', 'x-host-key=HOST-KEY');
  vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'host.name=SECRET');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  answer = 'at once';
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

const stop = () =>
  ((trace.getTracerProvider() as ProxyTracerProvider).getDelegate() as TracerProvider).shutdown();

it('sends the trace to our address only, without the secret parts', async () => {
  vi.stubEnv('TRACING_COLLECTOR_URL', address);
  await register();
  const span = visit();

  await stop();
  expect(requests.map(({ url }) => url)).toEqual(['/v1/traces']);
  expect(requests[0]?.body).toContain(span.spanContext().traceId);
  expect(requests[0]?.body).toContain('/u/[id]');
  expect(requests[0]?.body).not.toContain('SECRET');
});

it('sends our headers, and never the keys that the host has for its own collector', async () => {
  vi.stubEnv('TRACING_COLLECTOR_URL', `${address}/in/?tenant=a `);
  vi.stubEnv('TRACING_COLLECTOR_HEADERS', 'authorization=Bearer%20OUR-KEY,x-team=web');
  await register();
  visit();

  await stop();
  expect(requests.map(({ url }) => url)).toEqual(['/in/v1/traces?tenant=a']);
  expect(requests[0]?.headers).toMatchObject({ authorization: 'Bearer OUR-KEY', 'x-team': 'web' });
  expect(JSON.stringify(requests[0]?.headers)).not.toContain('HOST-KEY');
});

it('closes the connection to a collector that does not finish its answer', async () => {
  answer = 'never ends';
  const signal = AbortSignal.timeout(300);
  const limit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
  const closed = new Promise((done) =>
    server.once('connection', (socket) => socket.once('close', done)),
  );
  vi.stubEnv('TRACING_COLLECTOR_URL', address);
  await register();
  visit();

  await stop();
  await closed;
  expect(limit).toHaveBeenCalledExactlyOnceWith(10_000);
});

it('loses the trace, and nothing else, when the collector refuses it', async () => {
  answer = 'refused';
  vi.stubEnv('TRACING_COLLECTOR_URL', address);
  await register();
  visit();
  await expect(stop()).rejects.toThrow('The collector answered 401');
});

it.each([
  ['the collector has no TLS', 'https:', ''],
  ['a header is not valid', 'http:', 'authorization=a%0Ab'],
])('sends nothing when %s', async (_, protocol, headers) => {
  vi.stubEnv('TRACING_COLLECTOR_URL', address.replace('http:', protocol));
  vi.stubEnv('TRACING_COLLECTOR_HEADERS', headers);
  await register();
  visit();
  await expect(stop()).rejects.toThrow();
  expect(requests).toEqual([]);
});

it('records and sends nothing without our address', async () => {
  vi.stubEnv('TRACING_COLLECTOR_URL', undefined);
  await register();
  expect(visit().isRecording()).toBe(false);
  await new Promise((done) => setTimeout(done, 200));
  expect(requests).toEqual([]);
});

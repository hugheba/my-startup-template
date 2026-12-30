// @vitest-environment node
import { EventEmitter } from 'node:events';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

import { context, createTraceState, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { safeSpan, startTracing } from './tracing';

vi.mock('node:http', () => ({ request: vi.fn() }));
vi.mock('node:https', () => ({ request: vi.fn() }));

/** One span with the shape that Next.js records, and a visitor's trace state as its parent. */
function record(
  name: string,
  attributes: Record<string, string | number | boolean>,
  error?: Error,
): ReadableSpan {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  const parent = trace.setSpanContext(context.active(), {
    traceId: '0af7651916cd43dd8448eb211c80319c',
    spanId: 'b7ad6b7169203331',
    traceFlags: 1,
    isRemote: true,
    traceState: createTraceState('vendor=SECRET'),
  });
  const link = { context: { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: 1 } };
  const options = { attributes, links: [{ ...link, attributes: { note: 'SECRET' } }] };
  const span = provider.getTracer('next.js').startSpan(name, options, parent);
  span.addEvent('cache?key=SECRET');
  if (error) {
    span.recordException(error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
  }
  span.end();
  return exporter.getFinishedSpans()[0]!;
}

/** Everything in the span that the exporter sends. */
function text(span: ReadableSpan): string {
  const { name, attributes, status, events, links } = span;
  const states = [span.spanContext(), span.parentSpanContext].map((c) =>
    c?.traceState?.serialize(),
  );
  return JSON.stringify([name, attributes, status, events, links, states]);
}

afterEach(() => {
  trace.disable();
  context.disable();
  propagation.disable();
  vi.restoreAllMocks();
});

describe('safeSpan', () => {
  it('keeps the route of a request, and drops its address', () => {
    const raw = record('GET /u/[id]', {
      'next.span_name': 'GET /u/[id]',
      'next.span_type': 'BaseServer.handleRequest',
      'http.method': 'GET',
      'http.target': '/u/SECRET?token=SECRET',
      'http.status_code': 200,
      'http.route': '/u/[id]',
      'next.segment': '__PAGE__?{"token":"SECRET"}',
    });
    expect(text(raw)).toContain('SECRET');

    const span = safeSpan(raw);
    expect(text(span)).not.toContain('SECRET');
    expect(span.name).toBe('GET /u/[id]');
    expect(span.attributes).toEqual({
      'next.span_type': 'BaseServer.handleRequest',
      'http.method': 'GET',
      'http.status_code': 200,
      'http.route': '/u/[id]',
    });
    expect(span.spanContext().traceId).toBe(raw.spanContext().traceId);
    expect(span.parentSpanContext?.spanId).toBe('b7ad6b7169203331');
  });

  it('keeps the host of a fetch, and drops the rest of its address', () => {
    const url = 'https://user:SECRET@api.example.test/v1/SECRET?token=SECRET';
    const span = safeSpan(
      record(`fetch GET ${url}`, {
        'next.span_name': `fetch GET ${url}`,
        'http.url': url,
        'http.method': 'GET',
        'net.peer.name': 'api.example.test',
      }),
    );
    expect(text(span)).not.toContain('SECRET');
    expect(span.name).toBe('fetch GET [url]');
    expect(span.attributes).toEqual({ 'http.method': 'GET', 'net.peer.name': 'api.example.test' });
  });

  it('keeps the type of an error, and drops its message and stack', () => {
    const span = safeSpan(record('render', {}, new TypeError('no user SECRET@example.test')));
    expect(text(span)).not.toContain('SECRET');
    expect(span.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(span.events.map(({ name, attributes }) => ({ name, attributes }))).toEqual([
      { name: 'cache', attributes: {} },
      { name: 'exception', attributes: { 'exception.type': 'TypeError' } },
    ]);
  });

  it.each(['GET /search?q=SECRET', 'GET /search?q=a\nSECRET'])(
    'drops a query from the name %j',
    (name) => {
      expect(safeSpan(record(name, {})).name).toBe('GET /search');
    },
  );

  it('drops the whole address of a data: fetch, which can contain spaces', () => {
    expect(safeSpan(record('fetch GET data:text/plain,my SECRET', {})).name).toBe(
      'fetch GET [url]',
    );
  });

  it.each([
    ['TypeError', 'TypeError'],
    ['ECONNREFUSED', 'ECONNREFUSED'],
    ['ERR_INVALID_URL', 'ERR_INVALID_URL'],
    ['404', '404'],
    ['user SECRET@example.test', 'Error'],
  ])('sends the error name or code %j as %j', (raw, sent) => {
    const named = Object.assign(new Error('x'), { name: raw });
    const coded = Object.assign(new Error('x'), { code: raw });
    for (const error of [named, coded]) {
      const span = safeSpan(record('render', { 'error.type': raw }, error));
      expect(span.attributes).toEqual({ 'error.type': sent });
      expect(span.events.at(-1)?.attributes).toEqual({ 'exception.type': sent });
    }
  });

  it('drops what a library adds to a route or to its own description', () => {
    const provider = new TracerProvider();
    const scope = { schemaUrl: 'https://example.test/?SECRET' };
    const raw = provider.getTracer('library', '1.0.0', scope).startSpan('GET', {
      attributes: { 'http.route': '/u/[id]?token=SECRET' },
    }) as unknown as ReadableSpan;
    const span = safeSpan(raw);
    expect(span.attributes).toEqual({ 'http.route': '/u/[id]' });
    expect(span.instrumentationScope).toEqual({ name: 'library' });
  });

  it('accepts a span without a parent', () => {
    const raw = record('root', {});
    expect(
      safeSpan({ ...raw, spanContext: raw.spanContext, parentSpanContext: undefined }),
    ).toEqual(expect.objectContaining({ parentSpanContext: undefined }));
  });
});

describe('startTracing', () => {
  it.each([
    ['http://collector.example.test:4318/', httpRequest, 200],
    ['https://collector.example.test/', httpsRequest, 200],
    ['https://collector.example.test/', httpsRequest, 503],
  ])('sends each span through safeSpan to %s', async (address, request, statusCode) => {
    let body = '';
    vi.mocked(request).mockImplementationOnce(() => {
      const sent = Object.assign(new EventEmitter(), {
        end(data: Uint8Array) {
          body = new TextDecoder().decode(data);
          sent.emit('response', { statusCode, resume: vi.fn() });
        },
      });
      return sent as unknown as ReturnType<typeof httpRequest>;
    });
    const provider = startTracing(address, 'x-key=1');
    trace
      .getTracer('test')
      .startSpan('GET', { attributes: { 'http.method': 'GET', 'http.target': '/?SECRET' } })
      .end();

    const stopped = provider?.shutdown();
    if (statusCode === 200) await stopped;
    else await expect(stopped).rejects.toThrow('The collector answered 503');
    expect(request).toHaveBeenLastCalledWith(
      new URL(`${address}v1/traces`),
      expect.objectContaining({
        method: 'POST',
        headers: { 'x-key': '1', 'content-type': 'application/json' },
      }),
    );
    expect(body).toContain('http.method');
    expect(body).not.toContain('SECRET');
  });

  it("does not pass on the text of a visitor's trace headers", () => {
    const provider = startTracing('http://collector.example.test:4318');
    const traceId = 'a'.repeat(32);
    const visitor = propagation.extract(context.active(), {
      traceparent: `00-${traceId}-${'b'.repeat(16)}-01`,
      tracestate: 'vendor=SECRET',
      baggage: 'user=SECRET',
    });
    const span = trace.getTracer('test').startSpan('GET', {}, visitor);
    const headers = {};
    propagation.inject(trace.setSpan(visitor, span), headers);
    expect(headers).toEqual({ traceparent: `00-${traceId}-${span.spanContext().spanId}-01` });
    void provider?.shutdown().catch(() => undefined);
  });

  it('records a request when the visitor asks for no trace', () => {
    const provider = startTracing('http://collector.example.test:4318');
    const carrier = { traceparent: `00-${'a'.repeat(32)}-${'b'.repeat(16)}-00` };
    const visitor = propagation.extract(context.active(), carrier);
    expect(trace.getTracer('test').startSpan('GET', {}, visitor).isRecording()).toBe(true);
    void provider?.shutdown().catch(() => undefined);
  });

  it('accepts an address with a space at the end, and does not stop the server', () => {
    const provider = startTracing('http://collector.example.test:4318 ');
    expect(provider).toBeDefined();
    void provider?.shutdown();
  });

  it.each(['jaeger:4318', 'user:SECRET', 'ftp://collector.example.test'])(
    'stays off for the address %j, and does not log it',
    (address) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(startTracing(address)).toBeUndefined();
      expect(trace.getTracer('test').startSpan('GET').isRecording()).toBe(false);
      expect(log).toHaveBeenCalledExactlyOnceWith(expect.not.stringContaining(address));
    },
  );
});

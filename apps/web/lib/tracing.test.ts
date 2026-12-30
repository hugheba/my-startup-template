// @vitest-environment node
import { context, createTraceState, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { safeSpan, startTracing } from './tracing';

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

  it('accepts a span without a parent', () => {
    const raw = record('root', {});
    expect(
      safeSpan({ ...raw, spanContext: raw.spanContext, parentSpanContext: undefined }),
    ).toEqual(expect.objectContaining({ parentSpanContext: undefined }));
  });
});

describe('startTracing', () => {
  it('sends each span through safeSpan', async () => {
    const send = vi
      .spyOn(OTLPTraceExporter.prototype, 'export')
      .mockImplementation((_spans, done) => done({ code: 0 }));
    const provider = startTracing('http://collector.example.test:4318/');

    trace
      .getTracer('test')
      .startSpan('GET', { attributes: { 'http.target': '/?SECRET' } })
      .end();
    await provider?.forceFlush();
    await provider?.shutdown();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].map(({ attributes }) => attributes)).toEqual([{}]);
  });

  it('records a request when the visitor asks for no trace', () => {
    const provider = startTracing('http://collector.example.test:4318');
    const carrier = { traceparent: `00-${'a'.repeat(32)}-${'b'.repeat(16)}-00` };
    const visitor = propagation.extract(context.active(), carrier);
    expect(trace.getTracer('test').startSpan('GET', {}, visitor).isRecording()).toBe(true);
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

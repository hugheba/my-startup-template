import type { Attributes, SpanContext } from '@opentelemetry/api';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

/* The only attributes that leave the server. Next.js also records the full URL of each request
 * and each fetch, so an attribute that is not in this list is dropped. Before you add one, make
 * sure that a visitor cannot put a value in it. See docs/tracing.md. */
const SAFE_ATTRIBUTES = new Set([
  'error.type',
  'exception.type',
  'http.method',
  'http.route',
  'http.status_code',
  'net.peer.name',
  'net.peer.port',
  'next.clientComponentLoadCount',
  'next.page',
  'next.route',
  'next.rsc',
  'next.span_type',
]);

function safeAttributes(attributes: Attributes | undefined): Attributes {
  return Object.fromEntries(
    Object.entries(attributes ?? {}).filter(([key]) => SAFE_ATTRIBUTES.has(key)),
  );
}

// A fetch span has the full URL in its name.
function safeName(name: string): string {
  return name.replace(/\w+:\/\/\S*/g, '[url]').replace(/\?.*/s, '');
}

// Without `traceState`: the visitor's request can set it to any text.
function safeContext({ traceId, spanId, traceFlags, isRemote }: SpanContext): SpanContext {
  return { traceId, spanId, traceFlags, isRemote };
}

/** A copy of the span with only what may leave the server. */
export function safeSpan(span: ReadableSpan): ReadableSpan {
  const spanContext = safeContext(span.spanContext());
  return {
    name: safeName(span.name),
    kind: span.kind,
    spanContext: () => spanContext,
    parentSpanContext: span.parentSpanContext && safeContext(span.parentSpanContext),
    startTime: span.startTime,
    endTime: span.endTime,
    duration: span.duration,
    ended: span.ended,
    // Without the message: error text can contain anything. The server log has it.
    status: { code: span.status.code },
    attributes: safeAttributes(span.attributes),
    events: span.events.map((event) => ({
      name: safeName(event.name),
      time: event.time,
      attributes: safeAttributes(event.attributes),
    })),
    links: [],
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

/** Sends the traces of this server to `collector`, for example `http://jaeger:4318`. */
export function startTracing(collector: string): TracerProvider | undefined {
  if (!URL.canParse(collector) || !/^https?:$/.test(new URL(collector).protocol)) {
    // Not the value: it can contain a password.
    console.error('TRACING_COLLECTOR_URL is not an http(s) address. Tracing is off.');
    return undefined;
  }

  const otlp = new OTLPTraceExporter({ url: `${collector.replace(/\/+$/, '')}/v1/traces` });
  const exporter: SpanExporter = {
    export: (spans, done) => otlp.export(spans.map(safeSpan), done),
    shutdown: () => otlp.shutdown(),
  };
  const provider = new TracerProvider({
    // Only the name: nothing about the machine or the process.
    resource: resourceFromAttributes({ 'service.name': 'web' }),
    // The default lets a visitor's request header decide that its trace is not recorded.
    sampler: new AlwaysOnSampler(),
    // shortcut: spans wait up to 5 seconds, so a server that stops or sleeps loses the last ones;
    // send them at the end of each request when a serverless host needs all traces.
    spanProcessors: [new BatchSpanProcessor({ exporter })],
  });

  context.setGlobalContextManager(new AsyncLocalStorageContextManager());
  // Next.js uses this to keep the spans of one request together. No baggage: it is visitor text.
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  return provider;
}

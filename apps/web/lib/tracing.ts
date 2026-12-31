import { request as httpRequest, validateHeaderName, validateHeaderValue } from 'node:http';
import { request as httpsRequest } from 'node:https';

import type {
  Attributes,
  AttributeValue,
  Context,
  SpanContext,
  TextMapGetter,
} from '@opentelemetry/api';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { ExportResultCode, W3CTraceContextPropagator } from '@opentelemetry/core';
import { JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

/* The only attributes that leave the server. Next.js also records the full URL of each request
 * and each fetch, so an attribute that is not in this list is dropped. Before you add one, make
 * sure that a visitor cannot put a value in it. Not `next.route`: with NEXT_OTEL_VERBOSE it can be
 * the real path. See docs/tracing.md. */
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
  'next.rsc',
  'next.span_type',
]);

// A status, a class name or a system code. The name and code of an error can be any text.
const SAFE_ERROR_TYPE = /^(\d{3}|[A-Z][A-Za-z]*(Error|Exception)|E[A-Z]+|(UND_)?ERR_[A-Z\d_]+)$/;

function safeValue(key: string, value: AttributeValue | undefined) {
  if (typeof value !== 'string') return value;
  if (/^(error|exception)\.type$/.test(key)) return SAFE_ERROR_TYPE.test(value) ? value : 'Error';
  return value.replace(/\?.*/s, '');
}

function safeAttributes(attributes: Attributes | undefined): Attributes {
  return Object.fromEntries(
    Object.entries(attributes ?? {})
      .filter(([key, value]) => SAFE_ATTRIBUTES.has(key) && !Array.isArray(value))
      .map(([key, value]) => [key, safeValue(key, value)]),
  );
}

// A fetch span has the full URL in its name. A `data:` URL can contain spaces, so cut to the end.
function safeName(name: string): string {
  return name.replace(/\b[a-z][a-z\d+.-]*:.*/is, '[url]').replace(/\?.*/s, '');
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
    instrumentationScope: { name: span.instrumentationScope.name },
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

/* Next.js uses this to keep the spans of one request together. It does not read `tracestate` or
 * baggage: they are visitor text, and would go on to each service that gets our context. */
class TraceParentPropagator extends W3CTraceContextPropagator {
  override extract(to: Context, carrier: unknown, getter: TextMapGetter): Context {
    return super.extract(to, carrier, {
      ...getter,
      get: (from, key) => (key === 'traceparent' ? getter.get(from, key) : undefined),
    });
  }
}

/* Not the exporter of OpenTelemetry: it adds the `OTEL_` headers of the host, which can hold a key
 * for another collector, and it has no limit for the total time of a request. */
function send(url: URL, headers: Record<string, string>, spans: ReadableSpan[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    request(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
      .on('response', (response) => {
        response
          .on('error', reject)
          .on('end', () => {
            if (response.statusCode === 200) resolve();
            else reject(new Error(`The collector answered ${response.statusCode}`));
          })
          .resume();
      })
      .on('error', reject)
      .end(JsonTraceSerializer.serializeRequest(spans));
  });
}

/** Reads `name=value,name=value` with URL encoding. Throws when a part is not valid. */
function readHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of text.split(',').filter((part) => part.trim())) {
    const [name = '', ...value] = pair.split('=');
    const decoded = decodeURIComponent(value.join('=').trim());
    validateHeaderName(name.trim());
    validateHeaderValue(name.trim(), decoded);
    if (!decoded) throw new Error('A header has no value');
    headers[name.trim()] = decoded;
  }
  return headers;
}

/**
 * Sends the traces of this server to `collector`, for example `http://jaeger:4318`.
 * `headers` has the form `name=value,name=value`, with URL encoding.
 */
export function startTracing(collector: string, headers = ''): TracerProvider | undefined {
  const url = URL.canParse(collector) ? new URL(collector) : undefined;
  if (!url || !/^https?:$/.test(url.protocol)) {
    // Not the value: it can contain a password.
    console.error('TRACING_COLLECTOR_URL is not an http(s) address. Tracing is off.');
    return undefined;
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/v1/traces`;

  let collectorHeaders: Record<string, string>;
  try {
    collectorHeaders = readHeaders(headers);
  } catch {
    console.error('TRACING_COLLECTOR_HEADERS is not valid. Tracing is off.');
    return undefined;
  }
  const hasKey = url.username || url.password || Object.keys(collectorHeaders).length > 0;
  if (hasKey && url.protocol !== 'https:') {
    console.error('A collector that needs a key must have an https address. Tracing is off.');
    return undefined;
  }

  // The batch processor can start a request while others wait. Four hold its whole queue.
  let open = 0;
  const exporter: SpanExporter = {
    export: (spans, done) => {
      if (open === 4) {
        done({ code: ExportResultCode.FAILED });
        return;
      }
      open++;
      send(url, collectorHeaders, spans.map(safeSpan))
        .finally(() => open--)
        .then(
          () => done({ code: ExportResultCode.SUCCESS }),
          (error: Error) => done({ code: ExportResultCode.FAILED, error }),
        );
    },
    shutdown: () => Promise.resolve(),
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
  propagation.setGlobalPropagator(new TraceParentPropagator());
  trace.setGlobalTracerProvider(provider);
  return provider;
}

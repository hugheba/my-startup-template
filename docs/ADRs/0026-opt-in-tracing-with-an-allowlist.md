# ADR-0026: Opt-in tracing with the OpenTelemetry SDK and an allowlist

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A trace shows what the server did for one request, step by step, with the time of each step (a span). Next.js makes these spans itself, but it needs an SDK that sends them somewhere. [Its guide](https://nextjs.org/docs/app/guides/open-telemetry) gives two ways: the package `@vercel/otel`, or the OpenTelemetry SDK for Node.js.

Two facts were measured with Next.js 16.5.3. First, its spans contain private data: the full address of each request with its query, the full address of each `fetch`, and the message and stack of each error. Second, a host can set the standard `OTEL_` variables by itself, for example to collect traces of its own.

## Decision

**The OpenTelemetry SDK, not `@vercel/otel`.** There are three reasons:

- `@vercel/otel` 2.3.0 also turns itself on from variables that the host sets (`VERCEL_OTEL_ENDPOINTS`, `OTEL_EXPORTER_OTLP_ENDPOINT`). Here, only the project may turn tracing on.
- It needs version 2 of the OpenTelemetry packages, which are deprecated in favour of version 3.
- Its advantage is the Edge runtime, and nothing here runs there. In Next.js 16, `proxy.ts` runs on Node.js.

**The separate packages, not `@opentelemetry/sdk-node`.** That package also has metrics, logs and more exporters, and it takes its settings from the `OTEL_` variables.

**A few lines of our own send the spans, not `@opentelemetry/exporter-trace-otlp-http`.** That exporter always adds the headers in the `OTEL_` variables, so a key that the host has for its own collector would go to ours. It also has no limit for the total time of a request. The format still comes from `@opentelemetry/otlp-transformer`. There is no retry: a trace that fails is lost.

**One variable of our own, `TRACING_COLLECTOR_URL`, turns it on.** Without it, the tracing code is not loaded. The standard variables do not turn it on, and do not change the address or the headers.

**An allowlist decides what leaves the server.** An attribute that is not in the list is dropped. A list of forbidden names was the alternative, but it lets each new attribute of Next.js or of a library out until somebody sees it.

## Consequences

A new attribute does not appear in the traces until somebody adds it to the list in `apps/web/lib/tracing.ts`. The message of an error is in the server log only.

There are six packages to update together, because OpenTelemetry pins its parts to each other.

Spans wait up to 5 seconds and go out in groups. A server that stops, or a serverless host that sleeps after the response, can lose the last ones.

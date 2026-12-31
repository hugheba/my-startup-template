# Tracing with OpenTelemetry and Jaeger

A **trace** shows what the server did for one request: each step (a **span**), with its time and its result. Use it to find out why a page is slow, or which call fails. [OpenTelemetry](https://opentelemetry.io/docs/) is the standard format, and [Jaeger](https://www.jaegertracing.io/docs/latest/) is a program that shows the traces.

**Both parts are off by default.** The app records and sends nothing until you set `TRACING_COLLECTOR_URL`. Why it is built like this: [ADR-0026](ADRs/0026-opt-in-tracing-with-an-allowlist.md).

## Turn it on in the dev container

1. In [`.devcontainer/.env`](../.devcontainer/.env), add `jaeger` to the list: `COMPOSE_PROFILES=postgres,jaeger`.
2. [Recreate the stack](../AGENTS.md#when-a-host-port-is-already-in-use). A change does not reach a stack that already runs.
3. In `apps/web/.env.local`, add `TRACING_COLLECTOR_URL=http://jaeger:4318`. A variable in your shell does not work with `pnpm dev`, because Turborepo hides it.
4. Run `pnpm dev`, open a page, and wait 5 seconds. Then open <http://localhost:20014> and select the service `web`.

| Thing                               | Value                                                   |
| ----------------------------------- | ------------------------------------------------------- |
| Web page and API, from your machine | <http://localhost:20014> (bound to loopback only)       |
| Web page and API, inside the stack  | `http://jaeger:16686`                                   |
| Collector (receives the traces)     | `http://jaeger:4318`, only inside the stack             |
| Data                                | in memory: the traces are gone when the container stops |

The dashboard always shows the Jaeger tile. While the profile is off, its status is a red 500 and its link does not open. To remove it, delete `jaeger:16686` from `forwardPorts` and `portsAttributes`, delete `Jaeger collector` from `services.extra.yaml`, and run `pnpm dashboard:sync`.

## What leaves the server

[`lib/tracing.ts`](../apps/web/lib/tracing.ts) copies each span and keeps only a short list of attributes. This was measured with Next.js 16.5.3, with a secret in each part of a request:

| Span of Next.js                                     | It records                                                 | What is sent                  |
| --------------------------------------------------- | ---------------------------------------------------------- | ----------------------------- |
| `GET /u/[id]` (the request), `GET` (with the proxy) | method, route, status, **full path and query**             | method, route pattern, status |
| `middleware GET` (the proxy)                        | method, **real path** without the query                    | method                        |
| `fetch GET https://…`                               | method, host, port, **full address with the query**        | method, host, port            |
| `render route (app)`, `executing api route (app)`   | route, and for an error its type, **message and stack**    | route in the name, error type |
| `generateMetadata`, `resolve page components`       | route or page pattern                                      | the page pattern, if any      |
| `rendering page` (only with `NEXT_OTEL_VERBOSE=1`)  | **real path** in `next.route`                              | only the name of the span     |
| `resolve segment modules`                           | name of the segment                                        | only the name of the span     |
| `build component tree`, `start response`, `load …`  | nothing about the visitor                                  | the same                      |
| each span                                           | **`tracestate` text from the visitor's request**, trace ID | trace ID only                 |

The type of an error is sent only when it looks like a class name or a system code, for example `TypeError` or `ECONNREFUSED`. All other text becomes `Error`. The trace headers of a visitor give only the trace ID: `tracestate` and baggage do not go on to other services.

Next.js itself records no headers, cookies, request bodies, client address or user agent. The list keeps them out also when a library adds them.

- **A 404 has no route.** You see that it happened, but not for which path.
- **The message of an error is only in the server log.** Use the time and the route to find it.
- **Do not put private data in the name or the route of your own span.** The code removes addresses and queries from names, and nothing else.
- **To send one more attribute,** add it to `SAFE_ATTRIBUTES`, and only when a visitor cannot put a value in it. Add a test with a secret value.

## Database queries

They do not show up today, because the template has no database code. Each database library needs one more package, which is not installed: for example `@opentelemetry/instrumentation-pg` for `pg`, or `@prisma/instrumentation` for Prisma. A library that calls its service with `fetch`, such as `supabase-js`, shows up without a package, as a `fetch` span with the host only.

The allowlist drops the text of the query. Keep it like that, because a query can contain personal data.

## In production

Without `TRACING_COLLECTOR_URL`, production sends nothing, also when the host sets the standard `OTEL_` variables. To turn it on, set the variable to the address of a collector without `/v1/traces`, and read these points first:

- **A collector at another company is a new service.** Describe it in the privacy policy, as for each new service.
- **For a collector that needs a key,** set `TRACING_COLLECTOR_HEADERS`, for example `Authorization=Bearer%20<key>`, with an `https` address: with `http`, or when a part is not valid, tracing stays off and the server log says why. It is a secret, so use a key that can only send traces. On Amplify, each person who can read the build output can read it, and AWS advises against secrets there. The standard `OTEL_EXPORTER_OTLP_HEADERS` is not read, because a host can put the key of its own collector in it.
- **Every request is recorded.** For a busy site, use another sampler in `lib/tracing.ts`.
- **When the server stops, the last traces are lost,** because spans go out every 5 seconds. A serverless host can also sleep after each response.
- **When the collector does not answer,** the app continues to work and the traces are lost without a message. Each attempt ends after 10 seconds, and at most 4096 spans are in memory: 2048 in the queue and 4 requests of 512.

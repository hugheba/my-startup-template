// Runs once when the server starts. Without the address, the tracing code is not even loaded.
export async function register() {
  const collector = process.env.TRACING_COLLECTOR_URL;
  if (process.env.NEXT_RUNTIME === 'nodejs' && collector) {
    const { startTracing } = await import('./lib/tracing');
    startTracing(collector, process.env.TRACING_COLLECTOR_HEADERS);
  }
}

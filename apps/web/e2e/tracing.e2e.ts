import { createServer } from 'node:http';

import { expect, test } from '@playwright/test';

import { COLLECTOR_PORT, PORT, TRACED_PORT } from '../playwright.config';

/* The production build, with a collector that keeps what it gets. */

const SECRET = 'e2e-secret';
const VISIT = {
  headers: {
    authorization: `Bearer ${SECRET}`,
    cookie: `session=${SECRET}`,
    'user-agent': SECRET,
    'x-forwarded-for': '203.0.113.9',
    traceparent: `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`,
    tracestate: `vendor=${SECRET}`,
    baggage: `user=${SECRET}`,
  },
};

test('sends traces only to our address, without the private parts of a request', async ({
  request,
}) => {
  const received: { url?: string; body: string }[] = [];
  const collector = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ url: req.url, body });
      res.setHeader('content-type', 'application/json').end('{}');
    });
  });
  await new Promise<void>((done) => collector.listen(COLLECTOR_PORT, '127.0.0.1', done));

  // Both servers get the same requests. Only the second one has TRACING_COLLECTOR_URL.
  for (const port of [PORT, TRACED_PORT]) {
    const server = `http://localhost:${port}`;
    await request.get(`${server}/privacy?token=${SECRET}`, VISIT);
    await request.get(`${server}/missing/${SECRET}?token=${SECRET}`, VISIT);
    await request.post(`${server}/?token=${SECRET}`, { ...VISIT, data: SECRET });
  }

  const sent = () => received.map(({ body }) => body).join('\n');
  // The server sends every 5 seconds. A 404 has no route, so its status shows that it is there.
  await expect.poll(sent, { timeout: 20_000 }).toContain('"GET /privacy"');
  await expect.poll(sent, { timeout: 20_000 }).toContain('"intValue":404');
  // Longer than one send of the server without our address, if it did send.
  await new Promise((done) => setTimeout(done, 6000));
  await new Promise((done) => collector.close(done));

  expect(new Set(received.map(({ url }) => url))).toEqual(new Set(['/v1/traces']));
  expect(sent()).not.toContain(SECRET);
  expect(sent()).not.toContain('203.0.113.9');
});

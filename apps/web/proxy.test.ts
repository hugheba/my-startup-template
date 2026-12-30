// @vitest-environment node
import { NextRequest } from 'next/server';
import { expect, it } from 'vitest';

import { config, proxy } from './proxy';

it('lets a request continue to the page', () => {
  const response = proxy(new NextRequest('https://example.com/'));
  expect(response.status).toBe(200);
  expect(response.headers.get('x-middleware-next')).toBe('1');
});

// A check that a project adds here, such as sign-in, must run for pages and not for static files.
it.each([
  ['/', true],
  ['/privacy', true],
  ['/api/orders', true],
  ['/_next/static/chunks/main.js', false],
  ['/_next/image', false],
  ['/favicon.ico', false],
])('for %s, runs: %s', (path, runs) => {
  expect(config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(path))).toBe(runs);
});

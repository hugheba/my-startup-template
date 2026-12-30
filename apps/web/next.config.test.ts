// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { assertPolicyIsFinished } from './lib/privacy-guard';

vi.mock('./lib/privacy-guard', () => ({ assertPolicyIsFinished: vi.fn() }));

async function load(vercel: string) {
  vi.resetModules();
  vi.stubEnv('VERCEL', vercel);
  return (await import('./next.config')).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// Each host needs the opposite, and a wrong value fails only at deploy time. See next.config.ts.
it('builds a standalone server for Amplify, and not for Vercel', async () => {
  expect(await load('')).toMatchObject({
    output: 'standalone',
    outputFileTracingRoot: expect.any(String),
  });

  const vercel = await load('1');
  expect(vercel).not.toHaveProperty('output');
  expect(vercel).not.toHaveProperty('outputFileTracingRoot');
});

// Without this call, a production build would publish an unfinished privacy policy.
it('checks the privacy policy with the variables of the build', async () => {
  await load('');
  expect(assertPolicyIsFinished).toHaveBeenCalledWith(process.env);
});

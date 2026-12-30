import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { assertPolicyIsFinished, findPlaceholders, isPublicBuild } from './privacy-guard';

// The real policy loses its placeholders in each project, so these tests bring their own text.
vi.mock('node:fs', () => {
  const readFileSync = vi.fn();
  return { readFileSync, default: { readFileSync } };
});

describe('isPublicBuild', () => {
  // A missed row here publishes "[[Company name]]" to real visitors.
  it.each([
    { VERCEL_ENV: 'production' },
    { AWS_BRANCH: 'deploy/prod' },
    // Amplify's own default: a project that connects main and nothing else.
    { AWS_BRANCH: 'main' },
  ])('is true for %o', (env) => {
    expect(isPublicBuild(env)).toBe(true);
  });

  // A wrong row here breaks the dev and preview use of an untouched copy.
  it.each([
    {},
    { VERCEL_ENV: 'preview' },
    { VERCEL_ENV: 'development' },
    { AWS_BRANCH: 'deploy/dev' },
    { AWS_BRANCH: 'deploy/stage' },
    { AWS_BRANCH: 'pr-7', AWS_PULL_REQUEST_ID: '7' },
  ])('is false for %o', (env) => {
    expect(isPublicBuild(env)).toBe(false);
  });
});

// Prettier wraps long JSX text, so a placeholder can span two lines.
it('finds a placeholder that is split over two lines', () => {
  expect(findPlaceholders('<p>We are [[Company\n  name]].</p>')).toHaveLength(1);
  expect(findPlaceholders('<p>We are Acme.</p>')).toEqual([]);
});

describe('assertPolicyIsFinished', () => {
  const production = { VERCEL_ENV: 'production' };

  it('stops a production build and names each placeholder and its file', () => {
    vi.mocked(readFileSync).mockReturnValue('We are [[Company name]].');
    expect(() => assertPolicyIsFinished(production)).toThrow(
      /2 placeholder\(s\)[^]*privacy\/page\.tsx: \[\[Company name\]\][^]*privacy-policy\.ts/,
    );
  });

  it('lets a production build continue when the policy is finished', () => {
    vi.mocked(readFileSync).mockReturnValue('We are Acme.');
    expect(() => assertPolicyIsFinished(production)).not.toThrow();
  });

  it('lets a preview build continue with placeholders', () => {
    vi.mocked(readFileSync).mockReturnValue('We are [[Company name]].');
    expect(() => assertPolicyIsFinished({ VERCEL_ENV: 'preview' })).not.toThrow();
  });
});

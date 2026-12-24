import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const POLICY_FILES = ['app/(marketing)/privacy/page.tsx', 'lib/privacy-policy.ts'];

/** Amplify does not say which branch is production, so an unknown branch counts as public. */
const AMPLIFY_PREVIEW_BRANCHES = ['deploy/dev', 'deploy/stage'];

type Env = Record<string, string | undefined>;

export function isPublicBuild(env: Env): boolean {
  if (env.VERCEL_ENV) return env.VERCEL_ENV === 'production';
  return Boolean(
    env.AWS_BRANCH &&
    !env.AWS_PULL_REQUEST_ID &&
    !AMPLIFY_PREVIEW_BRANCHES.includes(env.AWS_BRANCH),
  );
}

export function findPlaceholders(source: string): string[] {
  return source.match(/\[\[[^\]]*\]\]/g) ?? [];
}

/** Stops a production build while the privacy policy still has [[placeholders]]. */
export function assertPolicyIsFinished(env: Env): void {
  if (!isPublicBuild(env)) return;
  const found = POLICY_FILES.flatMap((file) =>
    findPlaceholders(readFileSync(path.join(webRoot, file), 'utf8')).map((p) => `  ${file}: ${p}`),
  );
  if (found.length === 0) return;
  throw new Error(
    `The privacy policy still has ${found.length} placeholder(s), so this production build stops.\n` +
      `${found.join('\n')}\nSee "Privacy" in AGENTS.md.`,
  );
}

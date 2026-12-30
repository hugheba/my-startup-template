#!/usr/bin/env node
// Adds the local Supabase stack to this project: `pnpm starter:supabase`.
// See README.md beside this file.
//
//   files/         new files, copied to the repo root
//   changes.patch  edits to files that exist
//   package.json   scripts and dependencies for the root package.json
//
// Everything is checked before anything is written. At the end the starter
// removes itself: the project then owns the result.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const FILES = join(HERE, 'files');
const PATCH = join(HERE, 'changes.patch');
process.chdir(join(HERE, '../..'));

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' });
const stop = (message) => {
  console.error(`x ${message}\n  Nothing was changed.`);
  process.exit(1);
};

const dirty = git('status', '--porcelain').trimEnd();
if (dirty) stop(`The Git tree is not clean. Commit your work first.\n${dirty}`);

const existing = readdirSync(FILES, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(FILES, join(entry.parentPath, entry.name)))
  .filter((file) => existsSync(file));
if (existing.length > 0) stop(`These files exist already: ${existing.join(', ')}`);

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const { scripts, devDependencies } = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8'));
for (const name of [...Object.keys(scripts), ...Object.keys(devDependencies)]) {
  if (pkg.scripts[name] || pkg.devDependencies[name]) stop(`package.json already has "${name}".`);
}

try {
  git('apply', '--check', PATCH);
} catch (err) {
  stop(`This project changed lines that the starter must edit:\n${err.stderr.trimEnd()}`);
}

git('apply', PATCH);
cpSync(FILES, '.', { recursive: true });
pkg.devDependencies = Object.fromEntries(
  Object.entries({ ...pkg.devDependencies, ...devDependencies }).sort(([a], [b]) =>
    a < b ? -1 : 1,
  ),
);
delete pkg.scripts['starter:supabase'];
Object.assign(pkg.scripts, scripts);
writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`);

try {
  // CI makes pnpm refuse to update the lockfile, so say it explicitly.
  execFileSync('pnpm', ['install', '--no-frozen-lockfile'], { stdio: 'inherit' });
} catch {
  console.error(
    '\nx `pnpm install` failed. To undo everything: git restore . && git clean -fd supabase docs/supabase.md',
  );
  process.exit(1);
}
rmSync(HERE, { recursive: true });

console.log(`
The local Supabase stack is in the project. Next:
  1. Review with \`git status\` and \`git diff\`, then commit.
  2. Recreate the dev container. PostgreSQL and Adminer stop, their data stays.
     AGENTS.md, "Host ports", has the commands.
  3. In the dev container: pnpm supabase start
The details are in docs/supabase.md.`);

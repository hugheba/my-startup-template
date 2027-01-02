#!/usr/bin/env node
/**
 * Project rename script.
 *
 * Walks the repo (excluding lockfiles, build artifacts, git, docs/superpowers)
 * and rewrites every `my-startup-template` and `@my-startup-template/*` reference
 * to a user-chosen name, and every host port to the project's own PORT_BLOCK
 * (docs/dev-container-services.md). Then re-runs `pnpm install` so workspace links
 * resolve under the new scope.
 *
 * Usage:
 *   pnpm rename:project                                      asks for both values
 *   pnpm rename:project --name <name> --port-block <block>   no questions
 *
 * Run once after cloning the template. Safe to re-run if you need to rename again.
 */

import { execSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

const OLD_NAME = 'my-startup-template';
const OLD_SCOPE = '@my-startup-template';
const TEMPLATE_BLOCK = '200';
const USAGE = 'Usage: pnpm rename:project --name <name> --port-block <201-326>';

// Directories to skip entirely
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.turbo',
  '.vercel',
  'dist',
  'out',
  '.pnpm-store',
  '.venv',
  '__pycache__',
  '.ruff_cache',
  '.pytest_cache',
]);

// Files to skip (matched against basename)
const SKIP_FILES = new Set([
  'pnpm-lock.yaml',
  'uv.lock',
  'rename-template.mjs', // don't rewrite ourselves
  'rename-template.test.mjs',
]);

// Path prefixes (relative to repo root) to skip — historical/design docs
const SKIP_PATH_PREFIXES = ['docs/superpowers/'];

// npm package name validation (simplified — see https://docs.npmjs.com/cli/v10/configuring-npm/package-json#name)
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,213}$/;

const ask = async (rl, q) => (await rl.question(q)).trim();

async function validateName(name) {
  if (!name) return 'Name cannot be empty.';
  if (name === OLD_NAME) return `Name cannot be the unchanged template name (${OLD_NAME}).`;
  if (!NAME_PATTERN.test(name)) {
    return 'Name must be lowercase, 1–214 chars, start with a letter/digit, and contain only [a-z0-9-].';
  }
  return null;
}

// 326 is the last block whose ports all stay below 32768, where Linux starts to
// hand out temporary ports.
function validateBlock(block) {
  if (!block) return 'Port block is missing.';
  if (!/^\d{3}$/.test(block) || Number(block) < 200 || Number(block) > 326) {
    return `Port block must be a number from 201 to 326, got "${block}".`;
  }
  if (block === TEMPLATE_BLOCK) {
    return `Port block ${TEMPLATE_BLOCK} belongs to the template. Choose one that no other project uses.`;
  }
  return null;
}

// Read from devcontainer.json, not assumed to be the template's, so a second run can
// change the block again.
async function readCurrentBlock() {
  const config = await readFile(join(REPO_ROOT, '.devcontainer/devcontainer.json'), 'utf8');
  const m = /\$\{localEnv:PORT_BLOCK:(\d{3})\}/.exec(config);
  if (!m) throw new Error('devcontainer.json has no ${localEnv:PORT_BLOCK:<three digits>}.');
  return m[1];
}

async function* walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(full);
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      const rel = relative(REPO_ROOT, full).replace(/\\/g, '/');
      if (SKIP_PATH_PREFIXES.some((p) => rel.startsWith(p))) continue;
      yield full;
    }
  }
}

async function isBinary(filePath) {
  // Heuristic: read first 8KB, treat as binary if it contains a null byte
  try {
    const buf = await readFile(filePath);
    const sample = buf.subarray(0, 8192);
    return sample.includes(0);
  } catch {
    return true;
  }
}

async function rewriteFile(filePath, newName, blockPattern, newBlock) {
  if (await isBinary(filePath)) return { changed: false };
  const original = await readFile(filePath, 'utf8');
  // One pass over the bare name covers the scope too: OLD_SCOPE is just
  // `@` + OLD_NAME, and the new scope is `@` + newName. A separate scope pass
  // is not only redundant, it corrupts any name containing the template name —
  // `my-startup-template-v2` turned `@my-startup-template/ui` into
  // `@my-startup-template-v2-v2/ui`, because the second pass re-matched what
  // the first had just written.
  const next = original.split(OLD_NAME).join(newName).replace(blockPattern, `$1${newBlock}`);
  if (next === original) return { changed: false };
  await writeFile(filePath, next);
  return { changed: true };
}

async function askForValues() {
  // Without a TTY, readline drops the answer typed after the first prompt and
  // then never resolves — Node empties its event loop and exits 0 having
  // changed nothing. Piping answers in looks like a clean success. Fail loudly
  // instead, since an agent running this unattended would believe it worked.
  if (!process.stdin.isTTY) {
    console.error(`x No terminal to ask questions in. Pass both values.\n  ${USAGE}`);
    process.exit(1);
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });

  console.log('\nRename project from "my-startup-template" to your project name\n');
  console.log('This will rewrite every "my-startup-template" and "@my-startup-template/*"');
  console.log('reference and every host port across the repo (excluding lockfiles, node_modules,');
  console.log('docs/superpowers, and build artifacts), then re-run `pnpm install` to refresh');
  console.log('workspace links.\n');

  let newName;
  while (true) {
    newName = await ask(rl, 'New project name (kebab-case, e.g. acme-app): ');
    const err = await validateName(newName);
    if (!err) break;
    console.error(`  x ${err}`);
  }

  console.log('\nThe port block is the first three digits of every host port of this project.');
  console.log('Each project needs its own unused block.');
  let newBlock;
  while (true) {
    newBlock = await ask(rl, 'Port block (201 to 326): ');
    const err = validateBlock(newBlock);
    if (!err) break;
    console.error(`  x ${err}`);
  }

  const newScope = `@${newName}`;
  const confirm = await ask(
    rl,
    `\nReplace "${OLD_NAME}" -> "${newName}" and "${OLD_SCOPE}/*" -> "${newScope}/*", ` +
      `with port block ${newBlock}? [y/N] `,
  );
  if (confirm.toLowerCase() !== 'y') {
    console.log('Aborted. No changes made.');
    rl.close();
    process.exit(0);
  }
  rl.close();
  return { newName, newBlock };
}

// Any argument means "do not ask": both values are then required.
async function readArgs() {
  let values;
  try {
    ({ values } = parseArgs({
      options: { name: { type: 'string' }, 'port-block': { type: 'string' } },
    }));
  } catch (err) {
    console.error(`x ${err.message}\n  ${USAGE}`);
    process.exit(1);
  }
  const newName = values.name;
  const newBlock = values['port-block'];
  const errors = [await validateName(newName), validateBlock(newBlock)].filter(Boolean);
  if (errors.length > 0) {
    for (const err of errors) console.error(`x ${err}`);
    console.error(`  ${USAGE}`);
    process.exit(1);
  }
  return { newName, newBlock };
}

async function main() {
  const { newName, newBlock } = await (process.argv.length > 2 ? readArgs() : askForValues());

  // The two forms a host port takes in this repo: a loopback address, and the
  // default of the variable (`${localEnv:PORT_BLOCK:200}`). The template's block is
  // always matched: someone may have edited only some of the lines.
  const oldBlock = await readCurrentBlock();
  const blockPattern = new RegExp(
    `((?:localhost|127\\.0\\.0\\.1):(?=\\d{5}\\b)|PORT_BLOCK:)(?:${TEMPLATE_BLOCK}|${oldBlock})`,
    'g',
  );

  console.log('\nScanning files...');
  const changes = [];
  for await (const file of walk(REPO_ROOT)) {
    const result = await rewriteFile(file, newName, blockPattern, newBlock);
    if (result.changed) {
      changes.push(relative(REPO_ROOT, file));
    }
  }

  console.log(`\nRewrote ${changes.length} file(s):`);
  for (const f of changes) console.log(`  - ${f}`);

  console.log('\nRunning `pnpm install` to refresh workspace links...');
  execSync('pnpm install', { cwd: REPO_ROOT, stdio: 'inherit' });

  console.log(`\nDone. Review the changes with \`git status\` and \`git diff\`, then commit:\n`);
  console.log(`   git add -A && git commit -m "chore: rename project to ${newName}"`);
  console.log(`\nNext: \`pnpm bmad:init\` to bootstrap BMAD.`);
}

main().catch((err) => {
  console.error('\nx Rename failed:', err);
  process.exit(1);
});

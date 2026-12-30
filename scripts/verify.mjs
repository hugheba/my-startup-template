#!/usr/bin/env node
/* `pnpm verify`: runs the fast checks of CI, and shows only the ones that fail.
 *
 * The list of checks is .github/workflows/ci.yml itself. Each command there runs here too, unless
 * NOT_HERE names it, so a new CI step needs no second entry. See docs/commands.md. */
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

export const root = join(import.meta.dirname, '..');

/** Commands (or the names of steps with more than one line) in ci.yml that do not run here. */
export const NOT_HERE = {
  'corepack enable': 'setup',
  'pnpm install --frozen-lockfile': 'setup',
  'pnpm -F web exec playwright install --with-deps --only-shell chromium': 'setup',
  'pnpm turbo run build': 'slow: a full build of the app',
  'Boot check': 'slow: needs the build',
  'pnpm test:e2e': 'slow: a full build and a browser',
  'pnpm verify:generators': 'slow: an install, a build and a browser in a copy',
};

/** The commands of a workflow file, without the ones in `notHere`. */
export function readChecks(workflow, notHere = NOT_HERE) {
  const found = [];
  let name = '';
  for (const line of workflow.split('\n')) {
    if (/^\s*- /.test(line)) name = '';
    name = /^\s*(?:- )?name: (.+)$/.exec(line)?.[1] ?? name;
    const run = /^\s*(?:- )?run: (.+)$/.exec(line)?.[1];
    if (run) found.push(/^[|>]/.test(run) ? name : run);
  }
  for (const entry of Object.keys(notHere)) {
    if (!found.includes(entry)) {
      throw new Error(`ci.yml has no step "${entry}". Correct NOT_HERE in scripts/verify.mjs.`);
    }
  }
  const checks = [...new Set(found)].filter((entry) => !Object.hasOwn(notHere, entry));
  for (const check of checks) {
    // One plain command: `verify` starts it without a shell, so it cannot read anything else.
    if (!/^(pnpm|node) [\w:./ =-]+$/.test(check)) {
      throw new Error(
        `ci.yml: "verify" cannot run the step "${check}". Put it in a script in package.json, ` +
          'or add it to NOT_HERE in scripts/verify.mjs with the reason.',
      );
    }
  }
  if (checks.length === 0) throw new Error('ci.yml has no check that can run here.');
  return checks;
}

const git = (args, env = {}) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

/** One hash for all files that git does not ignore. A commit with the same files keeps the hash. */
export function filesHash() {
  const temporary = mkdtempSync(join(tmpdir(), 'verify-'));
  try {
    // A copy of the index, and a folder for new objects, so that the repository does not change.
    const index = resolve(root, git(['rev-parse', '--git-path', 'index']));
    if (existsSync(index)) copyFileSync(index, join(temporary, 'index'));
    const env = {
      GIT_INDEX_FILE: join(temporary, 'index'),
      GIT_OBJECT_DIRECTORY: temporary,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: resolve(root, git(['rev-parse', '--git-path', 'objects'])),
    };
    git(['add', '--all'], env);
    return git(['write-tree'], env);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/** A small note in the git folder: never committed, and each worktree has its own. */
const noteFile = (name) => join(resolve(root, git(['rev-parse', '--git-path', 'verify'])), name);
export const readNote = (name) =>
  existsSync(noteFile(name)) ? readFileSync(noteFile(name), 'utf8') : undefined;
export function writeNote(name, text) {
  mkdirSync(join(noteFile(name), '..'), { recursive: true });
  writeFileSync(noteFile(name), text);
}

/** Why the checks cannot start, and what to do, or undefined. */
function notReady() {
  // A hook starts with the Node of Claude Code, which can be a different one than in the terminal.
  const pinned = readFileSync(join(root, '.nvmrc'), 'utf8').trim();
  if (process.versions.node.split('.')[0] !== pinned.split('.')[0]) {
    return `This is Node ${process.versions.node}, and the project needs ${pinned}. Put that version first in PATH (docs/toolchain.md), then run: pnpm verify`;
  }
  const install = 'Run: pnpm install --frozen-lockfile';
  const installed = join(root, 'node_modules/.pnpm/lock.yaml');
  if (!existsSync(installed)) return `Dependencies are not installed. ${install}`;
  if (readFileSync(installed, 'utf8') !== readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')) {
    return `The installed dependencies do not match pnpm-lock.yaml. ${install}`;
  }
}

function run(command) {
  return new Promise((done) => {
    const [program, ...args] = command.split(' ');
    const child = spawn(program, args, {
      cwd: root,
      env: {
        ...process.env,
        CI: '1',
        NO_COLOR: '1',
        FORCE_COLOR: undefined,
        // Each pnpm command can start an install, and several at one time break each other.
        pnpm_config_verify_deps_before_run: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('error', (error) => done({ command, ok: false, output: String(error) }));
    child.on('close', (code) =>
      done({ command, ok: code === 0, output: stripVTControlCharacters(output).trim() }),
    );
  });
}

/** Runs every check. The text is one line after a pass, and the full failures if not. */
export async function verify() {
  const start = Date.now();
  const problem = notReady();
  if (problem) return { ok: false, text: `verify: ${problem}` };

  const before = filesHash();
  let checks;
  try {
    checks = readChecks(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'));
  } catch (error) {
    return { ok: false, text: `verify: ${error.message}` };
  }
  const waiting = [...checks];
  const results = [];
  // Several checks start their own workers, so use only a part of the processors.
  const lanes = Math.min(4, Math.ceil(availableParallelism() / 2));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) results.push(await run(next));
    }),
  );

  const seconds = Math.round((Date.now() - start) / 1000);
  const failed = results.filter(({ ok }) => !ok);
  if (failed.length > 0) {
    return {
      ok: false,
      text: [
        `verify: ${failed.length} of ${checks.length} checks failed (${seconds} s)`,
        ...failed.map(({ command, output }) => `\nFAIL  ${command}\n${output}`),
      ].join('\n'),
    };
  }
  writeNote('pass', before);
  return { ok: true, text: `verify: ${checks.length} checks passed (${seconds} s)` };
}

if (import.meta.main) {
  const { ok, text } = await verify();
  console.log(text);
  process.exitCode = ok ? 0 : 1;
}

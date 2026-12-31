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
  realpathSync,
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
  const steps = [];
  for (const line of workflow.split('\n')) {
    // This is not a YAML parser, so other forms of a step must not disappear without an error.
    if (/^\s*(- )?(\{.*\brun["']?:|["']run["']:|defaults:)/.test(line)) {
      throw new Error(
        `ci.yml: "verify" cannot read the line "${line.trim()}". Write each step as "- name:" and "run:" on two lines, without "defaults".`,
      );
    }
    const [, indent, dash, key, value] = /^(\s*)(- )?([\w-]+):\s*(.*)$/.exec(line) ?? [];
    if (dash) steps.push({ column: indent.length + 2 });
    const step = steps.at(-1);
    // Only the keys of the step itself, not the ones inside `with:` or of the next job.
    if (step && key && indent.length + (dash?.length ?? 0) === step.column) step[key] = value;
  }
  const found = [];
  for (const step of steps.filter(({ run }) => run)) {
    const command = /^[|>]/.test(step.run) ? (step.name ?? '') : step.run;
    found.push(command);
    const setting = ['working-directory', 'env', 'shell', 'if'].find((key) => key in step);
    if (setting && !Object.hasOwn(notHere, command)) {
      throw new Error(
        `ci.yml: the step "${command}" has "${setting}", and "verify" does not use it. Put the ` +
          'command and the setting in a script in package.json, or add the step to NOT_HERE in ' +
          'scripts/verify.mjs with the reason.',
      );
    }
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
export function notReady() {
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

function run(command, timeout) {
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
    const timer = setTimeout(() => {
      child.kill();
      // A process that the check started can keep these open, and then `close` does not come.
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      const seconds = Math.round(timeout / 1000);
      done({ command, ok: false, output: `${output}\nverify: stopped after ${seconds} s.` });
    }, timeout);
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('error', (error) => done({ command, ok: false, output: String(error) }));
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ command, ok: code === 0, output: stripVTControlCharacters(output).trim() });
    });
  });
}

/** The start and the end of a long text. The cause of a failure is mostly at the end. */
function shorten(text, length) {
  if (text.length <= length) return text;
  const start = Math.floor(length / 3);
  return `${text.slice(0, start)}\n… The text is cut. Run \`pnpm verify\` to see all of it. …\n${text.slice(start - length)}`;
}

/** Runs every check. The text is one line after a pass, and the failures if not. `maxOutput` is the
 * number of characters for the output of all failures together. `timeout` is for each check, and it is
 * shorter than the 10 minutes after which Claude Code stops a hook without a message. */
export async function verify({ maxOutput = Infinity, timeout = 4 * 60_000 } = {}) {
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
      for (let next = waiting.shift(); next; next = waiting.shift())
        results.push(await run(next, timeout));
    }),
  );

  const seconds = Math.round((Date.now() - start) / 1000);
  const failed = results.filter(({ ok }) => !ok);
  if (failed.length > 0) {
    return {
      ok: false,
      text: [
        `verify: ${failed.length} of ${checks.length} checks failed (${seconds} s): ${failed.map(({ command }) => command).join(', ')}`,
        ...failed.map(
          ({ command, output }) =>
            `\nFAIL  ${command}\n${shorten(output, maxOutput / failed.length)}`,
        ),
      ].join('\n'),
    };
  }
  writeNote('pass', before);
  return { ok: true, text: `verify: ${checks.length} checks passed (${seconds} s)` };
}

// `import.meta.main` does not exist before Node 24.2, and then nothing here would run.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { ok, text } = await verify();
  console.log(text);
  process.exitCode = ok ? 0 : 1;
}

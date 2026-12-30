#!/usr/bin/env node
/* Runs each generator in a temporary copy of the repository, then every check, so that the
 * templates cannot become old. `--quick` leaves out the build and the browser tests. */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

const { devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
assert.equal(
  devDependencies['@turbo/gen'],
  devDependencies.turbo,
  'package.json: @turbo/gen and turbo must have the same version.',
);

const copy = realpathSync(mkdtempSync(join(tmpdir(), 'verify-generators-')));
process.on('exit', () => rmSync(copy, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));

// Also new files that are not in git yet, but not a file that was deleted.
for (const file of git('ls-files', '-z', '--cached', '--others', '--exclude-standard')) {
  if (existsSync(join(root, file))) cpSync(join(root, file), join(copy, file));
}

/** Runs the commands at the same time. Shows the output of each one that fails, and stops. */
async function run(...commands) {
  const results = await Promise.all(
    commands.map(
      (command) =>
        new Promise((resolve) => {
          const start = Date.now();
          const child = spawn('pnpm', command.split(' '), {
            cwd: copy,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          let output = '';
          child.stdout.on('data', (data) => (output += data));
          child.stderr.on('data', (data) => (output += data));
          child.on('close', (code) => {
            const seconds = ((Date.now() - start) / 1000).toFixed(1);
            console.log(`${code === 0 ? 'pass' : 'FAIL'}  pnpm ${command}  (${seconds} s)`);
            if (code !== 0) console.log(output);
            resolve(code === 0);
          });
        }),
    ),
  );
  if (results.includes(false)) process.exit(1);
}

function gen(...args) {
  const { status, stdout, stderr } = spawnSync('pnpm', ['gen', ...args], {
    cwd: copy,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  });
  return { ok: status === 0, output: stdout + stderr };
}

/** Every file in apps/web that is not in the original, with its text. */
function newFiles() {
  const find = (folder) =>
    execFileSync('find', [folder, '-type', 'f'], { cwd: copy, encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter((file) => !existsSync(join(root, file)));
  const files = ['app', 'components', 'e2e', 'features'].flatMap((name) =>
    existsSync(join(copy, 'apps/web', name)) ? find(`apps/web/${name}`) : [],
  );
  return Object.fromEntries(
    files.sort().map((file) => [file, readFileSync(join(copy, file), 'utf8')]),
  );
}

await run('install --frozen-lockfile --prefer-offline --ignore-scripts');

// A short name and a long name, because the length of a name moves the line breaks.
const LONG = 'generated-feature-with-a-long-name-that-moves-the-line-breaks';
const COMMANDS = [
  ['feature', '--args', 'g1'],
  ['feature', '--args', LONG],
  ['component', '--args', 'generated-badge', 'ui'],
  ['component', '--args', 'generated-list', 'g1'],
  ['route', '--args', 'g1', 'g1'],
  ['route', '--args', 'generated/long-page', LONG],
];
const generate = () => {
  for (const command of COMMANDS) {
    const { ok, output } = gen(...command);
    assert.ok(ok, `pnpm gen ${command.join(' ')}\n${output}`);
  }
  return newFiles();
};

const first = generate();
assert.equal(Object.keys(first).length, 32, Object.keys(first).join('\n'));
for (const file of Object.keys(first)) rmSync(join(copy, file));
assert.deepEqual(generate(), first, 'The second run gave different files.');
console.log('pass  each generator, two times with the same result');

const REJECTED = [
  [['feature', '--args', 'g1'], /already exist/],
  [['component', '--args', 'generated-badge', 'ui'], /already exist/],
  [['route', '--args', 'g1', 'g1'], /already answers \/g1/],
  [['feature', '--args', 'BadName'], /Use kebab-case/],
  [['feature', '--args', '../outside'], /Use kebab-case/],
  [['feature', '--args', 'ui'], /is the name for components\/ui/],
  [['component', '--args', 'bad_name', 'ui'], /Use kebab-case/],
  [['component', '--args', 'good-name', 'no-such-feature'], /There is no feature/],
  [['route', '--args', 'bad//path', 'g1'], /Use kebab-case/],
  [['route', '--args', 'good-path', 'no-such-feature'], /Make the feature first/],
  // app/(marketing)/privacy/page.tsx: the group is not in the address.
  [['route', '--args', 'privacy', 'g1'], /already answers \/privacy/],
];
for (const [command, reason] of REJECTED) {
  const { ok, output } = gen(...command);
  assert.ok(!ok, `pnpm gen ${command.join(' ')} must fail`);
  assert.match(output, reason);
}
assert.deepEqual(newFiles(), first, 'A rejected command changed a file.');
console.log('pass  wrong names and existing files are rejected, and nothing changes');

await run(
  'format:check',
  '-r lint --max-warnings 0',
  '-r typecheck',
  'exec eslint --max-warnings 0 turbo',
  'exec tsc -p turbo/generators',
);
await run('test:unit');
await run('test:integration');
if (!process.argv.includes('--quick')) await run('test:e2e');

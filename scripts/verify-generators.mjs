#!/usr/bin/env node
/* Runs each generator in a temporary copy of the repository, then every check, so that the
 * templates cannot become old. `--quick` leaves out the build and the browser tests. */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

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

// Where mise starts pnpm, it refuses the mise.toml of a new folder. This trusts only the copy, and
// only for the commands below: https://mise.jdx.dev/configuration/settings.html#trusted_config_paths
process.env.MISE_TRUSTED_CONFIG_PATHS = [copy, process.env.MISE_TRUSTED_CONFIG_PATHS]
  .filter(Boolean)
  .join(delimiter);

// Also new files that are not in git yet, but not a file that was deleted.
for (const file of git('ls-files', '-z', '--cached', '--others', '--exclude-standard')) {
  if (!existsSync(join(root, file))) continue;
  // A link to a folder needs `recursive`, and `verbatimSymlinks` keeps it a link inside the copy.
  cpSync(join(root, file), join(copy, file), { recursive: true, verbatimSymlinks: true });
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

/** Every file in apps/web, with its text. Without `all`, only the ones that are not in the original. */
function newFiles(all = false) {
  const find = (folder) =>
    execFileSync('find', [folder, '-type', 'f'], { cwd: copy, encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter((file) => all || !existsSync(join(root, file)));
  const files = ['app', 'components', 'e2e', 'features', 'pages'].flatMap((name) =>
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
  // Almost the same path: each page has its own browser test.
  ['route', '--args', 'generated-long-page', 'g1'],
];
const generate = () => {
  for (const command of COMMANDS) {
    const { ok, output } = gen(...command);
    assert.ok(ok, `pnpm gen ${command.join(' ')}\n${output}`);
  }
  return newFiles();
};

const first = generate();
assert.equal(Object.keys(first).length, 35, Object.keys(first).join('\n'));
for (const file of Object.keys(first)) rmSync(join(copy, file));
assert.deepEqual(generate(), first, 'The second run gave different files.');
console.log('pass  each generator, two times with the same result');

const browserTests = execFileSync('pnpm', ['-F', 'web', 'exec', 'playwright', 'test', '--list'], {
  cwd: copy,
  encoding: 'utf8',
});
for (const route of ['g1', 'generated/long-page', 'generated-long-page']) {
  assert.ok(browserTests.includes(` ${route}.e2e.ts:`), `${route}.e2e.ts\n${browserTests}`);
}
console.log('pass  Playwright finds the test of each page, also in a folder');

// Pages that people wrote: the generated page cannot have the same address.
const OTHER_PAGES = [
  'app/generated-api/route.ts',
  'app/(group)/generated-old/page.jsx',
  'app/generated-docs/[[...slug]]/page.tsx',
  'pages/generated-first.tsx',
  'pages/generated-second/index.jsx',
];
for (const file of OTHER_PAGES) {
  mkdirSync(dirname(join(copy, 'apps/web', file)), { recursive: true });
  writeFileSync(join(copy, 'apps/web', file), '');
}
// The same text again is not a visible change, so a person changed these two files.
const CHANGED = ['features/g1/queries.ts', 'components/ui/generated-badge.tsx'];
for (const file of CHANGED) writeFileSync(join(copy, 'apps/web', file), '// changed by hand\n');
const before = newFiles(true);

const REJECTED = [
  // Nobody answers a question here, so a wrong number of values is an error.
  [['feature', '--args', '_'], /pnpm gen feature --args <name>/],
  [['component', '--args', 'badge'], /pnpm gen component --args <name> <feature or "ui">/],
  [['component', '--args', 'badge', 'ui', 'more'], /pnpm gen component --args/],
  [['no-such-generator', '--args', 'g2'], /pnpm gen feature --args <name>/],
  [['no-such-generator'], /pnpm gen feature --args <name>/],
  [['feature', 'g2'], /pnpm gen feature --args <name>/],
  [['component', '--args=badge'], /pnpm gen component --args <name>/],
  [['feature', '--args', 'g2', '--args', 'g3'], /pnpm gen feature --args <name>/],
  [['route', '--args', 'generated-api', 'g1'], /route\.ts already answers \/generated-api/],
  [['route', '--args', 'generated-old', 'g1'], /page\.jsx already answers \/generated-old/],
  // This page answers /generated-docs too, and Next.js stops the build if there are two.
  [['route', '--args', 'generated-docs', 'g1'], /slug\]\]\/page\.tsx already answers/],
  [['route', '--args', 'generated-first', 'g1'], /pages\/generated-first\.tsx already answers/],
  [['route', '--args', 'generated-second', 'g1'], /index\.jsx already answers/],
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
assert.deepEqual(newFiles(true), before, 'A rejected command changed a file.');
for (const file of CHANGED) {
  writeFileSync(join(copy, 'apps/web', file), first[`apps/web/${file}`]);
}
rmSync(join(copy, 'apps/web/pages'), { recursive: true });
rmSync(join(copy, 'apps/web/app/generated-api'), { recursive: true });
rmSync(join(copy, 'apps/web/app/(group)'), { recursive: true });
rmSync(join(copy, 'apps/web/app/generated-docs'), { recursive: true });
console.log('pass  wrong names and existing files are rejected, and nothing changes');

// A project can have a src folder. The browser tests stay beside it.
const inCopy = (path) => join(copy, 'apps/web', path);
mkdirSync(inCopy('src'));
for (const name of ['app', 'features']) renameSync(inCopy(name), inCopy(`src/${name}`));
for (const command of [
  ['feature', '--args', 'g2'],
  ['route', '--args', 'g2', 'g2'],
]) {
  const { ok, output } = gen(...command);
  assert.ok(ok, output);
}
for (const file of ['src/features/g2/queries.ts', 'src/app/g2/page.tsx', 'e2e/g2.e2e.ts']) {
  assert.ok(existsSync(inCopy(file)), `${file} is missing`);
}
for (const file of ['src/features/g2', 'src/app/g2', 'e2e/g2.e2e.ts']) {
  rmSync(inCopy(file), { recursive: true });
}
for (const name of ['app', 'features']) renameSync(inCopy(`src/${name}`), inCopy(name));
rmSync(inCopy('src'), { recursive: true });
assert.deepEqual(newFiles(), first);
console.log('pass  the generators use src/ when the app has it');

// CI permits a warning in code that people wrote, so this one must not stop the script.
writeFileSync(inCopy('features/g1/warning.ts'), '// eslint-disable-next-line no-var\nexport {};\n');
await run(
  'format:check',
  '-r lint',
  '-r typecheck',
  // But the generators and the code that they make must not give a warning.
  `exec eslint --max-warnings 0 turbo ${Object.keys(first).join(' ')}`,
  'exec tsc -p turbo/generators',
);
rmSync(inCopy('features/g1/warning.ts'));
await run('test:unit');
await run('test:integration');
if (!process.argv.includes('--quick')) {
  // People change a feature after they make it, and the test of its page must still pass.
  writeFileSync(
    inCopy('features/g1/components/g1-panel.tsx'),
    'export const G1Panel = () => <p>Changed</p>;\n',
  );
  await run('test:e2e');
}

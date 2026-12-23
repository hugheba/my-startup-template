// Runs the real script on a small copy of the repo, with a stub `pnpm` on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

const COMPOSE = '.devcontainer/docker-compose.yml';
const FILES = {
  '.devcontainer/.env': 'NODE_VERSION=24.18.1\nPORT_BLOCK=200\n',
  [COMPOSE]: "- '127.0.0.1:${PORT_BLOCK:-200}10:5432'\n",
  'README.md': 'my-startup-template: http://localhost:20012, 127.0.0.1:20010, range 200 to 326\n',
  'ci.yml': 'http://localhost:3000 db:5432 :20012 localhost:200\n',
};

let root;
const read = (file) => readFileSync(join(root, file), 'utf8');
const rename = (...args) =>
  spawnSync(process.execPath, [join(root, 'scripts/rename-template.mjs'), ...args], {
    encoding: 'utf8',
    input: '',
    env: {
      ...process.env,
      PATH: `${join(root, 'node_modules/bin')}${delimiter}${process.env.PATH}`,
    },
  });
const assertUnchanged = () => {
  for (const [file, text] of Object.entries(FILES)) assert.equal(read(file), text);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rename-template-'));
  for (const dir of ['.devcontainer', 'scripts', 'node_modules/bin']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  cpSync(
    new URL('rename-template.mjs', import.meta.url),
    join(root, 'scripts/rename-template.mjs'),
  );
  writeFileSync(join(root, 'node_modules/bin/pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  for (const [file, text] of Object.entries(FILES)) writeFileSync(join(root, file), text);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('arguments set the name and every host port, and nothing else', () => {
  const result = rename('--name', 'acme-app', '--port-block', '326');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read('.devcontainer/.env'), 'NODE_VERSION=24.18.1\nPORT_BLOCK=326\n');
  assert.equal(read(COMPOSE), "- '127.0.0.1:${PORT_BLOCK:-326}10:5432'\n");
  assert.equal(
    read('README.md'),
    'acme-app: http://localhost:32612, 127.0.0.1:32610, range 200 to 326\n',
  );
  assert.equal(read('ci.yml'), FILES['ci.yml']);
});

test('a second run changes the block again', () => {
  assert.equal(rename('--name', 'acme-app', '--port-block', '201').status, 0);
  assert.equal(rename('--name', 'acme-app', '--port-block', '202').status, 0);
  assert.match(read('.devcontainer/.env'), /^PORT_BLOCK=202$/m);
  assert.match(read(COMPOSE), /PORT_BLOCK:-202\}10/);
});

test('a block edited by hand in .env does not hide the other host ports', () => {
  writeFileSync(join(root, '.devcontainer/.env'), 'PORT_BLOCK=205\n');
  assert.equal(rename('--name', 'acme-app', '--port-block', '231').status, 0);
  assert.equal(read('.devcontainer/.env'), 'PORT_BLOCK=231\n');
  assert.match(read('README.md'), /localhost:23112/);
});

test('a missing block fails, names the argument and changes nothing', () => {
  const result = rename('--name', 'acme-app');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Port block is missing/);
  assert.match(result.stderr, /--port-block/);
  assertUnchanged();
});

for (const block of ['199', '200', '327', '20', '2010', '2e2', 'abc', '']) {
  test(`block "${block}" is rejected`, () => {
    const result = rename('--name', 'acme-app', '--port-block', block);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Port block/);
    assertUnchanged();
  });
}

test('no arguments and no terminal fails instead of exiting 0', () => {
  const result = rename();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--port-block/);
  assertUnchanged();
});

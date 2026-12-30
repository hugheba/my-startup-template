// Runs the real script on a copy of this repo, with a stub `pnpm` on PATH.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const COMPOSE = '.devcontainer/docker-compose.yml';
let root;
let bin;
const read = (file) => readFileSync(join(root, file), 'utf8');
// Automatic maintenance runs in the background after a commit, and would write to
// .git while afterEach deletes it.
const CONFIG = [
  'user.name=t',
  'user.email=t@t.invalid',
  'commit.gpgsign=false',
  'maintenance.auto=false',
];
const git = (...args) =>
  execFileSync('git', [...CONFIG.flatMap((c) => ['-c', c]), ...args], {
    cwd: root,
    encoding: 'utf8',
  });
const commit = () => {
  git('add', '-A');
  git('commit', '-qm', 'test');
};
const apply = () =>
  spawnSync(process.execPath, [join(root, 'starters/supabase/apply.mjs')], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
  });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'supabase-starter-'));
  bin = mkdtempSync(join(tmpdir(), 'supabase-starter-bin-'));
  const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
    cwd: REPO,
    encoding: 'utf8',
  });
  for (const file of tracked.trim().split('\n')) {
    mkdirSync(join(root, dirname(file)), { recursive: true });
    cpSync(join(REPO, file), join(root, file));
  }
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  git('init', '-q');
  commit();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
});

test('applies to a clean tree and removes itself', () => {
  const run = apply();
  assert.equal(run.status, 0, run.stderr);
  assert.match(read('.devcontainer/.env'), /^COMPOSE_PROFILES=$/m);
  assert.match(read('package.json'), /"supabase": "\d+\.\d+\.\d+"/);
  assert.match(read('package.json'), /"test:supabase"/);
  assert.doesNotMatch(read('package.json'), /starter:supabase/);
  assert.ok(existsSync(join(root, 'supabase/config.toml')));
  assert.ok(existsSync(join(root, 'supabase/.gitignore')));
  assert.ok(!existsSync(join(root, 'starters/supabase')));
});

test('stops when the tree is not clean', () => {
  writeFileSync(join(root, 'new-file'), 'work');
  const run = apply();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /not clean/);
  assert.equal(git('status', '--porcelain').trim(), '?? new-file');
});

test('stops when a line it must edit was changed', () => {
  writeFileSync(join(root, COMPOSE), read(COMPOSE).replace('00:3000', '01:3000'));
  commit();
  const run = apply();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /docker-compose\.yml/);
  assert.equal(git('status', '--porcelain'), '');
});

test('stops when a file it must add exists', () => {
  mkdirSync(join(root, 'supabase'));
  writeFileSync(join(root, 'supabase/config.toml'), '');
  commit();
  const run = apply();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /supabase\/config\.toml/);
  assert.equal(git('status', '--porcelain'), '');
});

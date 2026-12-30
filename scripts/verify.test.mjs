import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { NOT_HERE, readChecks } from './verify.mjs';

const ci = readFileSync(join(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8');

describe('the list of checks', () => {
  it('is every command of ci.yml, without the setup and the slow ones', () => {
    // Not a copy to keep up to date: only proof that the file is read correctly.
    const checks = readChecks(ci);
    for (const check of ['pnpm format:check', 'pnpm turbo run lint typecheck', 'pnpm test:unit']) {
      assert.ok(checks.includes(check), check);
    }
    assert.ok(!checks.includes('pnpm test:e2e'));
  });

  it('takes a new CI step without a second entry', () => {
    const checks = readChecks(`${ci}\n      - run: pnpm verify:new\n`);
    assert.ok(checks.includes('pnpm verify:new'));
  });

  it('rejects a new step that it cannot run', () => {
    assert.throws(
      () => readChecks(`${ci}\n      - name: New check\n        run: |\n          a\n`),
      /cannot run the step "New check"/,
    );
    assert.throws(
      () => readChecks(`${ci}\n      - run: |\n          a\n`),
      /cannot run the step ""/,
    );
    assert.throws(() => readChecks(`${ci}\n      - run: pnpm a && pnpm b\n`), /cannot run/);
  });

  it('rejects an old name in NOT_HERE', () => {
    assert.throws(() => readChecks(ci, { ...NOT_HERE, 'pnpm gone': '' }), /no step "pnpm gone"/);
  });
});

describe('the command and the hook', () => {
  let project;
  const write = (file, text) => writeFileSync(join(project, file), text);
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: project });
  const node = (file, input) => {
    const { status, stdout, stderr } = spawnSync('node', [`scripts/${file}`], {
      cwd: project,
      encoding: 'utf8',
      input: JSON.stringify(input),
    });
    assert.equal(stderr, '');
    return { status, stdout };
  };
  const hook = (event, more = {}) => {
    const { status, stdout } = node('verify-hook.mjs', {
      hook_event_name: event,
      session_id: 's1',
      stop_hook_active: false,
      background_tasks: [],
      ...more,
    });
    assert.equal(status, 0);
    return stdout === '' ? undefined : JSON.parse(stdout);
  };
  const runs = () => readFileSync(join(project, 'runs.log'), 'utf8').length;

  // A project with one check. It fails while code.txt has "bad", and it counts its runs.
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'verify-test-'));
    for (const folder of ['scripts', '.github/workflows', 'node_modules/.pnpm']) {
      mkdirSync(join(project, folder), { recursive: true });
    }
    for (const file of ['verify.mjs', 'verify-hook.mjs']) {
      cpSync(join(import.meta.dirname, file), join(project, 'scripts', file));
    }
    const steps = [...Object.keys(NOT_HERE), 'node check.mjs'];
    write('.github/workflows/ci.yml', steps.map((step) => `      - run: ${step}\n`).join(''));
    write(
      'check.mjs',
      `import { appendFileSync, readFileSync } from 'node:fs';
       appendFileSync('runs.log', 'x');
       if (readFileSync('code.txt', 'utf8').includes('bad')) throw new Error('code.txt is bad');`,
    );
    write('.gitignore', 'node_modules\nruns.log\n');
    write('.nvmrc', process.versions.node);
    write('pnpm-lock.yaml', 'lock');
    write('node_modules/.pnpm/lock.yaml', 'lock');
    write('runs.log', '');
    write('code.txt', 'good');
    git('init', '--quiet');
    git('add', '.');
    git('commit', '--quiet', '--message', 'start');
    hook('SessionStart');
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));

  it('prints one line after a pass, and the output of a check that fails', () => {
    const good = node('verify.mjs');
    assert.equal(good.status, 0);
    assert.match(good.stdout, /^verify: 1 checks passed \(\d+ s\)\n$/);

    write('code.txt', 'bad');
    const bad = node('verify.mjs');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /1 of 1 checks failed[^]*FAIL {2}node check\.mjs[^]*code\.txt is bad/);
  });

  it('does not run when nothing changed', () => {
    assert.equal(hook('Stop'), undefined);
    assert.equal(runs(), 0);
  });

  it('runs one time after a change that passes', () => {
    write('new.txt', 'a new file that git does not know');
    assert.equal(hook('Stop'), undefined);
    assert.equal(hook('Stop'), undefined);
    assert.equal(runs(), 1);
  });

  it('runs after a change that is already in a commit', () => {
    write('code.txt', 'bad');
    git('commit', '--quiet', '--all', '--message', 'bad');
    hook('SessionStart', { source: 'compact' });
    assert.equal(hook('Stop').decision, 'block');
  });

  it('sends the agent back after a failure, but never two times', () => {
    write('code.txt', 'bad');
    const first = hook('Stop');
    assert.equal(first.decision, 'block');
    assert.match(first.reason, /code\.txt is bad/);

    const second = hook('Stop', { stop_hook_active: true });
    assert.equal(second.decision, undefined);
    assert.match(second.systemMessage, /still fail[^]*code\.txt is bad/);

    write('code.txt', 'good again');
    assert.equal(hook('Stop', { stop_hook_active: true }), undefined);
    assert.equal(runs(), 3);
  });

  it('says what to do when the dependencies are missing or old', () => {
    write('code.txt', 'changed');
    write('node_modules/.pnpm/lock.yaml', 'old');
    assert.match(hook('Stop').reason, /do not match pnpm-lock\.yaml\. Run: pnpm install/);
    rmSync(join(project, 'node_modules'), { recursive: true });
    assert.match(hook('Stop').reason, /are not installed\. Run: pnpm install/);
    assert.equal(runs(), 0);
  });

  it('says one time that the Node version is wrong', () => {
    write('.nvmrc', '1.2.3');
    assert.match(hook('Stop').reason, /^verify: This is Node .* needs 1\.2\.3\./);
    assert.equal(runs(), 0);
  });

  it('tells the agent about a CI step that it cannot run', () => {
    write('.github/workflows/ci.yml', '      - run: pnpm a && pnpm b\n');
    assert.match(hook('Stop').reason, /ci\.yml/);
  });

  it('waits while a subagent works', () => {
    write('code.txt', 'bad');
    assert.equal(hook('Stop', { background_tasks: [{ type: 'subagent' }] }), undefined);
    assert.equal(hook('Stop', { background_tasks: [{ type: 'shell' }] }).decision, 'block');
  });

  it('leaves git as it was', () => {
    write('new.txt', 'new');
    const before = git('count-objects').toString();
    hook('Stop');
    assert.equal(git('count-objects').toString(), before);
    assert.match(git('status', '--short').toString(), /\?\? new\.txt/);
  });
});

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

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

  it('reads a command that is on the next line, or that continues there', () => {
    for (const run of ['run:\n          pnpm verify:new', 'run: pnpm\n          verify:new']) {
      const checks = readChecks(`${ci}\n      - name: New\n        ${run}\n`);
      assert.ok(checks.includes('pnpm verify:new'), run);
    }
    assert.throws(() => readChecks(`${ci}\n      - run:\n`), /cannot run the step ""/);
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

  it('rejects a step with a setting that it does not use', () => {
    const settings = [
      'working-directory: apps/web',
      'env:\n          A: 1',
      'if: false',
      'shell: sh',
    ];
    for (const setting of settings) {
      const [step, key] = [`run: pnpm lint`, setting];
      for (const text of [`- ${step}\n        ${key}`, `- ${key}\n        ${step}`]) {
        assert.throws(() => readChecks(`${ci}\n      ${text}\n`), /"pnpm lint" has/, text);
      }
    }
    // The settings of a job are not settings of the step above it.
    readChecks(`${ci}\n      - run: pnpm lint\n  next:\n    if: true\n`);
  });

  it('rejects a form of YAML that it cannot read', () => {
    for (const text of [
      '      - { run: pnpm lint }',
      '      - { name: Lint, run: pnpm lint }',
      '      - "run": pnpm lint',
      '    defaults:\n      run:\n        working-directory: apps/web',
    ]) {
      assert.throws(() => readChecks(`${ci}\n${text}\n`), /ci\.yml: "verify" cannot read/, text);
    }
    readChecks(`${ci}\n      # - { run: pnpm lint }\n`);
  });

  it('rejects an old name in NOT_HERE', () => {
    assert.throws(() => readChecks(ci, { ...NOT_HERE, 'pnpm gone': '' }), /no step "pnpm gone"/);
  });
});

describe('the command and the hook', () => {
  let project;
  let path;
  const write = (file, text) => writeFileSync(join(project, file), text);
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: project });
  const node = (file, input) => {
    const { status, stdout, stderr } = spawnSync('node', [`scripts/${file}`], {
      cwd: project,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: join(project, 'node_modules/bin') + delimiter + path,
      },
      input: JSON.stringify(input),
      timeout: 20_000,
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
  const useChecks = (...checks) =>
    write(
      '.github/workflows/ci.yml',
      [...Object.keys(NOT_HERE), ...checks].map((step) => `      - run: ${step}\n`).join(''),
    );
  // A check that hangs, with a helper process. Both ignore a polite stop.
  const writeHang = () => {
    write(
      'helper.mjs',
      `import { writeFileSync } from 'node:fs';
       process.on('SIGTERM', () => {});
       writeFileSync('helper.pid', String(process.pid));
       setInterval(() => {}, 1000);`,
    );
    write(
      'hang.mjs',
      `import { spawn } from 'node:child_process';
       process.on('SIGTERM', () => {});
       spawn('node', ['helper.mjs'], { stdio: 'inherit' });`,
    );
  };
  const helperEnds = async () => {
    const pid = Number(readFileSync(join(project, 'helper.pid'), 'utf8'));
    for (let i = 0; i < 20; i++) {
      try {
        process.kill(pid, 0);
      } catch {
        return true;
      }
      await wait(50);
    }
    process.kill(pid, 'SIGKILL');
    return false;
  };
  const runs = () => readFileSync(join(project, 'runs.log'), 'utf8').length;

  // A project with one check. It fails while code.txt has "bad", and it counts its runs.
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'verify-test-'));
    path = process.env.PATH;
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

  it('stops a check that hangs, and still shows the other failure', () => {
    const steps = [...Object.keys(NOT_HERE), 'node hang.mjs', 'node check.mjs'];
    write('.github/workflows/ci.yml', steps.map((step) => `      - run: ${step}\n`).join(''));
    write('hang.mjs', `console.log('started'); setInterval(() => {}, 1000);`);
    write('code.txt', 'bad');
    write(
      'scripts/short.mjs',
      `import { verify } from './verify.mjs';
       console.log((await verify({ timeout: 1500 })).text);`,
    );
    const { stdout } = node('short.mjs');
    assert.match(stdout, /2 of 2 checks failed/);
    assert.match(stdout, /started[^]*stopped after 2 s/);
    assert.match(stdout, /code\.txt is bad/);
  });

  it('stops the processes that a check started', async () => {
    useChecks('node hang.mjs');
    writeHang();
    write(
      'scripts/short.mjs',
      `import { verify } from './verify.mjs';
       console.log((await verify({ timeout: 1000 })).text);`,
    );
    assert.match(node('short.mjs').stdout, /stopped after 1 s/);
    assert.ok(await helperEnds());
  });

  it('stops everything after Ctrl+C', async () => {
    useChecks('node hang.mjs');
    writeHang();
    const child = spawn('node', ['scripts/verify.mjs'], { cwd: project, stdio: 'ignore' });
    const ended = new Promise((done) => child.on('exit', (code, signal) => done(signal)));
    for (let i = 0; i < 100 && !existsSync(join(project, 'helper.pid')); i++) await wait(50);
    child.kill('SIGINT');
    assert.equal(await ended, 'SIGINT');
    assert.ok(await helperEnds());
  });

  it('has one limit for all checks together, and names the ones that did not start', () => {
    const checks = Array.from({ length: 9 }, (_, i) => `node wait.mjs ${i}`);
    useChecks(...checks);
    write('wait.mjs', 'setInterval(() => {}, 1000);');
    write(
      'scripts/short.mjs',
      `import { verify } from './verify.mjs';
       console.log((await verify({ timeout: 1500, total: 1000 })).text);`,
    );
    const { stdout } = node('short.mjs');
    assert.match(stdout, /9 of 9 checks failed/);
    assert.match(stdout, /stopped: all checks together have a limit of 1 s/);
    assert.match(stdout, /FAIL {2}node wait\.mjs 8\n.*did not start/);
  });

  it('does not save a pass when the files change during the checks', () => {
    useChecks('node repair.mjs');
    write(
      'repair.mjs',
      `import { writeFileSync } from 'node:fs'; writeFileSync('code.txt', 'good');`,
    );
    write('code.txt', 'bad');
    const { status, stdout } = node('verify.mjs');
    assert.match(stdout, /files changed while the checks ran/);
    assert.equal(status, 1);
    assert.equal(node('verify.mjs').status, 0);
    write('code.txt', 'bad');
    assert.equal(hook('Stop').decision, 'block');
  });

  it('names each failed check first, and keeps the end of a long output', () => {
    const steps = [...Object.keys(NOT_HERE), 'node long.mjs a', 'node long.mjs b'];
    write('.github/workflows/ci.yml', steps.map((step) => `      - run: ${step}\n`).join(''));
    write(
      'long.mjs',
      `console.log('first ' + 'x'.repeat(20_000) + ' last ' + process.argv[2]); process.exitCode = 1;`,
    );
    const { reason } = hook('Stop');
    assert.ok(reason.length < 10_000, String(reason.length));
    assert.match(
      reason.split('\n')[0],
      /2 of 2 checks failed.*node long\.mjs [ab], node long\.mjs [ab]$/,
    );
    for (const text of ['last a', 'last b', 'first ', 'pnpm verify'])
      assert.ok(reason.includes(text), text);
    assert.ok(node('verify.mjs').stdout.length > 40_000);
  });

  it('starts the checks on each version of Node 24', () => {
    // Before 24.2 `import.meta.main` does not exist, and the command ended without a check.
    const text = readFileSync(join(import.meta.dirname, 'verify.mjs'), 'utf8');
    assert.doesNotMatch(text, /if \(import\.meta\.main/);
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
    assert.match(second.systemMessage, /did not pass[^]*code\.txt is bad/);

    write('code.txt', 'good again');
    assert.equal(hook('Stop', { stop_hook_active: true }), undefined);
    assert.equal(runs(), 3);
  });

  it('does not run again for a failure that a person saw, until a file changes', () => {
    write('code.txt', 'bad');
    hook('Stop');
    hook('Stop', { stop_hook_active: true });
    assert.equal(hook('Stop'), undefined);
    assert.equal(runs(), 2);

    write('code.txt', 'bad in a different way');
    assert.equal(hook('Stop').decision, 'block');
  });

  it('runs the checks when the dependencies are there again', () => {
    write('code.txt', 'bad');
    write('node_modules/.pnpm/lock.yaml', 'old');
    hook('Stop');
    assert.match(hook('Stop', { stop_hook_active: true }).systemMessage, /do not match/);
    assert.equal(hook('Stop'), undefined);
    write('node_modules/.pnpm/lock.yaml', 'lock');
    assert.match(hook('Stop').reason, /code\.txt is bad/);
  });

  it('says what to do when the dependencies are missing or old', () => {
    write('code.txt', 'changed');
    write('node_modules/.pnpm/lock.yaml', 'old');
    assert.match(
      hook('Stop').reason,
      /do not match pnpm-lock\.yaml\. Run: pnpm install.* mise trust/,
    );
    rmSync(join(project, 'node_modules'), { recursive: true });
    assert.match(hook('Stop').reason, /are not installed\. Run: pnpm install.* mise trust/);
    assert.equal(runs(), 0);
  });

  it('sends the agent back one time in a session for a problem of the computer', () => {
    write('code.txt', 'bad');
    write('node_modules/.pnpm/lock.yaml', 'old');
    assert.match(hook('Stop').reason, /do not match[^]*If you cannot, say so/);
    hook('Stop', { stop_hook_active: true });

    // A later turn with other files: only the person gets a message.
    write('code.txt', 'bad in a different way');
    const later = hook('Stop');
    assert.equal(later.decision, undefined);
    assert.match(later.systemMessage, /did not pass[^]*do not match/);
    assert.equal(hook('Stop'), undefined);

    // After a repair, a fault in the code sends the agent back, and the same problem counts as new.
    write('node_modules/.pnpm/lock.yaml', 'lock');
    assert.match(hook('Stop').reason, /code\.txt is bad/);
    write('code.txt', 'bad again');
    write('node_modules/.pnpm/lock.yaml', 'old');
    assert.match(hook('Stop').reason, /do not match/);
  });

  it('remembers each problem of the computer until the checks can start', () => {
    const installed = 'node_modules/.pnpm/lock.yaml';
    const stop = (code) => {
      write('code.txt', code);
      return hook('Stop');
    };
    rmSync(join(project, installed));
    assert.match(stop('1').reason, /not installed/);
    write(installed, 'old');
    assert.match(stop('2').reason, /do not match/);
    rmSync(join(project, installed));
    assert.match(stop('3').systemMessage, /not installed/);
    write(installed, 'old');
    assert.match(stop('4').systemMessage, /do not match/);

    // The checks pass outside the hook, so the hook has nothing to run. The problems are new again.
    write(installed, 'lock');
    assert.equal(node('verify.mjs').status, 0);
    assert.equal(hook('Stop'), undefined);
    write(installed, 'old');
    assert.match(stop('5').reason, /do not match/);
  });

  it('says that pnpm is missing, one time in a session', () => {
    mkdirSync(join(project, 'node_modules/bin'));
    symlinkSync(process.execPath, join(project, 'node_modules/bin/node'));
    path = '/usr/bin:/bin';
    useChecks('pnpm --version');
    assert.match(hook('Stop').reason, /pnpm is not in PATH[^]*If you cannot, say so/);
    write('code.txt', 'changed');
    assert.match(hook('Stop').systemMessage, /pnpm is not in PATH/);

    // With pnpm again, a check that fails sends the agent back in each turn.
    path = process.env.PATH;
    useChecks('node check.mjs');
    for (const code of ['bad', 'bad in a different way']) {
      write('code.txt', code);
      assert.match(hook('Stop').reason, /code\.txt is bad/);
    }
  });

  it('runs the checks with the Node that mise has, when it starts with a different version', () => {
    write('.nvmrc', '1.2.3');
    for (const folder of ['bin', 'pinned/bin']) {
      mkdirSync(join(project, 'node_modules', folder), { recursive: true });
    }
    const program = (file, line) =>
      writeFileSync(join(project, 'node_modules', file), `#!/bin/sh\n${line}\n`, { mode: 0o755 });
    program('bin/mise', `[ "$*" = "where node@1.2.3" ] && echo "${project}/node_modules/pinned"`);
    program('pinned/bin/node', `echo pinned; exec "${process.execPath}" "$@"`);
    write('code.txt', 'bad');
    assert.match(hook('Stop').reason, /FAIL {2}node check\.mjs\npinned\n[^]*code\.txt is bad/);
    write('code.txt', 'good again');
    assert.equal(hook('Stop'), undefined);
    assert.equal(runs(), 2);
  });

  it('says that the Node version is wrong', () => {
    write('.nvmrc', '1.2.3');
    assert.match(hook('Stop').reason, /^verify: This is Node .* needs 1\.2\.3\./);
    assert.equal(runs(), 0);
  });

  it('tells the agent about a CI step that it cannot run', () => {
    const steps = [...Object.keys(NOT_HERE), 'pnpm a && pnpm b'];
    write('.github/workflows/ci.yml', steps.map((step) => `      - run: ${step}\n`).join(''));
    assert.match(hook('Stop').reason, /cannot run the step "pnpm a && pnpm b"/);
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

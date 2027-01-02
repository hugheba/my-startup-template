import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

// Only the start of the script. The script itself tests the generators, and CI runs it.
describe('the temporary copy for the generators', () => {
  let project;
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'verify-generators-test-'));
    for (const folder of ['scripts', 'bin', 'skills/one']) {
      mkdirSync(join(project, folder), { recursive: true });
    }
    const script = 'scripts/verify-generators.mjs';
    cpSync(join(import.meta.dirname, '..', script), join(project, script));
    writeFileSync(join(project, 'package.json'), '{ "devDependencies": {} }');
    writeFileSync(join(project, 'skills/one/SKILL.md'), 'text');
    execFileSync('git', ['init', '--quiet'], { cwd: project });
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));

  /** Runs the script with a `pnpm` that only does `line` and then fails, so the script stops there. */
  const run = (line, env) => {
    writeFileSync(join(project, 'bin/pnpm'), `#!/bin/sh\n${line}\nexit 1\n`, { mode: 0o755 });
    const { stdout, stderr } = spawnSync('node', ['scripts/verify-generators.mjs'], {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PATH: join(project, 'bin') + delimiter + process.env.PATH, ...env },
      timeout: 20_000,
    });
    assert.equal(stderr, '');
    return stdout;
  };

  it('keeps a link to a folder as a link', () => {
    symlinkSync('skills', join(project, 'linked'));
    assert.match(run('readlink linked; cat linked/one/SKILL.md'), /\nskills\ntext/);
  });

  it('is trusted by mise, and only the copy is', () => {
    const line = 'pwd -P; echo "$MISE_TRUSTED_CONFIG_PATHS"';
    const [, folder, trusted] = run(line, { MISE_TRUSTED_CONFIG_PATHS: undefined }).split('\n');
    assert.match(folder, /verify-generators-/);
    assert.equal(trusted, folder);
    const [, copy, both] = run(line, { MISE_TRUSTED_CONFIG_PATHS: '/other' }).split('\n');
    assert.equal(both, copy + delimiter + '/other');
  });
});

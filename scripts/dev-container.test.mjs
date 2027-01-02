// Runs the real dc.sh and lefthook.sh in a small Git project. Only `devcontainer`, `docker`, `pnpm`
// and Lefthook are stubs, and the `docker` stub passes on no more than Docker does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

// Takes the names of `-e` from its environment, like Docker, and nothing else from there.
const DOCKER = `#!/bin/bash
[ "$1" != ps ] || { cat "$HOME/blocks" 2>/dev/null; exit 0; }
printf '%s\\n' "$@" > "$HOME/docker.args"
shift
pass=()
while [ "$1" != box ]; do
  case "$1" in
    -e) case "$2" in *=*) pass+=("$2") ;; *) [ -z "\${!2+x}" ] || pass+=("$2=\${!2}") ;; esac; shift 2 ;;
    -w) cd "$2" || exit 1; shift 2 ;;
    -u) shift 2 ;;
    *) shift ;;
  esac
done
shift
exec env -i PATH="$PATH" HOME="$HOME" "\${pass[@]}" "$@"
`;
const DEVCONTAINER = `#!/bin/sh
env > "$HOME/up.env"
echo '{"containerId":"box","remoteUser":"vscode","remoteWorkspaceFolder":"'$HOME/project'"}'
`;
// In the container, `pnpm exec lefthook run <hook>`: notes the staged files, and fails for "bad".
const PNPM = `#!/bin/sh
set -e
echo "$*" > "$HOME/pnpm.args"
git diff --cached --name-only > "$HOME/staged"
! git diff --cached | grep -q '^+bad'
`;

let home;
let project;
let path;
const write = (file, text) => writeFileSync(join(project, file), text);
const program = (file, text) => {
  mkdirSync(dirname(join(home, file)), { recursive: true });
  writeFileSync(join(home, file), text);
  chmodSync(join(home, file), 0o755);
};
const note = (file) => readFileSync(join(home, file), 'utf8').trim().split('\n');
// No variable of this shell, so no Git setting and no secret of the person who runs the tests.
const run = (command, args, env = {}) =>
  spawnSync(command, args, {
    cwd: project,
    encoding: 'utf8',
    env: { PATH: path, HOME: home, TMPDIR: home, ...env },
  });
const git = (...args) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
const head = () => git('rev-parse', 'HEAD').stdout;
const dc = (args, env) => run('scripts/dc.sh', args, env);
const startContainer = () => {
  program('bin/devcontainer', DEVCONTAINER);
  program('bin/docker', DOCKER);
  program('bin/pnpm', PNPM);
};
const installLefthook = (text) => program('project/node_modules/.bin/lefthook', text);

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'dev-container-test-')));
  project = join(home, 'project');
  const gitFolder = dirname(spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim());
  path = [join(home, 'bin'), '/usr/bin', '/bin', gitFolder].join(delimiter);
  mkdirSync(join(project, 'scripts'), { recursive: true });
  for (const file of ['dc.sh', 'lefthook.sh']) {
    cpSync(join(import.meta.dirname, file), join(project, 'scripts', file));
  }
  write('.gitignore', 'node_modules\n');
  write('code.txt', 'good\n');
  git('init', '--quiet');
  git('add', '.');
  git('commit', '--quiet', '--message', 'start');
  // What Lefthook writes for `lefthook: scripts/lefthook.sh`, without its other ways to start.
  program('project/.git/hooks/pre-commit', '#!/bin/sh\nscripts/lefthook.sh run pre-commit "$@"\n');
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('the Git hooks', () => {
  const change = (text) => write('code.txt', `${text}\n`);
  const assertStops = (...args) => {
    const before = head();
    const { status, stderr } = git('commit', '--message', 'change', ...args);
    assert.notEqual(status, 0);
    assert.equal(head(), before);
    return stderr;
  };

  it('start with lefthook.sh', () => {
    const settings = readFileSync(join(import.meta.dirname, '../lefthook.yml'), 'utf8');
    assert.match(settings, /^lefthook: scripts\/lefthook\.sh$/m);
  });

  it('use the installed Lefthook when it works', () => {
    startContainer();
    installLefthook('#!/bin/sh\necho "$*" > "$HOME/lefthook.args"\n');
    change('good again');
    assert.equal(git('commit', '--all', '--message', 'change').status, 0);
    assert.deepEqual(note('lefthook.args'), ['run pre-commit']);
    assert.ok(!existsSync(join(home, 'docker.args')));
  });

  it('stop the commit when a check of the installed Lefthook fails', () => {
    startContainer();
    installLefthook('#!/bin/sh\n[ "$1" = version ]\n');
    change('bad');
    assertStops('--all');
    assert.ok(!existsSync(join(home, 'docker.args')));
  });

  it('stop the commit when no Lefthook works and the container cannot run', () => {
    change('good again');
    const stopsInEachCase = (reason) => {
      assert.match(assertStops('--all'), reason);
      // Packages for a different system, and then no packages.
      installLefthook('#!/bin/sh\nexit 1\n');
      assert.match(assertStops('--all'), reason);
      rmSync(join(project, 'node_modules'), { recursive: true });
    };
    stopsInEachCase(/(docker|devcontainer).*(not found|No such file)/);
    program('bin/docker', DOCKER);
    stopsInEachCase(/devcontainer.*(not found|No such file)/);
    program('bin/devcontainer', '#!/bin/sh\necho "no Docker here" >&2\nexit 1\n');
    stopsInEachCase(/no Docker here/);
    // The start works, but then the container is gone.
    program('bin/devcontainer', DEVCONTAINER);
    program(
      'bin/docker',
      '#!/bin/sh\n[ "$1" != ps ] || exit 0\necho "no such container" >&2\nexit 1\n',
    );
    stopsInEachCase(/no such container/);
  });

  // For these Git uses a temporary index. Without it, Lefthook sees no staged files and skips.
  for (const [name, ...args] of [
    ['git commit'],
    ['git commit --all', '--all'],
    ['git commit <file>', '--', 'code.txt'],
  ]) {
    it(`give the container the files of "${name}"`, () => {
      startContainer();
      change('bad');
      if (args.length === 0) git('add', 'code.txt');
      assertStops(...args);
      assert.deepEqual(note('staged'), ['code.txt']);

      change('good again');
      if (args.length === 0) git('add', 'code.txt');
      assert.equal(git('commit', '--message', 'change', ...args).status, 0);
      assert.deepEqual(note('staged'), ['code.txt']);
      assert.deepEqual(note('pnpm.args'), ['exec lefthook run pre-commit']);
    });
  }

  it('stop when the container cannot see the temporary index', () => {
    startContainer();
    const result = run('scripts/lefthook.sh', ['run', 'pre-commit'], { GIT_INDEX_FILE: '/gone' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /the container cannot see \/gone/);
    assert.ok(!existsSync(join(home, 'pnpm.args')));
  });
});

describe('dc.sh', () => {
  beforeEach(startContainer);

  it('stops before the start when an argument is wrong', () => {
    const cases = [[], ['-e'], ['-e', 'NAME'], ['-e', '', 'true'], ['-e', 'NAME=s3cret', 'true']];
    for (const args of cases) {
      const { status, stdout, stderr } = dc(args);
      assert.equal(status, 2, args.join(' '));
      assert.match(stderr, /dc\.sh/);
      // The message can be in a log, so it does not repeat a value.
      assert.doesNotMatch(stdout + stderr, /s3cret/);
    }
    assert.ok(!existsSync(join(home, 'up.env')));
  });

  it('passes on the arguments, the output and the exit code', () => {
    const { status, stdout, stderr } = dc([
      ...['sh', '-c', 'printf "%s|" "$@"; echo problem >&2; exit 7', 'sh'],
      ...['a b', '', '-e', '$HOME'],
    ]);
    assert.deepEqual([status, stdout, stderr], [7, 'a b||-e|$HOME|', 'problem\n']);
  });

  it('gives a worktree the same free host ports, and its own volumes', () => {
    const settings = (...taken) => {
      writeFileSync(join(home, 'blocks'), taken.map((block) => `${block}\n`).join(''));
      // A block from the shell of the person belongs to a different container.
      assert.equal(dc(['true'], { PORT_BLOCK: '200' }).status, 0);
      const env = Object.fromEntries(note('up.env').map((line) => line.split('=')));
      assert.match(env.DC_SUFFIX, /^-[0-9a-f]{8}$/);
      return Number(env.PORT_BLOCK);
    };
    const first = settings();
    assert.ok(first >= 330 && first <= 489);
    assert.equal(settings(), first);
    const next = settings('', 200, first);
    assert.ok(next >= 330 && next <= 489 && next !== first);
    // All blocks but one, so the search also goes from the last block to the first one.
    const all = Array.from({ length: 160 }, (_, index) => 330 + index);
    for (const free of [330, 489]) assert.equal(settings(...all.filter((b) => b !== free)), free);
  });

  it('gives a secret to the command, but not to the start or to an argument', () => {
    const { stdout } = dc(['-e', 'TOKEN', 'sh', '-c', 'echo "$TOKEN ${OTHER-unset}"'], {
      TOKEN: 's3cret',
      OTHER: 'value',
    });
    assert.equal(stdout, 's3cret unset\n');
    assert.ok(note('docker.args').includes('TOKEN'));
    for (const file of ['docker.args', 'up.env']) {
      assert.doesNotMatch(note(file).join('\n'), /s3cret/, file);
    }
  });
});

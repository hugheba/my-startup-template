#!/usr/bin/env node
/* `pnpm gen`: checks the arguments, then starts the generators in turbo/generators/config.ts.
 * It accepts one form with values, because nobody answers a question there. Without this check, the
 * tool asks one for a missing value or "_", ignores a value too many or a second --args, and ends
 * with success for a generator that does not exist. */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const VALUES = {
  feature: ['<name>'],
  component: ['<name>', '<feature or "ui">'],
  route: ['<path>', '<feature>'],
};

const args = process.argv.slice(2);
const [name, flag, ...values] = args;
const isHelp = args.length === 1 && /^(-h|--help)$/.test(name);
const isQuestion = args.length === 0 || (args.length === 1 && Object.hasOwn(VALUES, name));
const isComplete =
  Object.hasOwn(VALUES, name ?? '') &&
  /^(-a|--args)$/.test(flag) &&
  values.length === VALUES[name].length &&
  !values.some((value) => /^(-|_+$)/.test(value));
if (!isHelp && !isQuestion && !isComplete) {
  console.error('Nothing was written. Use one of these, with each value:');
  for (const [generator, names] of Object.entries(VALUES)) {
    console.error(`  pnpm gen ${generator} --args ${names.join(' ')}`);
  }
  process.exit(1);
}

const cli = join(import.meta.dirname, '../node_modules/@turbo/gen/dist/cli.js');
const { status } = spawnSync(process.execPath, [cli, 'run', ...args], { stdio: 'inherit' });
process.exitCode = status ?? 1;

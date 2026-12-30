#!/usr/bin/env node
/* `pnpm gen`: checks the arguments, then starts the generators in turbo/generators/config.ts.
 * After --args nobody answers a question. Without this check, the tool asks one for a missing value
 * or "_", ignores a value too many, and ends with success for a generator that does not exist. */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const VALUES = {
  feature: ['<name>'],
  component: ['<name>', '<feature or "ui">'],
  route: ['<path>', '<feature>'],
};

const args = process.argv.slice(2);
const [name] = args;
const start = args.findIndex((value) => value === '--args' || value === '-a');
const rest = args.slice(start + 1);
const end = rest.findIndex((value) => value.startsWith('-'));
const values = end === -1 ? rest : rest.slice(0, end);

const wrongName = name && !name.startsWith('-') && !Object.hasOwn(VALUES, name);
const wrongValues =
  start !== -1 &&
  (values.length !== VALUES[name]?.length || values.some((value) => /^_+$/.test(value)));
if (wrongName || wrongValues) {
  console.error('Nothing was written. Use one of these, with each value:');
  for (const [generator, names] of Object.entries(VALUES)) {
    console.error(`  pnpm gen ${generator} --args ${names.join(' ')}`);
  }
  process.exit(1);
}

const cli = join(import.meta.dirname, '../node_modules/@turbo/gen/dist/cli.js');
const { status } = spawnSync(process.execPath, [cli, 'run', ...args], { stdio: 'inherit' });
process.exitCode = status ?? 1;

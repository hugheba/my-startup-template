import { dirname } from 'node:path';

import ts from 'typescript';

/* Tells eslint-plugin-import which file an import means. TypeScript itself answers, from the
 * tsconfig.json of the app, so `@/`, relative paths and missing extensions all work and the
 * alias has no second home here. Without a resolver the import rules pass in silence. */

/** The version of the resolver interface of eslint-plugin-import. */
export const interfaceVersion = 2;

const optionsByConfig = new Map();

function compilerOptions(tsconfig) {
  if (!optionsByConfig.has(tsconfig)) {
    const { config, error } = ts.readConfigFile(tsconfig, ts.sys.readFile);
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
    // Only the options matter here, so do not search the disk for source files.
    const host = { ...ts.sys, readDirectory: () => [] };
    const { options } = ts.parseJsonConfigFileContent(config, host, dirname(tsconfig));
    optionsByConfig.set(tsconfig, { ...options, allowJs: true });
  }
  return optionsByConfig.get(tsconfig);
}

export function resolve(source, file, { tsconfig }) {
  const find = (host) =>
    ts.resolveModuleName(source, file, compilerOptions(tsconfig), host).resolvedModule
      ?.resolvedFileName;
  // TypeScript looks for `globals.css.ts`, so a second search answers with the stylesheet itself.
  const path =
    find(ts.sys) ??
    find({
      ...ts.sys,
      fileExists: (name) => ts.sys.fileExists(name.replace(/\.ts$/, '')),
    })?.replace(/\.ts$/, '');
  return path ? { found: true, path } : { found: false };
}

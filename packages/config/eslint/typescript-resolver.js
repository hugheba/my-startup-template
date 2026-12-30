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
  const { resolvedModule } = ts.resolveModuleName(source, file, compilerOptions(tsconfig), ts.sys);
  return resolvedModule ? { found: true, path: resolvedModule.resolvedFileName } : { found: false };
}

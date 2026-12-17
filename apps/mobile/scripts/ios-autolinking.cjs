'use strict';

// Expo 58 autolinking passes a fixed 5 s timeout to the Swift scanner.
// Adapt only this process's scanner call. Preserve the installed executable,
// package roots, compiler defines, schema checks and all error handling.
if (process.argv.includes('generate-modules-provider')) {
  const core = require.resolve('expo-modules-core/package.json');
  const scanner = require(require.resolve('expo-modules-macros', { paths: [core] }));
  const scan = scanner.scanModules;
  if (typeof scan !== 'function') throw Error('Expo scanner API unavailable');
  scanner.scanModules = async (roots, options) => {
    const timeout = Math.max(90_000, options?.timeout ?? 0);
    const output = await scan(roots, { ...options, timeout });
    console.log(`Expo module scan completed in ${output.stats.durationMs} ms (limit ${timeout} ms)`);
    return output;
  };
}

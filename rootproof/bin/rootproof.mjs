#!/usr/bin/env node
// The `rootproof` command, run from a checkout (specs/rootproof-spec.md §7). What it does with files, streams and the
// process is in shell.mjs; this file says where the code and the version come from.
//
// The source is TypeScript, so it is loaded through Vite, as Rootplant's command is. No server listens and nothing goes
// over the network. `npm run build:cli` makes one file that needs neither the checkout nor Vite (single-file.mjs).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitVersion } from '../scripts/version.mjs';
import { runShell } from './shell.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = gitVersion();
// src/core/version.ts reads this constant; the build defines it, and here it is set before the code is loaded
globalThis.__ROOTPROOF_VERSION__ = version;

let vite;
try {
  const { createServer } = await import('vite');
  vite = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    cacheDir: join(root, 'node_modules/.vite-cli'),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
} catch (err) {
  process.stderr.write(`rootproof: cannot load the code. Run "npm ci --ignore-scripts" in ${root} first. (${err.message.split('\n')[0]})\n`);
  process.exit(1);
}

await runShell({
  version,
  load: async () => {
    const { runCli } = await vite.ssrLoadModule('/src/cli/commands.ts');
    const { CliError } = await vite.ssrLoadModule('/src/cli/args.ts');
    return { runCli, CliError };
  },
  close: () => vite.close(),
});

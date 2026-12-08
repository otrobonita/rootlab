#!/usr/bin/env node
// The `rootplant` command, run from a checkout (specs/cli-spec.md). What it does with files, streams and the process is in
// shell.mjs; this file says where the code and the version come from.
//
// The core imports its templates the way Vite does, so the source is loaded through Vite.
// No server listens and nothing goes over the network (RP-CLI-005). `npm run build:cli` makes one file that needs neither
// the checkout nor Vite (single-file.mjs).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitVersion } from '../scripts/version.mjs';
import { runShell } from './shell.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = gitVersion();
// src/core/version.ts reads this constant; the build defines it, and here it is set before the core is loaded
globalThis.__ROOTPLANT_VERSION__ = version;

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
  process.stderr.write(`rootplant: cannot load the code. Run "npm ci --ignore-scripts" in ${root} first. (${err.message.split('\n')[0]})\n`);
  process.exit(1);
}

await runShell({
  version,
  load: async () => {
    const { runCli } = await vite.ssrLoadModule('/src/cli/main.ts');
    const { CliError } = await vite.ssrLoadModule('/src/cli/args.ts');
    return { runCli, CliError };
  },
  close: () => vite.close(),
});

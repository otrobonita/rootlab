// The `rootplant` command as one file (RP-CLI-009). This is what `npm run build:cli` (scripts/build-cli.mjs) bundles: the
// commands, the core, the templates and the packages they use, so that the built file needs only Node. It is not run as
// it stands here: plain Node cannot load the TypeScript it imports.
//
// The version is the one the build read from Git and wrote in as a constant. The built file asks nobody: where it runs
// there may be no Git, and it is the commit it was built from wherever it is copied to.
import { CliError } from '../src/cli/args.ts';
import { runCli } from '../src/cli/main.ts';
import { runShell } from './shell.mjs';

await runShell({ version: __ROOTPLANT_VERSION__, load: async () => ({ runCli, CliError }) });

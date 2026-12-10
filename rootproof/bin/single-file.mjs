// The `rootproof` command as one file. This is what `npm run build:cli` (scripts/build-cli.mjs) bundles: the commands, the
// core and the packages they use, so that the built file needs only Node. It is not run as it stands here: plain Node
// cannot load the TypeScript it imports.
//
// The version is the one the build read from Git and wrote in as a constant.
import { CliError } from '../src/cli/args.ts';
import { runCli } from '../src/cli/commands.ts';
import { runShell } from './shell.mjs';

await runShell({ version: __ROOTPROOF_VERSION__, load: async () => ({ runCli, CliError }) });

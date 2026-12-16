// The part of the `rootproof` command that touches the file system, the streams and the process. It hands the arguments to
// `runCli` (src/cli/commands.ts), prints what comes back, writes the files and sets the exit code. Both ways of running the
// command use it: from a checkout (rootproof.mjs) and as one built file (single-file.mjs). It starts no process and opens no
// socket (PRF-SEC-005).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Whether standard output is a terminal that takes colour, and how many. None for a pipe or a file, with NO_COLOR set to
 * anything, with TERM=dumb, or with --json (CLI-022).
 */
function colorDepth() {
  const env = process.env;
  if (process.stdout.isTTY && (process.stdout.columns ?? 80) < 59) return undefined;
  if (!process.stdout.isTTY || (env.NO_COLOR ?? '') !== '' || env.TERM === 'dumb' || process.argv.includes('--json')) return undefined;
  return /^(truecolor|24bit)$/i.test(env.COLORTERM ?? '') || env.WT_SESSION ? 'truecolor' : '256';
}

/** Runs the command once. `load` gives `{ runCli, CliError }`; `close` is called when the work is done. */
export async function runShell({ version, load, close = async () => {} }) {
  const started = Date.now();
  const quiet = process.argv.includes('--quiet');
  const json = process.argv.includes('--json');
  let output;
  let written = 0;
  try {
    const { runCli, CliError } = await load();
    const readBytes = (path) => {
      try {
        return new Uint8Array(readFileSync(path));
      } catch (err) {
        if (err.code === 'ENOENT') throw new CliError('not_found', 'The file does not exist.', { subject: path });
        if (err.code === 'EISDIR') throw new CliError('unreadable', 'It is a folder, not a file.', { subject: path });
        throw new CliError('unreadable', `The file cannot be read: ${err.code ?? 'unknown error'}.`, { subject: path });
      }
    };
    output = runCli(process.argv.slice(2), {
      version,
      debug: Boolean(process.env.ROOTPROOF_DEBUG),
      color: colorDepth(),
      readBytes,
      exists: (path) => existsSync(path),
      listFolder: (path) => (existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : null),
    });
    // every check has passed before the first file is written; each is written whole or not at all (CLI-042)
    for (const file of output.files) {
      const target = resolve(file.path);
      const part = `${target}.part`;
      try {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(part, file.content);
        renameSync(part, target);
        written += 1;
      } catch (err) {
        rmSync(part, { force: true });
        throw Object.assign(new Error(`${file.path} could not be written: ${err.code ?? err.message}.`), { writeFailed: true });
      }
    }
    for (const path of output.remove) rmSync(resolve(path), { force: true });
    for (const path of output.removeEmpty) {
      try {
        rmdirSync(resolve(path));
      } catch (err) {
        // what a person put there stays, and its folder with it
        if (!['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(err.code)) throw err;
      }
    }
  } catch (err) {
    const document = { tool: 'rootproof', version, command: process.argv[2] ?? null, ok: false, error: { code: err.writeFailed ? 'write_failed' : 'internal', message: err.message } };
    output = {
      exitCode: 1,
      stdout: json ? `${JSON.stringify(document, null, 2)}\n` : '',
      stderr: `rootproof: ${err.writeFailed || !process.env.ROOTPROOF_DEBUG ? err.message : err.stack}\n`,
      files: [],
      remove: [],
      removeEmpty: [],
    };
  } finally {
    await close();
  }

  process.stdout.write(output.stdout);
  process.stderr.write(output.stderr);
  // how long the work took is told on standard error only, so the result stays the same bytes each time (CLI-023)
  if (written > 0 && !quiet && !json) process.stderr.write(`rootproof: wrote ${written} ${written === 1 ? 'file' : 'files'} in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  process.exitCode = output.exitCode;
  // When the command did its work, one line that names the rootlab verb to use instead (specs/rootlab-cli-spec.md RLC-041).
  // Not after an error, which stays one line (CLI-032), not when rootlab started this process, and not with --quiet, --json,
  // --help or --version.
  const verb = process.argv[2];
  const plain = !['--quiet', '--json', '--help', '-h', '--version'].some((f) => process.argv.includes(f));
  if (output.exitCode === 0 && plain && verb !== undefined && !verb.startsWith('-') && process.env.ROOTLAB_DISPATCH !== '1') {
    process.stderr.write(`rootproof: "rootlab ${verb}" does the same; rootproof.mjs goes away in v3.0.0.\n`);
  }
}

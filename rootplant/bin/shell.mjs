// The part of the `rootplant` command that touches the file system, the streams and the process (RP-CLI-003). It reads the
// files the caller names, hands the arguments to `runCli` (src/cli/main.ts), prints what comes back, writes the files and
// sets the exit code. Both ways of running the command use it: from a checkout (rootplant.mjs) and as one built file
// (single-file.mjs).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Runs the command once. `load` gives `{ runCli, CliError }`; `close` is called when the work is done, whether it failed or
 * not. Nothing goes over the network (RP-CLI-005).
 */
/**
 * Whether standard output is a terminal that takes colour, and how many (specs/cli-spec.md RP-CLI-040, CLI-022). None for a
 * pipe or a file, with NO_COLOR set to anything, with TERM=dumb, or with --json.
 */
function colorDepth() {
  const env = process.env;
  // A terminal narrower than the banner (59 columns) gets the plain help, since the banner would wrap
  if (process.stdout.isTTY && (process.stdout.columns ?? 80) < 59) return undefined;
  if (!process.stdout.isTTY || (env.NO_COLOR ?? '') !== '' || env.TERM === 'dumb' || process.argv.includes('--json')) return undefined;
  return /^(truecolor|24bit)$/i.test(env.COLORTERM ?? '') || env.WT_SESSION ? 'truecolor' : '256';
}

export async function runShell({ version, load, close = async () => {} }) {
  const started = Date.now();
  const read = (CliError, path, encoding) => {
    try {
      return readFileSync(path, encoding);
    } catch (err) {
      if (err.code === 'ENOENT') throw new CliError('not_found', `${path} does not exist.`);
      if (err.code === 'EISDIR') throw new CliError('unreadable', `${path} is a folder, not a file.`);
      throw new CliError('unreadable', `${path} cannot be read: ${err.code ?? err.message}.`);
    }
  };

  // a file is written whole or not at all: under another name first, then renamed (CLI-042)
  let written = 0;
  const writeWhole = (file) => {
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
  };
  const remove = (path) => {
    try {
      rmSync(resolve(path), { force: true });
    } catch (err) {
      throw Object.assign(new Error(`${path} could not be removed: ${err.code ?? err.message}.`), { writeFailed: true });
    }
  };
  const quiet = process.argv.includes('--quiet');
  let lap = Date.now();

  let output;
  try {
    const { runCli, CliError } = await load();
    output = runCli(process.argv.slice(2), {
      version,
      debug: Boolean(process.env.ROOTPLANT_DEBUG),
      color: colorDepth(),
      exists: (path) => existsSync(path),
      listFolder: (path) => (existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : null),
      write: writeWhole,
      remove,
      // how long a bundle took is told here only, so the result stays the same bytes each time (CLI-023)
      progress: (line) => {
        if (!quiet) process.stderr.write(`${line} ${((Date.now() - lap) / 1000).toFixed(1)} s\n`);
        lap = Date.now();
      },
      readFile: (path) => read(CliError, path, 'utf8'),
      readBytes: (path) => new Uint8Array(read(CliError, path)),
      // the clock, read only for --time-anchor now; the scenario then holds the time, so the bundle can be made again
      now: () => new Date(),
    });
    for (const file of output.files) writeWhole(file);
  } catch (err) {
    const message = err.writeFailed || !process.env.ROOTPLANT_DEBUG ? err.message : err.stack;
    // with --json, a failure is one JSON document too (CLI-021)
    const document = { tool: 'rootplant', version, command: process.argv[2] ?? null, ok: false, error: { code: err.writeFailed ? 'write_failed' : 'internal', message: err.message } };
    output = { exitCode: 1, stdout: process.argv.includes('--json') ? `${JSON.stringify(document, null, 2)}\n` : '', stderr: `rootplant: ${message}\n`, files: [] };
  } finally {
    await close();
  }

  process.stdout.write(output.stdout);
  process.stderr.write(output.stderr);
  // how long the work took is told on standard error only, so the result stays the same bytes each time (CLI-023)
  if (written > 0 && !quiet) process.stderr.write(`rootplant: wrote ${written} ${written === 1 ? 'file' : 'files'} in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  process.exitCode = output.exitCode;
  // When the command did its work, one line that names the rootlab verb to use instead (specs/rootlab-cli-spec.md RLC-041).
  // Not after an error, which stays one line (CLI-032), not when rootlab started this process, and not with --quiet, --json,
  // --help or --version.
  const verb = process.argv[2];
  const plain = !['--quiet', '--json', '--help', '-h', '--version'].some((f) => process.argv.includes(f));
  if (output.exitCode === 0 && plain && verb !== undefined && !verb.startsWith('-') && process.env.ROOTLAB_DISPATCH !== '1') {
    process.stderr.write(`rootplant: "rootlab ${verb}" does the same; rootplant.mjs goes away in v3.0.0.\n`);
  }
}

/**
 * What the command gets from outside and what it hands back (specs/cli-spec.md, RP-CLI-003). The commands are pure: they
 * read through `CliIo` and return a `CliOutput`; `bin/rootplant.mjs` does the reading, the printing and the writing.
 */

import type { ExitCode } from './args.ts';

export interface CliIo {
  /** The version of this checkout, from Git (scripts/version.mjs). It goes into every manifest (RP-CLI-008). */
  version: string;
  /** The text of a file. Throws a `CliError` (`not_found` or `unreadable`) when it cannot be had. */
  readFile: (path: string) => string;
  /** The bytes of a file, with the same errors. */
  readBytes: (path: string) => Uint8Array;
  exists: (path: string) => boolean;
  /** The names in a folder, or null when the path is not a folder. */
  listFolder: (path: string) => string[] | null;
  /**
   * Writes a file at once, whole or not at all. A command that makes many files hands each over as it is made, so a long run
   * holds one bundle in memory and a stopped run leaves what it finished (RP-CLI-037). Without it, files come back in the output.
   */
  write?: (file: OutputFile) => void;
  /** Removes a file at once; a file that is not there is no error. Given together with `write`. */
  remove?: (path: string) => void;
  /** The clock. Read only for `--time-anchor now`, whose time the scenario then holds (RP-CLI-016). */
  now?: () => Date;
  /** A line of progress for standard error. */
  progress?: (line: string) => void;
  /** Show where an unforeseen error came from (ROOTPLANT_DEBUG). */
  debug?: boolean;
  /**
   * Whether standard output is a terminal that takes colour, and how many colours (RP-CLI-040). The shell leaves it out for a
   * pipe, a file, `NO_COLOR`, `TERM=dumb` and `--json`; then nothing the command prints has a colour code (CLI-022).
   */
  color?: 'truecolor' | '256';
}

export interface OutputFile {
  path: string;
  content: string | Uint8Array;
}

export interface CliOutput {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
  /** Files to write, each whole or not at all (CLI-042). Empty when nothing is to be written. */
  files: OutputFile[];
}

/** What a command did. */
export interface Done {
  /** The result as a person reads it. */
  plain: string;
  /** The result for `--json`, under the keys the spec names. */
  json: Record<string, unknown>;
  files?: OutputFile[];
  /** Warnings for standard error; `--quiet` drops them. */
  notes?: string[];
  /** The input was fine and the work failed (exit 1, CLI-033). The result is still printed: it says what failed. */
  failure?: { code: 'invalid_bundle' | 'skipped'; message: string };
}

/** A path under a folder, with `/`, which every operating system takes (CLI-024). */
export const joinPath = (folder: string, name: string): string => `${folder.replace(/[\\/]+$/, '')}/${name}`;

export const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path;

/**
 * The command line's arguments (rootplant/specs/cli-conventions.md, section 2; specs/rootproof-spec.md §7). Pure: reads no
 * file and writes nothing.
 */

import { parseArgs } from 'node:util';

/** 0 done, 1 a check or scoring failed, 2 a wrong flag or input before any work (spec §7). */
export type ExitCode = 0 | 1 | 2;

/** Codes of exit 2: the input was wrong before any work. */
export type UsageCode = 'unknown_flag' | 'missing_flag' | 'usage' | 'exists' | 'not_found' | 'unreadable';
/** Codes of exit 1: the input was read and a check or scoring failed. */
export type FailureCode =
  | 'invalid_archive'
  | 'invalid_bundle'
  | 'invalid_answer'
  | 'invalid_scorecard'
  | 'duplicate_answer'
  | 'mixed_tools'
  | 'incompatible_scorecards'
  | 'validation_failed'
  | 'internal';
export type ErrorCode = UsageCode | FailureCode;

const USAGE_CODES: readonly string[] = ['unknown_flag', 'missing_flag', 'usage', 'exists', 'not_found', 'unreadable'];

export interface ErrorDetail {
  /** The file the error concerns; left out of anything a held-out run prints. */
  subject?: string;
  pointer?: string;
  rule?: string;
}

export class CliError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: ExitCode;
  readonly detail: ErrorDetail;

  constructor(code: ErrorCode, message: string, detail: ErrorDetail = {}) {
    // one line, whatever the cause wrote (CLI-032)
    super(message.replace(/\s*\n\s*/g, ' ').trim());
    this.code = code;
    this.exitCode = USAGE_CODES.includes(code) ? 2 : 1;
    this.detail = detail;
  }
}

type FlagKind = 'string' | 'boolean';
export type FlagTable = Record<string, { kind: FlagKind; value?: string; help: string }>;

/** Flags every verb has. */
export const COMMON_FLAGS: FlagTable = {
  json: { kind: 'boolean', help: 'Print one JSON document.' },
  quiet: { kind: 'boolean', help: 'Print nothing on standard error except an error.' },
  help: { kind: 'boolean', help: 'Print this help.' },
};

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

/** Reads flags by a table. Nothing is guessed and nothing is ignored (CLI-013). */
export function parseFlags(argv: readonly string[], table: FlagTable): ParsedArgs {
  const options: Record<string, { type: 'string' | 'boolean'; short?: string; multiple?: boolean }> = {};
  for (const [name, flag] of Object.entries(table)) {
    options[name] = flag.kind === 'boolean' ? { type: 'boolean' } : { type: 'string', multiple: true };
  }
  if (options.help) options.help.short = 'h';
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options, allowPositionals: true, strict: true });
  } catch (err) {
    const message = (err as Error).message.split('\n')[0]!.replace(/\. To specify a positional.*$/, '.');
    const code = (err as { code?: string }).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? 'unknown_flag' : 'usage';
    throw new CliError(code, message);
  }
  const flags: ParsedArgs['flags'] = {};
  for (const [name, raw] of Object.entries(parsed.values)) {
    if (raw === undefined) continue;
    if (table[name]!.kind === 'boolean') {
      flags[name] = true;
      continue;
    }
    const values = raw as string[];
    if (values.some((v) => v === '')) throw new CliError('missing_flag', `--${name} needs a value.`);
    // a list is one value with commas, never a flag given twice (CLI-012)
    if (values.length > 1) throw new CliError('usage', `--${name} is given ${values.length} times. Give it once; separate several values with commas.`);
    flags[name] = values[0]!;
  }
  return { positionals: parsed.positionals, flags };
}

/** The value of a flag that must be given. */
export function required(flags: ParsedArgs['flags'], name: string, verb: string): string {
  const value = flags[name];
  if (typeof value !== 'string') throw new CliError('missing_flag', `"${verb}" needs --${name}.`);
  return value;
}

/** A value with commas as its parts (CLI-012). */
export function commaList(flag: string, value: string): string[] {
  const parts = value.split(',').map((p) => p.trim());
  if (parts.some((p) => p === '')) throw new CliError('usage', `--${flag} has an empty value in "${value}".`);
  return parts;
}

export function oneOf<T extends string>(what: string, value: string, known: readonly T[]): T {
  if ((known as readonly string[]).includes(value)) return value as T;
  throw new CliError('usage', `Unknown ${what} "${value}". Known: ${known.join(', ')}.`);
}

/** The lines of a verb's help: usage, every flag, one example (CLI-014). */
export function helpText(usage: string, about: string, table: FlagTable, example: string): string {
  const rows = Object.entries(table).map(([name, flag]) => [`--${name}${flag.kind === 'boolean' ? '' : ` ${flag.value ?? '<value>'}`}`, flag.help]);
  const width = Math.max(...rows.map(([left]) => left!.length));
  return [`Usage: ${usage}`, '', about, '', 'Flags:', ...rows.map(([left, right]) => `  ${left!.padEnd(width)}  ${right}`), '', 'Example:', `  ${example}`, ''].join('\n');
}

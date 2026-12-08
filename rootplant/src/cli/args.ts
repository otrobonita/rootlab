/**
 * The command line's arguments (specs/cli-conventions.md, section 2; specs/cli-spec.md). Pure: reads no file and writes nothing.
 */

import { parseArgs } from 'node:util';

/** Exit codes of the conventions: 0 done, 1 the work failed, 2 bad input (CLI-030, CLI-031, CLI-033). */
export type ExitCode = 0 | 1 | 2;

/** Stable words for an error (CLI-032, cli-spec section 5). */
export type ErrorCode =
  | 'usage'
  | 'unknown_value'
  | 'invalid_scenario'
  | 'flag_without_effect'
  | 'not_found'
  | 'unreadable'
  | 'exists'
  | 'internal';

export interface ErrorDetail {
  pointer?: string;
  rule?: string;
  /** Every finding of an invalid scenario, the first of which is also `pointer` and `rule`. */
  findings?: Array<{ rule: string; pointer: string; message: string }>;
}

export class CliError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: ExitCode;
  readonly detail: ErrorDetail;

  constructor(code: ErrorCode, message: string, detail: ErrorDetail = {}) {
    // one line, whatever the cause wrote (CLI-032)
    super(message.replace(/\s*\n\s*/g, ' ').trim());
    this.code = code;
    this.exitCode = code === 'internal' ? 1 : 2;
    this.detail = detail;
  }
}

type FlagKind = 'string' | 'boolean' | 'list';
export type FlagTable = Record<string, { kind: FlagKind; value?: string; help: string }>;

/** Flags every verb has (conventions, section 3). */
export const COMMON_FLAGS: FlagTable = {
  json: { kind: 'boolean', help: 'Print one JSON document.' },
  quiet: { kind: 'boolean', help: 'Print nothing on standard error except an error.' },
  help: { kind: 'boolean', help: 'Print this help.' },
};

export interface ParsedArgs {
  positionals: string[];
  /** A string flag's value, `true` for a boolean flag, the values of a flag that may be repeated. Absent when not given. */
  flags: Record<string, string | boolean | string[]>;
}

/**
 * Reads flags by a table. An unknown flag, a missing value and a value given to a flag that takes none are all `usage`:
 * nothing is guessed and nothing is ignored (CLI-013).
 */
export function parseFlags(argv: readonly string[], table: FlagTable): ParsedArgs {
  const options: Record<string, { type: 'string' | 'boolean'; short?: string; multiple?: boolean }> = {};
  for (const [name, flag] of Object.entries(table)) {
    options[name] = flag.kind === 'boolean' ? { type: 'boolean' } : { type: 'string', multiple: true };
  }
  options.help.short = 'h';
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options, allowPositionals: true, strict: true });
  } catch (err) {
    throw new CliError('usage', (err as Error).message.split('\n')[0].replace(/\. To specify a positional.*$/, '.'));
  }
  const flags: ParsedArgs['flags'] = {};
  for (const [name, raw] of Object.entries(parsed.values)) {
    if (raw === undefined) continue;
    const kind = table[name].kind;
    if (kind === 'boolean') {
      flags[name] = true;
      continue;
    }
    const values = raw as string[];
    if (values.some((v) => v === '')) throw new CliError('usage', `--${name} needs a value.`);
    if (kind === 'list') {
      flags[name] = values;
    } else if (values.length > 1) {
      // a list is one value with commas, never a flag given twice (CLI-012)
      throw new CliError('usage', `--${name} is given ${values.length} times. Give it once; separate several values with commas.`);
    } else {
      flags[name] = values[0];
    }
  }
  return { positionals: parsed.positionals, flags };
}

/** A value with commas as its parts (CLI-012). */
export function commaList(flag: string, value: string): string[] {
  const parts = value.split(',').map((p) => p.trim());
  if (parts.some((p) => p === '')) throw new CliError('usage', `--${flag} has an empty value in "${value}".`);
  return parts;
}

export function wholeNumber(flag: string, value: string, min: number, max: number): number {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new CliError('usage', `--${flag} takes a whole number from ${min} to ${max}; got "${value}".`);
  }
  return Number(value);
}

export function fraction(flag: string, value: string): number {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < 0 || n > 1) {
    throw new CliError('usage', `--${flag} takes a number from 0 to 1; got "${value}".`);
  }
  return n;
}

/** One of a set of names; the message lists them, or names the command that does when they are many (RP-CLI-012). */
export function oneOf<T extends string>(what: string, value: string, known: readonly T[], listCommand?: string): T {
  if ((known as readonly string[]).includes(value)) return value as T;
  const where = known.length > 12 && listCommand ? `Run "${listCommand}" to see them.` : `Known: ${known.join(', ')}.`;
  throw new CliError('unknown_value', `Unknown ${what} "${value}". ${where}`);
}

/** The lines of a verb's help: usage, every flag, one example (CLI-014). */
export function helpText(usage: string, about: string, table: FlagTable, example: string): string {
  const rows = Object.entries(table).map(([name, flag]) => [`--${name}${flag.kind === 'boolean' ? '' : ` ${flag.value ?? '<value>'}`}`, flag.help]);
  const width = Math.max(...rows.map(([left]) => left.length));
  return [`Usage: ${usage}`, '', about, '', 'Flags:', ...rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`), '', 'Example:', `  ${example}`, ''].join('\n');
}

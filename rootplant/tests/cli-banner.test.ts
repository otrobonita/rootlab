import { describe, expect, it } from 'vitest';
import { BANNER_WIDTH, banner } from '../src/cli/banner.ts';
import { runCli } from '../src/cli/main.ts';
import type { CliIo } from '../src/cli/io.ts';

// RP-CLI-040: the banner is for a person at a terminal; a program gets the same bytes as before
const io = (color?: CliIo['color']): CliIo => ({
  version: '1.1.0',
  readFile: () => '',
  readBytes: () => new Uint8Array(),
  exists: () => false,
  listFolder: () => null,
  ...(color ? { color } : {}),
});
const ESC = '\u001b[';

describe('the banner (RP-CLI-040)', () => {
  it('stands above the top-level help in a terminal', () => {
    const plain = runCli(['--help'], io()).stdout;
    const out = runCli(['--help'], io('truecolor'));
    expect(out.exitCode).toBe(0);
    expect(out.stdout.startsWith(banner('1.1.0', 'truecolor'))).toBe(true);
    expect(out.stdout.endsWith(plain)).toBe(true);
  });

  it('has no colour code and no banner without a terminal', () => {
    const out = runCli(['--help'], io());
    expect(out.stdout).not.toContain(ESC);
    expect(out.stdout.startsWith('Usage: rootplant')).toBe(true);
  });

  it('greets a person who types the name alone, and still refuses a program', () => {
    const person = runCli([], io('256'));
    expect(person.exitCode).toBe(0);
    expect(person.stdout).toContain(`${ESC}38;5;`);
    const program = runCli([], io());
    expect(program.exitCode).toBe(2);
    expect(program.stdout).toBe('');
  });

  it('never reaches a verb or --json', () => {
    expect(runCli(['list', 'templates'], io('truecolor')).stdout).not.toContain(ESC);
    expect(runCli(['list', '--help'], io('truecolor')).stdout).not.toContain(ESC);
    expect(runCli(['--version'], io('truecolor')).stdout).toBe('1.1.0\n');
  });

  it('is a panel of lines of one width, each ending with the colours reset', () => {
    for (const style of ['ink', 'stripes'] as const) {
      const text = banner('1.1.0', 'truecolor', style);
      const lines = text.split('\n').filter((l) => l !== '');
      for (const line of lines) expect(line.endsWith('\u001b[0m')).toBe(true);
      const widths = lines.map((l) => [...l.replace(/\u001b\[[0-9;]*m/g, '')].length);
      expect(new Set(widths)).toEqual(new Set([BANNER_WIDTH]));
      expect(text).toContain('Causal traces with ground truth attached');
    }
  });
});

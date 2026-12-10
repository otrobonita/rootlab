/**
 * The banner above the top-level help in a terminal, like Rootplant's (rootplant/specs/cli-spec.md RP-CLI-040). A person sees
 * it; a program never does: it is shown only when the shell says standard output is a terminal that takes colour, so
 * `--json`, a pipe, `NO_COLOR` and every agent get the help as plain text.
 *
 * The name on Rootplant's beige panel, and below it a screen with two intervals that overlap: the picture of a tier.
 */

export type ColorDepth = 'truecolor' | '256';

// Rootplant's tokens, with the nearest of the 256 colours for terminals without true colour
const COLORS = {
  chassis: { rgb: [0xc9, 0xbb, 0xa8], ansi256: 181 },
  ink: { rgb: [0x1b, 0x1f, 0x1d], ansi256: 234 },
  inkMuted: { rgb: [0x41, 0x47, 0x44], ansi256: 238 },
  crt: { rgb: [0x12, 0x17, 0x15], ansi256: 233 },
  amber: { rgb: [0xf3, 0xb8, 0x44], ansi256: 215 },
  green: { rgb: [0x4f, 0xe0, 0x96], ansi256: 78 },
  orangeDeep: { rgb: [0xa9, 0x32, 0x0c], ansi256: 130 },
  amberDeep: { rgb: [0x8a, 0x5a, 0x00], ansi256: 94 },
  greenDeep: { rgb: [0x14, 0x6b, 0x40], ansi256: 29 },
} as const;
type Color = keyof typeof COLORS;

const code = (depth: ColorDepth, layer: 38 | 48, color: Color): string => {
  const c = COLORS[color];
  return depth === 'truecolor' ? `${layer};2;${c.rgb.join(';')}` : `${layer};5;${c.ansi256}`;
};
const run = (depth: ColorDepth, fg: Color, bg: Color, text: string): string => `\u001b[${code(depth, 38, fg)};${code(depth, 48, bg)}m${text}`;
const RESET = '\u001b[0m';

const GLYPHS: Record<string, readonly string[]> = {
  R: ['████▄', '█   █', '████▀', '█  ▀▄', '█   █'],
  O: ['▄███▄', '█   █', '█   █', '█   █', '▀███▀'],
  T: ['█████', '  █  ', '  █  ', '  █  ', '  █  '],
  P: ['████▄', '█   █', '████▀', '█    ', '█    '],
  F: ['█████', '█    ', '████ ', '█    ', '█    '],
};
const ROWS: readonly Color[] = ['orangeDeep', 'orangeDeep', 'amberDeep', 'greenDeep', 'greenDeep'];

const WORD = 'ROOTPROOF';
const WORD_WIDTH = WORD.length * 6 - 1;
/** The panel's width in columns. */
export const BANNER_WIDTH = WORD_WIDTH + 6;
const SCREEN = BANNER_WIDTH - 4;

/** The panel, followed by a blank line. Each line is BANNER_WIDTH columns and ends by resetting the colours. */
export function banner(version: string, depth: ColorDepth): string {
  const chassis = (fg: Color, text: string) => run(depth, fg, 'chassis', text);
  const screen = (fg: Color, text: string) => run(depth, fg, 'crt', text);
  const blank = chassis('ink', ' '.repeat(BANNER_WIDTH));
  const word = ROWS.map((color, row) => chassis(color, `   ${[...WORD].map((ch) => GLYPHS[ch]![row]).join(' ')}   `));
  // Two intervals that overlap: one tier, no winner
  const interval = (from: number, to: number, point: number, color: Color) =>
    screen('crt', ' '.repeat(from)) + screen(color, `├${'─'.repeat(point - from - 1)}●${'─'.repeat(to - point - 1)}┤`) + screen('crt', ' '.repeat(SCREEN - to - 1));
  const onScreen = (line: string) => chassis('ink', '  ') + line + chassis('ink', '  ');
  const label = 'Answers scored by public rules';
  const tagline = chassis('inkMuted', `   ${label}`) + chassis('orangeDeep', version.padStart(BANNER_WIDTH - 3 - label.length - 3)) + chassis('ink', '   ');
  return (
    [blank, ...word, blank, onScreen(interval(6, 38, 24, 'green')), onScreen(interval(14, 48, 30, 'amber')), blank, tagline, blank]
      .map((line) => `${line}${RESET}`)
      .join('\n') + '\n\n'
  );
}

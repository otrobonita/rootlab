/**
 * The banner above the top-level help in a terminal (specs/cli-spec.md RP-CLI-040). A person sees it; a program never does:
 * it is shown only when the shell says standard output is a terminal that takes colour (`CliIo.color`), so `--json`, a pipe,
 * `NO_COLOR` and every agent get the help as plain text, byte for byte as before.
 *
 * It is a small piece of the panel: the name in reggae stripes on a darker beige than the app's chassis, and below it the inspector's CRT screen with a timeline in
 * the inspector's colours, the root cause in red-orange, the decoys in amber and healthy traffic in CRT green.
 */

export type ColorDepth = 'truecolor' | '256';
export type BannerStyle = 'ink' | 'stripes';

// The app's tokens (src/ui/styles.css), with the nearest of the 256 colours for terminals without true colour
const COLORS = {
  // A darker beige than --rp-chassis, so the panel stands apart from a light terminal as well as a dark one
  chassis: { rgb: [0xc9, 0xbb, 0xa8], ansi256: 181 },
  ink: { rgb: [0x1b, 0x1f, 0x1d], ansi256: 234 }, // --rp-ink
  inkMuted: { rgb: [0x41, 0x47, 0x44], ansi256: 238 }, // --rp-ink-muted
  orange: { rgb: [0xc6, 0x3f, 0x13], ansi256: 166 }, // --rp-orange
  crt: { rgb: [0x12, 0x17, 0x15], ansi256: 233 }, // --rp-crt-bg
  red: { rgb: [0xff, 0x6a, 0x38], ansi256: 203 }, // --rp-orange-glow
  amber: { rgb: [0xf3, 0xb8, 0x44], ansi256: 215 }, // --rp-crt-amber
  green: { rgb: [0x4f, 0xe0, 0x96], ansi256: 78 }, // --rp-crt-green
  // Deeper shades for letters on the beige, each at least 3:1 against it, where the CRT colours are too pale to read
  orangeDeep: { rgb: [0xa9, 0x32, 0x0c], ansi256: 130 },
  amberDeep: { rgb: [0x8a, 0x5a, 0x00], ansi256: 94 },
  greenDeep: { rgb: [0x14, 0x6b, 0x40], ansi256: 29 },
} as const;
type Color = keyof typeof COLORS;

const code = (depth: ColorDepth, layer: 38 | 48, color: Color): string => {
  const c = COLORS[color];
  return depth === 'truecolor' ? `${layer};2;${c.rgb.join(';')}` : `${layer};5;${c.ansi256}`;
};
/** One run of text in a colour on a background. */
const run = (depth: ColorDepth, fg: Color, bg: Color, text: string): string =>
  `\u001b[${code(depth, 38, fg)};${code(depth, 48, bg)}m${text}`;
const RESET = '\u001b[0m';

// Five rows per letter, five columns wide
const GLYPHS: Record<string, readonly string[]> = {
  R: ['████▄', '█   █', '████▀', '█  ▀▄', '█   █'],
  O: ['▄███▄', '█   █', '█   █', '█   █', '▀███▀'],
  T: ['█████', '  █  ', '  █  ', '  █  ', '  █  '],
  P: ['████▄', '█   █', '████▀', '█    ', '█    '],
  L: ['█    ', '█    ', '█    ', '█    ', '█████'],
  A: ['▄███▄', '█   █', '█████', '█   █', '█   █'],
  N: ['█▄  █', '█▀▄ █', '█ ▀▄█', '█  ▀█', '█   █'],
};
const ROW_COLORS: Record<BannerStyle, readonly Color[]> = {
  ink: ['ink', 'ink', 'ink', 'ink', 'ink'],
  stripes: ['orangeDeep', 'orangeDeep', 'amberDeep', 'greenDeep', 'greenDeep'],
};

const WORD = 'ROOTPLANT';
const WORD_WIDTH = WORD.length * 6 - 1;
/** The panel's width in columns: the word with three columns of chassis on each side. */
export const BANNER_WIDTH = WORD_WIDTH + 6;
// The screen sits one column in from the chassis edge on each side
const SCREEN = BANNER_WIDTH - 4;
// Where the fault starts on the timeline
const FAULT = 20;

/** The panel, followed by a blank line. Each line is BANNER_WIDTH columns and ends by resetting the colours. */
export function banner(version: string, depth: ColorDepth, style: BannerStyle = 'stripes'): string {
  const chassis = (fg: Color, text: string) => run(depth, fg, 'chassis', text);
  const screen = (fg: Color, text: string) => run(depth, fg, 'crt', text);
  const blank = chassis('ink', ' '.repeat(BANNER_WIDTH));
  const word = ROW_COLORS[style].map(
    (color, row) => chassis(color, `   ${[...WORD].map((ch) => GLYPHS[ch]![row]).join(' ')}   `),
  );
  // On the screen: decoys along the top in amber with the root cause on them in red, then healthy traffic in green until the
  // fault and the harm growing in red-orange after it
  const decoys =
    screen('amber', ` ${'┄'.repeat(FAULT - 1)}`) + screen('red', '●') + screen('amber', `${'┄'.repeat(SCREEN - FAULT - 2)} `);
  const healthy = '▁▂▁▁▂▁▂▁▁▂▁▁▂▁▂▁▁▂▁▂▁';
  const harm = '▃▅▂▆▃▇▄▆▃▇▅▆▄▇▅▆▃▇▄▆▅▇▄▆▃▇▅▆▄'.repeat(2);
  const trace =
    screen('green', ` ${healthy.slice(0, FAULT - 1)}`) + screen('red', '┃') + screen('red', `${harm.slice(0, SCREEN - FAULT - 2)} `);
  const onScreen = (line: string) => chassis('ink', '  ') + line + chassis('ink', '  ');
  const label = 'Causal traces with ground truth attached';
  const tagline =
    chassis('inkMuted', `   ${label}`) +
    chassis('orangeDeep', version.padStart(BANNER_WIDTH - 3 - label.length - 3)) +
    chassis('ink', '   ');
  return (
    [blank, ...word, blank, onScreen(decoys), onScreen(trace), blank, tagline, blank].map((line) => `${line}${RESET}`).join('\n') +
    '\n\n'
  );
}

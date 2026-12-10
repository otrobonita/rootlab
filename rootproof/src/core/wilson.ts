/**
 * Shares, their 95 % Wilson intervals, and the rounding of scoring.md section 7 (spec §5 step 5).
 */

import type { Share } from './types.ts';

/** z for a two-sided 95 % interval. */
export const Z = 1.959963984540054;

/** Rounds half up to four decimals, the same on every computer. */
export function r4(x: number): number {
  return Math.round((x + Number.EPSILON) * 10000) / 10000;
}

/** The 95 % Wilson interval of k of n, each bound rounded; n must be above 0. */
export function wilson95(k: number, n: number): [number, number] {
  const p = k / n;
  const z2 = Z * Z;
  const d = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / d;
  const h = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return [Math.max(0, r4(c - h)), Math.min(1, r4(c + h))];
}

/** k of n as a share with its count and interval, or null over no bundles: a figure over nothing is empty, never 0. */
export function share(k: number, n: number): Share {
  if (n === 0) return null;
  return { count: k, total: n, share: r4(k / n), wilson_95: wilson95(k, n) };
}

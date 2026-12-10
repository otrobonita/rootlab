import { describe, expect, it } from 'vitest';
import { r4, share, wilson95, Z } from '../src/core/wilson.ts';

// scoring.md section 5 and spec §5 step 5: the figures and intervals that the golden cases and PRF-ACC-007 name.
describe('Wilson intervals', () => {
  it('uses z for 95 %', () => {
    expect(Z).toBe(1.959963984540054);
  });

  it('gives the intervals of the spec, to the fourth decimal', () => {
    expect(wilson95(8, 8)).toEqual([0.6756, 1]);
    expect(wilson95(12, 20)).toEqual([0.3866, 0.7812]);
    expect(wilson95(10, 20)).toEqual([0.2993, 0.7007]);
    expect(wilson95(0, 2)).toEqual([0, 0.6576]);
    expect(wilson95(3, 8)).toEqual([0.1368, 0.6943]);
    expect(wilson95(0, 8)).toEqual([0, 0.3244]);
  });

  it('keeps the bounds within 0 and 1', () => {
    for (let n = 1; n <= 50; n++) {
      for (let k = 0; k <= n; k++) {
        const [lo, hi] = wilson95(k, n);
        expect(lo).toBeGreaterThanOrEqual(0);
        expect(hi).toBeLessThanOrEqual(1);
        expect(lo).toBeLessThanOrEqual(r4(k / n));
        expect(hi).toBeGreaterThanOrEqual(r4(k / n));
      }
    }
  });

  it('rounds half up to four decimals', () => {
    expect(r4(1 / 3)).toBe(0.3333);
    expect(r4(2 / 3)).toBe(0.6667);
    expect(r4(0.00005)).toBe(0.0001);
    expect(r4(0.12345)).toBe(0.1235);
    expect(r4(1)).toBe(1);
  });

  it('gives no share over no bundles: empty, never 0', () => {
    expect(share(0, 0)).toBeNull();
    expect(share(3, 8)).toEqual({ count: 3, total: 8, share: 0.375, wilson_95: [0.1368, 0.6943] });
  });
});

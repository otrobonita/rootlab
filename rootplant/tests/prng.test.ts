import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/core/hash.ts';
import { splitmix64Next, Xoshiro128StarStar } from '../src/core/prng.ts';

describe('PRNG (RP-ARC-007, RP-GEN-001..003) & SHA-256', () => {
  it('produces identical deterministic sequences for the same seed', () => {
    const a = new Xoshiro128StarStar(4217);
    const b = new Xoshiro128StarStar(4217);
    const seqA = Array.from({ length: 50 }, () => a.nextUint32());
    const seqB = Array.from({ length: 50 }, () => b.nextUint32());
    expect(seqA).toEqual(seqB);

    const c = new Xoshiro128StarStar(4218);
    const seqC = Array.from({ length: 50 }, () => c.nextUint32());
    expect(seqC).not.toEqual(seqA);
  });

  it('implements splitmix64 exact reference constants', () => {
    const state = { x: 0n };
    expect(splitmix64Next(state)).toBe(0xe220a8397b1dcdafn);
    expect(splitmix64Next(state)).toBe(0x6e789e6aa1b965f4n);
  });

  it('produces unique non-zero lowercase hex IDs of length 16, 32, and 64', () => {
    const rng = new Xoshiro128StarStar(9007199254740991); // Max safe integer (RP-SCN-020)
    const used = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const spanId = rng.nextHex(16, used);
      const traceId = rng.nextHex(32, used);
      const hex64 = rng.nextHex(64, used);
      expect(spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(spanId).not.toBe('0'.repeat(16));
      expect(traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(traceId).not.toBe('0'.repeat(32));
      expect(hex64).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(used.size).toBe(600);
  });

  it('matches Node crypto SHA-256 across empty, ASCII, and multi-block UTF-8 strings', () => {
    for (const sample of ['', 'abc', 'Old Norse Bank — SEK 42,000\n'.repeat(100)]) {
      const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
      expect(sha256Hex(sample)).toBe(expected);
    }
  });
});

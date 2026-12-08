/**
 * Deterministic PRNG: xoshiro128** seeded via splitmix64 from `seed` (RP-ARC-007, RP-GEN-001..003).
 *
 * Reference algorithms by Sebastiano Vigna and David Blackman (public domain).
 * No platform randomness (`Math.random`, `crypto.getRandomValues`) or wall-clock time is ever used here.
 */

const MASK64 = 0xffffffffffffffffn;

export function splitmix64Next(state: { x: bigint }): bigint {
  state.x = (state.x + 0x9e3779b97f4a7c15n) & MASK64;
  let z = state.x;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

export function fnv1a64(label: string): bigint {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < label.length; i++) {
    hash ^= BigInt(label.charCodeAt(i));
    hash = (hash * 0x100000001b3n) & MASK64;
  }
  return hash;
}

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export class Xoshiro128StarStar {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: number | bigint) {
    const smState = { x: BigInt(seed) & MASK64 };
    const a = splitmix64Next(smState);
    const b = splitmix64Next(smState);

    this.s0 = Number(a & 0xffffffffn) >>> 0;
    this.s1 = Number((a >> 32n) & 0xffffffffn) >>> 0;
    this.s2 = Number(b & 0xffffffffn) >>> 0;
    this.s3 = Number((b >> 32n) & 0xffffffffn) >>> 0;

    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) {
      this.s0 = 0x9e3779b9;
    }
  }

  /**
   * Derives an independent deterministic sub-stream from this PRNG's base seed and a stream key.
   * Ensures blind/annotated and counterfactual twin streams stay completely synchronized (RP-GEN-042, RP-GEN-050).
   */
  static fromSeedAndLabel(seed: number, label: string): Xoshiro128StarStar {
    const mixed = (BigInt(seed) ^ fnv1a64(label)) & MASK64;
    return new Xoshiro128StarStar(mixed);
  }

  nextUint32(): number {
    const result = Math.imul(rotl32(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;

    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;

    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl32(this.s3, 11);

    return result;
  }

  /** Uniform double in [0, 1) with 53-bit precision. */
  nextFloat(): number {
    const hi = this.nextUint32() >>> 5; // 27 bits
    const lo = this.nextUint32() >>> 6; // 26 bits
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  /** Uniform integer in [min, maxInclusive]. */
  nextInt(min: number, maxInclusive: number): number {
    if (maxInclusive <= min) return min;
    const span = maxInclusive - min + 1;
    return min + Math.floor(this.nextFloat() * span);
  }

  /** Uniform number in [min, max). */
  nextRange(min: number, max: number): number {
    if (max <= min) return min;
    return min + this.nextFloat() * (max - min);
  }

  /** Generates a non-zero lowercase hex string of `hexChars` length (must be multiple of 8). */
  nextHex(hexChars: number, usedSet?: Set<string>): string {
    if (hexChars <= 0 || hexChars % 8 !== 0) {
      throw new Error(`hexChars must be a positive multiple of 8; got ${hexChars}`);
    }
    const words = hexChars / 8;
    const allZero = '0'.repeat(hexChars);
    for (let attempt = 0; attempt < 1000; attempt++) {
      let out = '';
      for (let i = 0; i < words; i++) {
        out += this.nextUint32().toString(16).padStart(8, '0');
      }
      if (out !== allZero && (!usedSet || !usedSet.has(out))) {
        usedSet?.add(out);
        return out;
      }
    }
    throw new Error('Failed to draw unique non-zero hex identifier');
  }

  pickWeighted<T>(items: ReadonlyArray<{ item: T; weight: number }>): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from empty weighted list');
    }
    const total = items.reduce((acc, x) => acc + x.weight, 0);
    const r = this.nextFloat() * total;
    let acc = 0;
    for (const entry of items) {
      acc += entry.weight;
      if (r < acc) return entry.item;
    }
    return items[items.length - 1].item;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }
}

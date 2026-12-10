import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/core/canonical-json.ts';

// RFC 8785 (JSON Canonicalization Scheme), the form of scorecard.json (scoring.md section 7).
const BACKSLASH = String.fromCharCode(92);
const QUOTE = String.fromCharCode(34);

describe('canonical JSON', () => {
  it('sorts keys by UTF-16 code units and writes no white space', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], A: { z: 0, y: -0 } })).toBe('{"A":{"y":0,"z":0},"a":[true,null,"x"],"b":1}');
    // "é" (U+00E9) sorts after "z", "€" (U+20AC) after it, and a surrogate pair (U+D83D ...) after both
    expect(canonicalJson({ 'é': 1, z: 2, '😀': 3, '€': 4 })).toBe('{"z":2,"é":1,"€":4,"😀":3}');
  });

  it('writes numbers as ECMAScript does', () => {
    expect(canonicalJson([0.375, 1, 0.6756, 1e21, 1e-7, 333333333.3333333])).toBe('[0.375,1,0.6756,1e+21,1e-7,333333333.3333333]');
  });

  it('escapes a quote, a backslash and control characters, and nothing else', () => {
    const value = `a${QUOTE}b${BACKSLASH}c\n${String.fromCharCode(1)} é`;
    const expected = `${QUOTE}a${BACKSLASH}${QUOTE}b${BACKSLASH}${BACKSLASH}c${BACKSLASH}n${BACKSLASH}u0001 é${QUOTE}`;
    expect(canonicalJson(value)).toBe(expected);
  });

  it('leaves out keys whose value is undefined, and refuses what JSON cannot hold', () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(() => canonicalJson(Number.NaN)).toThrow();
    expect(() => canonicalJson(() => 1)).toThrow();
  });

  it('gives the numbers of the example of RFC 8785, section 3.2.2', () => {
    const input = JSON.parse('{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],"literals":[null,true,false]}');
    expect(canonicalJson(input)).toBe('{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27]}');
  });
});

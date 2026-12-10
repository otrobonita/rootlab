/**
 * JSON in the canonical form of RFC 8785 (JSON Canonicalization Scheme): object keys sorted by their UTF-16 code units, no
 * white space, numbers as ECMAScript writes them, strings escaped as JSON.stringify escapes them. The same value gives the
 * same bytes on every computer (SC-004).
 */

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('RFC 8785 has no form for a number that is not finite');
    // ECMAScript's own form of a number, which RFC 8785 adopts; -0 is written 0
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // Array.prototype.sort compares strings by UTF-16 code units, which is the order RFC 8785 asks for
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  throw new Error(`RFC 8785 has no form for a value of type ${typeof value}`);
}

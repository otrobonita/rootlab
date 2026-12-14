import { describe, expect, it } from 'vitest';
import { BROWSER_LIMITS, CheckError, checkBundle, readArchive, type ArchiveLimits } from '../src/core/archive.ts';
import { buildFileOverview } from '../src/core/overview.ts';
import { sha256Hex } from '../src/core/sha256.ts';
import { lieAboutSize, makeSampleBundle, makeZip, textBytes } from './fixtures.ts';

const SMALL_LIMITS: ArchiveLimits = {
  maxArchiveBytes: 2_000_000,
  maxEntries: 2000,
  maxInflatedBytes: 1_000_000,
};

function expectRefused(fn: () => unknown, code: 'invalid_archive' | 'invalid_bundle'): CheckError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(CheckError);
    expect((err as CheckError).code).toBe(code);
    return err as CheckError;
  }
  throw new Error('expected archive or bundle check to fail');
}

describe('SHA-256 (FIPS 180-4)', () => {
  it('computes known NIST digests across block boundaries', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });
});

describe('Archive reader safety (RG-001, RG-ACC-003)', () => {
  it('enforces the RG-001 browser limits constants', () => {
    expect(BROWSER_LIMITS.maxArchiveBytes).toBe(50_000_000);
    expect(BROWSER_LIMITS.maxEntries).toBe(2000);
    expect(BROWSER_LIMITS.maxInflatedBytes).toBe(256 * 1024 * 1024);
  });

  it('refuses paths with .., leading /, drive letters and links', () => {
    expect(expectRefused(() => readArchive(makeZip({ '../evil.json': textBytes('{}') }), SMALL_LIMITS), 'invalid_archive').message).toContain('..');
    expectRefused(() => readArchive(makeZip({ '/etc/passwd': textBytes('x') }), SMALL_LIMITS), 'invalid_archive');
    expectRefused(() => readArchive(makeZip({ 'C:/evil': textBytes('x') }), SMALL_LIMITS), 'invalid_archive');
    const link = makeZip({ 'traces.otlp.json': textBytes('target') }, { os: 3, attrs: 0o120777 << 16 });
    expect(expectRefused(() => readArchive(link, SMALL_LIMITS), 'invalid_archive').message).toContain('link');
  });

  it('refuses archives exceeding maxArchiveBytes or maxEntries', () => {
    expectRefused(() => readArchive(new Uint8Array(SMALL_LIMITS.maxArchiveBytes + 1), SMALL_LIMITS), 'invalid_archive');

    const tooMany: Record<string, Uint8Array> = {};
    for (let i = 0; i < 2001; i++) tooMany[`f${i}`] = new Uint8Array(0);
    expect(expectRefused(() => readArchive(makeZip(tooMany, { level: 0 }), SMALL_LIMITS), 'invalid_archive').message).toContain('2001 entries');
  });

  it('RG-ACC-003: stops a zip bomb while inflating even when headers lie about uncompressed size', () => {
    const bomb = makeZip({ 'traces.otlp.json': new Uint8Array(3_000_000) });
    expect(bomb.length).toBeLessThan(20_000);
    expect(expectRefused(() => readArchive(bomb, SMALL_LIMITS), 'invalid_archive').message).toContain(
      'inflates to more than',
    );
    expect(expectRefused(() => readArchive(lieAboutSize(bomb, 12), SMALL_LIMITS), 'invalid_archive').message).toContain(
      'inflates to more than',
    );
  });
});

describe('Bundle manifest verification & overview (RG-001, RG-005)', () => {
  it('verifies a valid bundle and produces the RG-005 file overview', () => {
    const sample = makeSampleBundle();
    const checked = checkBundle('sample.zip', sample.bytes);
    expect(checked.bundleId).toBe(sample.bundleId);

    const overview = buildFileOverview(checked);
    expect(overview.map((r) => r.name)).toEqual([
      'manifest.json',
      'traces.otlp.json',
      'ground-truth.json',
      'scenario.yaml',
      'edge.yaml',
    ]);
    const gtRow = overview.find((r) => r.name === 'ground-truth.json')!;
    expect(gtRow.required).toBe(true);
    expect(gtRow.purpose).toBe('The answer key');
    expect(gtRow.schema).toBe('ground-truth.schema.json');
    expect(gtRow.check).toBe('verified');

    const edgeRow = overview.find((r) => r.name === 'edge.yaml')!;
    expect(edgeRow.required).toBe(false);
    expect(edgeRow.check).toBe('verified');
  });

  it('refuses a bundle when a single byte in traces.otlp.json changes', () => {
    const sample = makeSampleBundle();
    const tampered = sample.files['traces.otlp.json']!.slice();
    tampered[10]! ^= 0xff;
    const brokenZip = makeZip({ ...sample.files, 'traces.otlp.json': tampered });
    const err = expectRefused(() => checkBundle('tampered.zip', brokenZip), 'invalid_bundle');
    expect(err.message).toContain('traces.otlp.json SHA-256 check failed');
  });

  it('refuses an archive with an unmanifested file or a folder', () => {
    const withExtra = makeSampleBundle({ unlistedFiles: { 'secret.txt': textBytes('extra') } });
    expect(expectRefused(() => checkBundle('extra.zip', withExtra.bytes), 'invalid_bundle').message).toContain(
      'secret.txt is in the archive but not listed in manifest.json',
    );

    const sample = makeSampleBundle();
    const withFolder = makeZip({ ...sample.files, 'nested/file.json': textBytes('{}') });
    expect(expectRefused(() => checkBundle('folder.zip', withFolder), 'invalid_bundle').message).toContain(
      'no folders',
    );
  });
});

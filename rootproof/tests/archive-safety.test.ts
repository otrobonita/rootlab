import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CheckError, CLI_LIMITS, checkBundle, checkIndex, readArchive, type ArchiveLimits } from '../src/core/archive.ts';
import { sha256Hex } from '../src/core/sha256.ts';
import { FIXTURE_ARGS, freshDir, makeBundle, makeIndex, microFixture, validators, zip } from './fixtures.ts';

// PRF-SEC-004, PRF-ACC-003, PRF-ACC-008, SC-003: archives nobody vouches for, and bundles that changed after they were made.
const SMALL: ArchiveLimits = { maxArchiveBytes: 10_000_000, maxEntries: 2000, maxInflatedBytes: 1_000_000 };
const text = (value: string) => new TextEncoder().encode(value);

function refused(run: () => unknown, code: 'invalid_archive' | 'invalid_bundle'): CheckError {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(CheckError);
    expect((err as CheckError).code).toBe(code);
    return err as CheckError;
  }
  throw new Error('it was not refused');
}

/** Sets the size an entry's headers claim once inflated, in the central directory and in the local header. */
function lieAboutSize(archive: Uint8Array, claimed: number): Uint8Array {
  const copy = archive.slice();
  const view = new DataView(copy.buffer);
  for (let at = 0; at + 4 <= copy.length; at++) {
    const sig = view.getUint32(at, true);
    if (sig === 0x02014b50) view.setUint32(at + 24, claimed, true);
    if (sig === 0x04034b50) view.setUint32(at + 22, claimed, true);
  }
  return copy;
}

describe('SHA-256', () => {
  it('gives the digests of FIPS 180-4', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    // every length around a block's edge
    for (const n of [55, 56, 63, 64, 65, 119, 120, 1000]) {
      const data = new Uint8Array(n).map((_, i) => i * 7);
      expect(sha256Hex(data)).toBe(execFileSync(process.execPath, ['-e', `process.stdout.write(require('crypto').createHash('sha256').update(Buffer.from(${JSON.stringify([...data])})).digest('hex'))`], { encoding: 'utf8' }));
    }
  });
});

describe('reading an archive', () => {
  it('refuses a path with ..', () => {
    const err = refused(() => readArchive(zip({ '../evil': text('x') }), SMALL), 'invalid_archive');
    expect(err.message).toContain('..');
    refused(() => readArchive(zip({ 'a/../../evil.txt': text('x') }), SMALL), 'invalid_archive');
  });

  it('refuses a leading / and a drive letter', () => {
    refused(() => readArchive(zip({ '/etc/evil': text('x') }), SMALL), 'invalid_archive');
    refused(() => readArchive(zip({ 'C:/evil': text('x') }), SMALL), 'invalid_archive');
    refused(() => readArchive(zip({ '..\\evil': text('x') }), SMALL), 'invalid_archive');
  });

  it('refuses a link', () => {
    const link = zip({ 'traces.otlp.json': text('/etc/passwd') }, { os: 3, attrs: 0o120777 << 16 });
    expect(refused(() => readArchive(link, SMALL), 'invalid_archive').message).toContain('link');
  });

  it('refuses more than 2,000 entries', () => {
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 2001; i++) many[`f${i}`] = new Uint8Array(0);
    expect(refused(() => readArchive(zip(many, { level: 0 }), CLI_LIMITS), 'invalid_archive').message).toContain('2001 entries');
    delete many.f2000;
    expect(readArchive(zip(many, { level: 0 }), CLI_LIMITS)).toHaveLength(2000);
  });

  it('refuses an archive larger than the limit', () => {
    refused(() => readArchive(new Uint8Array(SMALL.maxArchiveBytes + 1), SMALL), 'invalid_archive');
  });

  it('counts inflated bytes while inflating, whatever the headers say', () => {
    const bomb = zip({ 'traces.otlp.json': new Uint8Array(5_000_000) });
    expect(bomb.length).toBeLessThan(20_000);
    expect(refused(() => readArchive(bomb, SMALL), 'invalid_archive').message).toContain('inflates to more than');
    // headers that claim ten bytes change nothing
    expect(refused(() => readArchive(lieAboutSize(bomb, 10), SMALL), 'invalid_archive').message).toContain('inflates to more than');
    // and the count covers all entries together, stored ones too
    const stored = zip({ a: new Uint8Array(600_000), b: new Uint8Array(600_000) }, { level: 0 });
    refused(() => readArchive(stored, SMALL), 'invalid_archive');
  });

  it('refuses an entry whose size differs from its header', () => {
    const archive = zip({ 'a.json': text('{"a":1}') });
    refused(() => readArchive(lieAboutSize(archive, 3), SMALL), 'invalid_archive');
  });

  it('refuses what is not a ZIP archive', () => {
    refused(() => readArchive(text('not a zip at all, but long enough to look for a directory in it'), SMALL), 'invalid_archive');
  });

  it('reads a good archive', () => {
    const entries = readArchive(zip({ 'a.json': text('{"a":1}'), 'b.txt': text('b') }), SMALL);
    expect(entries.map((e) => e.name)).toEqual(['a.json', 'b.txt']);
    expect(new TextDecoder().decode(entries[0]!.bytes)).toBe('{"a":1}');
  });
});

describe('checking a bundle against its manifest', () => {
  it('passes a bundle as it was made', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const checked = checkBundle(b.file, b.bytes, CLI_LIMITS);
    expect(checked.bundleId).toBe(b.bundleId);
    expect(checked.manifestSha256).toBe(b.manifestSha256);
  });

  it('refuses one byte changed in traces.otlp.json', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const changed = b.files['traces.otlp.json']!.slice();
    changed[5] ^= 1;
    const files = { ...b.files, 'traces.otlp.json': changed };
    const err = refused(() => checkBundle(b.file, zip(files), CLI_LIMITS), 'invalid_bundle');
    expect(err.message).toContain('traces.otlp.json does not match');
    expect(err.subject).toBe(b.file);
  });

  it('refuses a file listed in the manifest that is missing', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const { 'scenario.yaml': _gone, ...files } = b.files;
    expect(refused(() => checkBundle(b.file, zip(files), CLI_LIMITS), 'invalid_bundle').message).toContain('not in the archive');
  });

  it('refuses an entry the manifest does not list', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const files = { ...b.files, 'notes.txt': text('a note') };
    expect(refused(() => checkBundle(b.file, zip(files), CLI_LIMITS), 'invalid_bundle').message).toContain('not in manifest.json');
  });

  it('takes the twin and the exports by their names, checked like any file, and no other file in a folder', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const manifest = JSON.parse(new TextDecoder().decode(b.files['manifest.json']!)) as { files: Record<string, unknown> };
    const withFile = (name: string, listed = true) => {
      const data = text('{}\n');
      const files = { ...manifest.files, ...(listed ? { [name]: { sha256: sha256Hex(data), bytes: data.length } } : {}) };
      return zip({ ...b.files, 'manifest.json': text(JSON.stringify({ ...manifest, files })), [name]: data });
    };
    for (const name of ['twin/traces.otlp.json', 'twin/logs.otlp.json', 'twin/metrics.otlp.json', 'exports/traces.zipkin.json', 'exports/traces.jaeger.json', 'exports/traces.chrome.json', 'exports/twin/traces.jaeger.json']) {
      expect([...checkBundle(b.file, withFile(name), CLI_LIMITS).files.keys()], name).toContain(name);
      expect(refused(() => checkBundle(b.file, withFile(name, false), CLI_LIMITS), 'invalid_bundle').message, name).toContain('not in manifest.json');
    }
    for (const name of ['twin/ground-truth.json', 'twin/traces.jaeger.json', 'twin/deeper/traces.otlp.json', 'exports/traces.other.json', 'exports/notes.txt', 'other/traces.otlp.json', 'Twin/traces.otlp.json', 'xtwin/traces.otlp.json']) {
      expect(refused(() => checkBundle(b.file, withFile(name), CLI_LIMITS), 'invalid_bundle').message, name).toContain('no folders but twin/ and exports/');
    }
  });

  it('refuses a bundle without a manifest', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const { 'manifest.json': _gone, ...files } = b.files;
    refused(() => checkBundle(b.file, zip(files), CLI_LIMITS), 'invalid_bundle');
  });
});

describe('checking a folder against index.json', () => {
  const bundles = microFixture();
  const archives = () => new Map(bundles.map((b) => [b.file, b.bytes]));

  it('passes a folder as it was made', () => {
    const { entries } = checkIndex(makeIndex(bundles, FIXTURE_ARGS), archives(), validators.bundleIndex);
    expect(entries.size).toBe(10);
  });

  it('refuses a changed digest of a bundle', () => {
    const index = JSON.parse(makeIndex(bundles, FIXTURE_ARGS));
    index.bundles[0].sha256 = '0'.repeat(64);
    refused(() => checkIndex(JSON.stringify(index), archives(), validators.bundleIndex), 'invalid_bundle');
  });

  it('refuses an extra archive beside index.json', () => {
    const extra = archives();
    extra.set('rootplant-extra.zip', zip({ 'a.txt': text('a') }));
    expect(refused(() => checkIndex(makeIndex(bundles, FIXTURE_ARGS), extra, validators.bundleIndex), 'invalid_bundle').message).toContain(
      'not listed',
    );
  });

  it('refuses a missing bundle and an index_version it does not know', () => {
    const fewer = archives();
    fewer.delete(bundles[0]!.file);
    refused(() => checkIndex(makeIndex(bundles, FIXTURE_ARGS), fewer, validators.bundleIndex), 'invalid_bundle');
    const index = JSON.parse(makeIndex(bundles, FIXTURE_ARGS));
    index.index_version = '2.0';
    expect(refused(() => checkIndex(JSON.stringify(index), archives(), validators.bundleIndex), 'invalid_bundle').message).toContain(
      'first number',
    );
  });
});

describe('a large Rootplant bundle', () => {
  it('reads without hitting a limit (800 flows, noisy, with logs and metrics)', () => {
    const rootplant = resolve(__dirname, '../../rootplant');
    const out = freshDir('large');
    execFileSync(
      process.execPath,
      [
        join(rootplant, 'bin/rootplant.mjs'),
        'generate',
        '--template',
        'credit',
        '--traces',
        '800',
        '--signals',
        'traces,logs,metrics',
        '--realism',
        'error_propagation=0.5,dropped_links=0.2,dropped_attributes=0.2,retries=0.3,slow_first_token=0.3,truncated_output=0.2',
        '--benign-errors',
        '0.1',
        '--out',
        out,
        '--quiet',
      ],
      { cwd: rootplant, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const file = readdirSync(out).find((f) => f.endsWith('.zip'))!;
    expect(existsSync(join(out, file))).toBe(true);
    const checked = checkBundle(file, new Uint8Array(readFileSync(join(out, file))), CLI_LIMITS);
    expect(checked.files.has('metrics.otlp.json')).toBe(true);
    expect(checked.manifest.counts?.flow_traces).toBe(800);
  });
});

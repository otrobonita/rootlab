/**
 * Reads ZIP archives that nobody vouches for, and checks bundles against their manifests and a folder against its
 * `index.json` (SC-003, PRF-SEC-004, spec §2 and §5 step 1).
 *
 * The central directory is read here, by hand, because it is the only place that says whether an entry is a link; the
 * data is inflated by fflate in small pieces, and the bytes that come out are counted as they come, so a zip bomb is
 * stopped near the limit whatever its headers claim.
 */

import { Inflate } from 'fflate';
import { sha256Hex } from './sha256.ts';
import type { BundleIndex, IndexEntry, Manifest, Validator } from './types.ts';

export interface ArchiveLimits {
  /** The size of the archive itself. */
  maxArchiveBytes: number;
  /** Entries in the central directory, folders included. */
  maxEntries: number;
  /** The bytes of all entries together once inflated, counted while inflating. */
  maxInflatedBytes: number;
}

const MB = 1000 * 1000;
const MiB = 1024 * 1024;

/** The limits of the command line (spec §2). */
export const CLI_LIMITS: ArchiveLimits = { maxArchiveBytes: 100 * MB, maxEntries: 2000, maxInflatedBytes: 1024 * MiB };

/** The limits of a browser (spec §2), for the app of phase C and Rootgarden. */
export const BROWSER_LIMITS: ArchiveLimits = { maxArchiveBytes: 50 * MB, maxEntries: 2000, maxInflatedBytes: 256 * MiB };

export type CheckCode = 'invalid_archive' | 'invalid_bundle';

/**
 * A check that failed. `subject` is the file it concerns, kept apart from the message, so that a run on a held-out set
 * can report the failure without naming a bundle (SC-006).
 */
export class CheckError extends Error {
  readonly code: CheckCode;
  readonly subject: string | null;

  constructor(code: CheckCode, message: string, subject: string | null = null) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}

/** One entry of an archive, by its name inside the archive, in the order of the central directory. */
export interface ArchiveEntry {
  name: string;
  bytes: Uint8Array;
}

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
// The most compressed bytes handed to the inflater at once. Deflate expands at most about 1,032 times, so one piece
// gives at most some 17 MB before the count is checked again.
const PIECE = 16 * 1024;
const decoder = new TextDecoder('utf-8');

/** Why a name may not be written anywhere, or null when it may. Folders end in `/` and are allowed here. */
export function unsafeName(name: string): string | null {
  const path = name.replace(/\\/g, '/');
  if (path === '' || path.includes('\0')) return 'an empty name or a NUL character';
  if (path.startsWith('/')) return 'a path that starts with /';
  if (/^[A-Za-z]:/.test(path)) return 'a path with a drive letter';
  if (path.split('/').some((part) => part === '..')) return 'a path with ..';
  return null;
}

/**
 * Every file of a ZIP archive, folders left out. Refuses (`invalid_archive`) an archive over the limits, a path with `..`,
 * a leading `/` or a drive letter, a link, an encrypted entry, a ZIP64 archive, two entries of one name, and any entry
 * that cannot be read.
 */
export function readArchive(bytes: Uint8Array, limits: ArchiveLimits, subject: string | null = null): ArchiveEntry[] {
  const fail = (why: string): never => {
    throw new CheckError('invalid_archive', why, subject);
  };
  if (bytes.length > limits.maxArchiveBytes) fail(`the archive is ${bytes.length} bytes, more than ${limits.maxArchiveBytes}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : fail('the archive ends too early'));
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : fail('the archive ends too early'));

  // the end of central directory record: the last one, within the last 64 KiB and 22 bytes
  let eocd = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === SIG_EOCD) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) fail('it is not a ZIP archive');
  const count = u16(eocd + 10);
  const centralSize = u32(eocd + 12);
  const centralOffset = u32(eocd + 16);
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) fail('ZIP64 archives are not read');
  if (u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0 || u16(eocd + 8) !== count) fail('an archive split over disks is not read');
  if (count > limits.maxEntries) fail(`the archive has ${count} entries, more than ${limits.maxEntries}`);

  const entries: ArchiveEntry[] = [];
  const names = new Set<string>();
  let inflated = 0;
  let at = centralOffset;
  for (let i = 0; i < count; i++) {
    if (u32(at) !== SIG_CENTRAL) fail('the central directory is broken');
    const madeBy = u16(at + 4);
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const compressedSize = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    const external = u32(at + 38);
    const local = u32(at + 42);
    if (at + 46 + nameLength > bytes.length) fail('the central directory is broken');
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    const unsafe = unsafeName(name);
    if (unsafe) fail(`an entry has ${unsafe}`);
    // a link: Unix file type 0o120000 in the high bits of the external attributes, when made on Unix
    const unixMode = external >>> 16;
    if (madeBy >> 8 === 3 && (unixMode & 0o170000) === 0o120000) fail('an entry is a link');
    if (flags & 0x1) fail('an entry is encrypted');
    if (names.has(name)) fail('two entries have the same name');
    names.add(name);
    if (name.endsWith('/')) continue;

    if (u32(local) !== SIG_LOCAL) fail('a local header is broken');
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const end = start + compressedSize;
    if (end > bytes.length) fail('an entry runs past the end of the archive');
    const data = bytes.subarray(start, end);

    let out: Uint8Array;
    if (method === 0) {
      inflated += data.length;
      if (inflated > limits.maxInflatedBytes) fail(`the archive inflates to more than ${limits.maxInflatedBytes} bytes`);
      out = data.slice();
    } else if (method === 8) {
      const pieces: Uint8Array[] = [];
      let length = 0;
      const inflater = new Inflate((chunk) => {
        inflated += chunk.length;
        length += chunk.length;
        if (inflated > limits.maxInflatedBytes) fail(`the archive inflates to more than ${limits.maxInflatedBytes} bytes`);
        pieces.push(chunk);
      });
      try {
        for (let p = 0; p < data.length || p === 0; p += PIECE) {
          inflater.push(data.subarray(p, p + PIECE), p + PIECE >= data.length);
        }
      } catch (err) {
        if (err instanceof CheckError) throw err;
        fail('an entry cannot be inflated');
      }
      out = new Uint8Array(length);
      let offset = 0;
      for (const piece of pieces) {
        out.set(piece, offset);
        offset += piece.length;
      }
    } else {
      out = fail(`an entry is stored with method ${method}, which is not read`);
    }
    if (out.length !== size) fail('an entry inflates to another size than its header says');
    entries.push({ name, bytes: out });
  }
  return entries;
}

/** A bundle whose every file matches its manifest. */
export interface CheckedBundle {
  /** The archive's file name in its folder. */
  file: string;
  bundleId: string;
  manifest: Manifest;
  /** The SHA-256 of `manifest.json` as it is in the archive: part of the hash of the set (scoring.md section 7). */
  manifestSha256: string;
  /** Every file of the bundle by name, `manifest.json` included. */
  files: Map<string, Uint8Array>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The only names with a folder that a bundle may hold (bundle-format.md section 1): the telemetry of the twin, the same test
 * case without the fault, and copies of the traces in other formats. Each is in the manifest and checked like any other.
 */
const IN_A_FOLDER = /^(?:twin\/(?:traces|logs|metrics)\.otlp\.json|exports\/(?:twin\/)?traces\.(?:zipkin|jaeger|chrome)\.json)$/;

/**
 * Reads one bundle archive and checks it against its manifest (bundle-format.md section 1): every entry but the manifest
 * is listed in `manifest.files`, and every listed file is there with its `bytes` and `sha256`. The answer key is not read
 * here; it is read only after every bundle of a set has passed.
 */
export function checkBundle(file: string, bytes: Uint8Array, limits: ArchiveLimits): CheckedBundle {
  const entries = readArchive(bytes, limits, file);
  const fail = (why: string): never => {
    throw new CheckError('invalid_bundle', why, file);
  };
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (/[\\/]/.test(entry.name) && !IN_A_FOLDER.test(entry.name)) fail('a bundle has no folders but twin/ and exports/, and this one has another file in a folder');
    files.set(entry.name, entry.bytes);
  }
  const manifestBytes = files.get('manifest.json') ?? fail('it has no manifest.json');
  let manifest: unknown;
  try {
    manifest = JSON.parse(decoder.decode(manifestBytes));
  } catch {
    fail('manifest.json is not JSON');
  }
  if (!isRecord(manifest) || !isRecord(manifest.files)) fail('manifest.json has no files');
  const m = manifest as unknown as Manifest;
  if (typeof m.bundle_id !== 'string' || !/^[0-9a-f]{12}$/.test(m.bundle_id)) fail('manifest.json has no bundle_id of 12 hexadecimal digits');
  for (const name of files.keys()) {
    if (name !== 'manifest.json' && !Object.hasOwn(m.files, name)) fail(`${name} is in the archive but not in manifest.json`);
  }
  for (const [name, listed] of Object.entries(m.files)) {
    const data = files.get(name) ?? fail(`${name} is in manifest.json but not in the archive`);
    if (!isRecord(listed) || listed.bytes !== data.length || listed.sha256 !== sha256Hex(data)) {
      fail(`${name} does not match manifest.json`);
    }
  }
  return { file, bundleId: m.bundle_id, manifest: m, manifestSha256: sha256Hex(manifestBytes), files };
}

/**
 * Checks the archives of a folder against its `index.json` (spec §5 step 1, CLI-053): the index is valid against its
 * schema with an `index_version` of 1.x, every bundle it lists is there with its `bytes` and `sha256`, and no other
 * archive is in the folder. Gives the entry of each archive by file name.
 */
export function checkIndex(
  indexText: string,
  archives: ReadonlyMap<string, Uint8Array>,
  validate: Validator,
): { index: BundleIndex; entries: Map<string, IndexEntry> } {
  const fail = (why: string, subject: string | null = 'index.json'): never => {
    throw new CheckError('invalid_bundle', why, subject);
  };
  let index: unknown;
  try {
    index = JSON.parse(indexText);
  } catch {
    fail('index.json is not JSON');
  }
  if (isRecord(index) && typeof index.index_version === 'string' && !/^1\./.test(index.index_version)) {
    fail(`index.json has index_version ${index.index_version}, whose first number is not known`);
  }
  if (!validate(index)) {
    const first = validate.errors?.[0];
    fail(`index.json is not valid${first ? ` at ${first.instancePath || '/'}: ${first.message ?? first.keyword}` : ''}`);
  }
  const valid = index as BundleIndex;
  const entries = new Map<string, IndexEntry>();
  for (const entry of valid.bundles) {
    if (entries.has(entry.file)) fail('index.json lists one file twice');
    const data = archives.get(entry.file) ?? fail('a bundle listed in index.json is not in the folder', entry.file);
    if (data.length !== entry.bytes || sha256Hex(data) !== entry.sha256) fail('a bundle does not match index.json', entry.file);
    entries.set(entry.file, entry);
  }
  for (const file of archives.keys()) {
    if (!entries.has(file)) fail('an archive in the folder is not listed in index.json', file);
  }
  return { index: valid, entries };
}

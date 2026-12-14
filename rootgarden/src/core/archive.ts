/**
 * Local browser archive reader for Rootgarden v0.1 (RG-001, RG-ACC-003, bundle-format.md §1 and §3).
 *
 * Reads the ZIP central directory directly to detect unsafe paths and links, and inflates entries in 16 KiB pieces while
 * counting every inflated byte as it emerges so zip bombs stop near the limit regardless of header claims.
 */

import { Inflate } from 'fflate';
import validateGroundTruth from '../generated/ground-truth-schema.validate.js';
import { sha256Hex } from './sha256.ts';
import type { GroundTruth, Manifest } from './types.ts';

export interface ArchiveLimits {
  maxArchiveBytes: number;
  maxEntries: number;
  maxInflatedBytes: number;
}

const MB = 1000 * 1000;
const MiB = 1024 * 1024;

/** Browser limits required by RG-001. */
export const BROWSER_LIMITS: ArchiveLimits = {
  maxArchiveBytes: 50 * MB,
  maxEntries: 2000,
  maxInflatedBytes: 256 * MiB,
};

export type CheckCode = 'invalid_archive' | 'invalid_bundle' | 'invalid_answer';

export class CheckError extends Error {
  readonly code: CheckCode;
  readonly subject: string | null;

  constructor(code: CheckCode, message: string, subject: string | null = null) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}

export interface ArchiveEntry {
  name: string;
  bytes: Uint8Array;
}

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const PIECE = 16 * 1024;
const nameDecoder = new TextDecoder('utf-8');
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

const REQUIRED_BUNDLE_FILES = ['manifest.json', 'traces.otlp.json', 'ground-truth.json', 'scenario.yaml'] as const;

export function unsafeName(name: string): string | null {
  const path = name.replace(/\\/g, '/');
  if (path === '' || path.includes('\0')) return 'an empty name or a NUL character';
  if (path.startsWith('/')) return 'a path that starts with /';
  if (/^[A-Za-z]:/.test(path)) return 'a path with a drive letter';
  if (path.split('/').some((part) => part === '..')) return 'a path with ..';
  return null;
}

export function decodeUtf8NoBom(bytes: Uint8Array, label: string, code: CheckCode = 'invalid_bundle'): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new CheckError(code, `${label} starts with a UTF-8 byte order mark`);
  }
  try {
    return strictDecoder.decode(bytes);
  } catch {
    throw new CheckError(code, `${label} is not valid UTF-8`);
  }
}

export function readArchive(
  bytes: Uint8Array,
  limits: ArchiveLimits = BROWSER_LIMITS,
  subject: string | null = null,
): ArchiveEntry[] {
  const fail = (why: string): never => {
    throw new CheckError('invalid_archive', why, subject);
  };
  if (bytes.length > limits.maxArchiveBytes) {
    fail(`the archive is ${bytes.length} bytes, more than the ${limits.maxArchiveBytes}-byte browser limit`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : fail('the archive ends too early'));
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : fail('the archive ends too early'));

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
    const name = nameDecoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    const unsafe = unsafeName(name);
    if (unsafe) fail(`an entry has ${unsafe}`);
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
      if (inflated > limits.maxInflatedBytes) {
        fail(`the archive inflates to more than ${limits.maxInflatedBytes} bytes`);
      }
      out = data.slice();
    } else if (method === 8) {
      const pieces: Uint8Array[] = [];
      let length = 0;
      const inflater = new Inflate((chunk) => {
        inflated += chunk.length;
        length += chunk.length;
        if (inflated > limits.maxInflatedBytes) {
          fail(`the archive inflates to more than ${limits.maxInflatedBytes} bytes`);
        }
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

export interface CheckedBundle {
  file: string;
  archiveBytes: number;
  bundleId: string;
  manifest: Manifest;
  manifestSha256: string;
  groundTruth: GroundTruth;
  files: Map<string, Uint8Array>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads one bundle archive, verifies every file against `manifest.json` (`bytes` and `sha256`), checks that required
 * files are present, and validates `ground-truth.json` against its compiled schema.
 */
export function checkBundle(file: string, bytes: Uint8Array, limits: ArchiveLimits = BROWSER_LIMITS): CheckedBundle {
  const entries = readArchive(bytes, limits, file);
  const fail = (why: string): never => {
    throw new CheckError('invalid_bundle', why, file);
  };
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (entry.name.includes('/') || entry.name.includes('\\')) fail('a bundle has no folders, and this one does');
    files.set(entry.name, entry.bytes);
  }

  const manifestBytes = files.get('manifest.json') ?? fail('manifest.json is missing from the archive');
  const manifestText = decodeUtf8NoBom(manifestBytes, 'manifest.json');
  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(manifestText);
  } catch {
    fail('manifest.json is not valid JSON');
  }
  if (!isRecord(parsedManifest) || !isRecord(parsedManifest.files)) fail('manifest.json has no files map');
  const m = parsedManifest as unknown as Manifest;
  if (typeof m.bundle_id !== 'string' || !/^[0-9a-f]{12}$/.test(m.bundle_id)) {
    fail('manifest.json has no bundle_id of 12 lower-case hexadecimal digits');
  }

  for (const name of files.keys()) {
    if (name !== 'manifest.json' && !Object.hasOwn(m.files, name)) {
      fail(`${name} is in the archive but not listed in manifest.json`);
    }
  }
  for (const [name, listed] of Object.entries(m.files)) {
    const data = files.get(name) ?? fail(`${name} is listed in manifest.json but missing from the archive`);
    if (!isRecord(listed) || typeof listed.bytes !== 'number' || typeof listed.sha256 !== 'string') {
      fail(`${name} has an invalid entry in manifest.json`);
    }
    if (listed.bytes !== data.length) {
      fail(`${name} size check failed: manifest expects ${listed.bytes} bytes, found ${data.length}`);
    }
    const actualSha = sha256Hex(data);
    if (listed.sha256 !== actualSha) {
      fail(`${name} SHA-256 check failed: does not match manifest.json`);
    }
  }

  for (const requiredName of REQUIRED_BUNDLE_FILES) {
    if (!files.has(requiredName)) fail(`required bundle file ${requiredName} is missing`);
  }

  // Decode scenario.yaml to confirm UTF-8 without BOM before accepting the bundle
  decodeUtf8NoBom(files.get('scenario.yaml')!, 'scenario.yaml');

  const gtText = decodeUtf8NoBom(files.get('ground-truth.json')!, 'ground-truth.json');
  let parsedGt: unknown;
  try {
    parsedGt = JSON.parse(gtText);
  } catch {
    fail('ground-truth.json is not valid JSON');
  }
  if (!validateGroundTruth(parsedGt)) {
    const first = validateGroundTruth.errors?.[0];
    const where = first?.instancePath ? ` at ${first.instancePath}` : '';
    const detail = first?.message ? `: ${first.message}` : '';
    fail(`ground-truth.json failed schema check${where}${detail}`);
  }

  return {
    file,
    archiveBytes: bytes.length,
    bundleId: m.bundle_id,
    manifest: m,
    manifestSha256: sha256Hex(manifestBytes),
    groundTruth: parsedGt as GroundTruth,
    files,
  };
}

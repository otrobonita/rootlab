/**
 * Deterministic ZIP archive builder and reader for Rootplant bundles (RP-OUT-001..006).
 */

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Bundle } from './types.ts';

// A zip stores a local date and time with no zone, and fflate reads them from the Date's local parts. So the Date is made
// from local parts: every time zone then writes the same bytes.
const FIXED_ZIP_MTIME = new Date(2026, 10, 1);

export function createBundleZip(bundle: Bundle): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 6; mtime: Date }]> = {};
  const sortedNames = Object.keys(bundle.files).sort();
  for (const name of sortedNames) {
    entries[name] = [strToU8(bundle.files[name]), { level: 6, mtime: FIXED_ZIP_MTIME }];
  }
  return zipSync(entries);
}

export function extractBundleZip(zipBytes: Uint8Array): Record<string, string> {
  const raw = unzipSync(zipBytes);
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(raw)) {
    // Skip directory entries
    if (name.endsWith('/')) continue;
    out[name] = strFromU8(bytes);
  }
  return out;
}

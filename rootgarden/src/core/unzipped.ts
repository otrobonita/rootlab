/**
 * A bundle that a reader has unzipped (RG-002): a folder with `manifest.json` at its top. It is packed again in memory and read
 * as a bundle is, so every file is checked against the manifest by the same code, and a changed or missing one is refused.
 */

import { zipSync, type Zippable } from 'fflate';
import { bytesOf } from './case-set.ts';
import type { SetFile } from './types.ts';

/** What a computer leaves in a folder by itself; it is no part of a bundle. */
const LEFT_BY_THE_SYSTEM = /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

/** The files by their paths inside the folder they were chosen or dropped with. */
function inside(files: readonly SetFile[]): SetFile[] {
  const [top] = files[0]?.path.split('/') ?? [];
  const shared = files.every((file) => file.path.includes('/') && file.path.split('/')[0] === top);
  return files.map((file) => (shared ? { ...file, path: file.path.slice(top!.length + 1) } : file)).filter((file) => !LEFT_BY_THE_SYSTEM.test(file.path));
}

export function isUnzippedBundle(files: readonly SetFile[]): boolean {
  const held = inside(files);
  return held.some((file) => file.path === 'manifest.json') && !held.some((file) => file.path.toLowerCase().endsWith('.zip'));
}

/** The bytes of a ZIP of the folder. `tooLarge` throws for more than a bundle may hold, before anything is read. */
export async function packBundle(files: readonly SetFile[], tooLarge: (bytes: number) => void): Promise<Uint8Array> {
  const held = inside(files);
  tooLarge(held.reduce((sum, { file }) => sum + ('size' in file ? file.size : file.length), 0));
  const entries: Zippable = {};
  for (const { path, file } of held) entries[path] = [await bytesOf(file), { level: 1 }];
  return zipSync(entries);
}

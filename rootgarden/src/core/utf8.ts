/**
 * UTF-8 without byte-order mark decoder for text entries inside a bundle or answer file (`bundle-format.md` §1).
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';

export type GardenErrorCode = 'invalid_archive' | 'invalid_bundle' | 'invalid_answer' | 'invalid_traces' | 'invalid_query' | 'key_hidden' | 'invalid_folder' | 'invalid_scorecard' | 'missing_file' | 'invalid_signals' | 'key_hidden' | 'superseded';

export class GardenError extends Error {
  readonly code: GardenErrorCode;

  constructor(code: GardenErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const strictDecoder = new TextDecoder('utf-8', { fatal: true });

export function decodeUtf8NoBom(bytes: Uint8Array, label: string, code: GardenErrorCode = 'invalid_bundle'): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    if (code === 'invalid_bundle' || code === 'invalid_archive') {
      throw new CheckError(code, `${label} starts with a UTF-8 byte order mark`);
    }
    throw new GardenError(code, `${label} starts with a UTF-8 byte order mark`);
  }
  try {
    return strictDecoder.decode(bytes);
  } catch {
    if (code === 'invalid_bundle' || code === 'invalid_archive') {
      throw new CheckError(code, `${label} is not valid UTF-8`);
    }
    throw new GardenError(code, `${label} is not valid UTF-8`);
  }
}

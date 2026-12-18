/**
 * What a file is, by what it holds (RG-002). A reader drops or chooses a file and does not say what it is, and its name can be
 * anything, so only the first bytes are asked. It decides who reads the file, and no more: each reader still checks all of it.
 */

export type FileKind = 'zip' | 'otel' | 'scorecard' | 'answer' | 'unknown';

export interface FileGuess {
  kind: FileKind;
  /** For a file that cannot be opened: what it seems to be, and what helps. */
  help?: string;
}

/** Enough to see the first fields of any of them. */
export const LOOK_AT = 64 * 1024;

const starts = (bytes: Uint8Array, ...with_: number[]): boolean => with_.every((byte, at) => bytes[at] === byte);
const WHAT_OPENS = 'Rootgarden opens an OpenTelemetry file (.json), a bundle (.zip), a folder of bundles, a scorecard and an answer.';

export function whatIsIt(start: Uint8Array): FileGuess {
  if (start.length === 0) return { kind: 'unknown', help: 'The file is empty.' };
  // also an archive with nothing in it: its own reader says so
  if (starts(start, 0x50, 0x4b, 0x03, 0x04) || starts(start, 0x50, 0x4b, 0x05, 0x06)) return { kind: 'zip' };
  if (starts(start, 0x1f, 0x8b)) return { kind: 'unknown', help: 'The file is packed (gzip). Unpack it first, and open what is in it.' };
  if (starts(start, 0x37, 0x7a, 0xbc, 0xaf) || starts(start, 0x52, 0x61, 0x72, 0x21)) return { kind: 'unknown', help: 'This is an archive of another kind than ZIP. A bundle is always a .zip.' };
  if ((starts(start, 0xff, 0xfe) || starts(start, 0xfe, 0xff))) return { kind: 'unknown', help: 'The text is saved as UTF-16. Save it as UTF-8, and open it again.' };

  const text = new TextDecoder().decode(start).replace(/^﻿/, '').trimStart();
  if (text[0] === '{' || text[0] === '[') {
    if (/"resource(?:Spans|Logs|Metrics)"\s*:/.test(text)) return { kind: 'otel' };
    if (/"scorecard_version"\s*:/.test(text)) return { kind: 'scorecard' };
    if (/"answer_version"\s*:/.test(text)) return { kind: 'answer' };
    if (/"(?:manifest_version|blind_version)"\s*:/.test(text) || (/"root_cause"\s*:/.test(text) && /"target_outcome"\s*:/.test(text))) {
      return { kind: 'unknown', help: 'This is one file of a test case. Open the whole ZIP or folder that it came from.' };
    }
    if (/"traceID"\s*:/.test(text) && /"spans"\s*:/.test(text)) return { kind: 'unknown', help: 'This looks like a file from Jaeger. Export it as OpenTelemetry (OTLP/JSON), and open that.' };
    if (/"localEndpoint"\s*:/.test(text) || (/"traceId"\s*:/.test(text) && /"timestamp"\s*:/.test(text) && /"duration"\s*:/.test(text))) {
      return { kind: 'unknown', help: 'This looks like a file from Zipkin. Export it as OpenTelemetry (OTLP/JSON), and open that.' };
    }
    return { kind: 'unknown', help: `This is a JSON file, but not one that Rootgarden knows. ${WHAT_OPENS}` };
  }
  if (/^(?:schema_version|name|template|actions|version|#)/.test(text) && /^(?:template|fault|actions|allow):/m.test(text)) {
    return { kind: 'unknown', help: 'This is one file of a test case. Open the whole ZIP or folder that it came from.' };
  }
  return { kind: 'unknown', help: `Rootgarden does not know this kind of file. ${WHAT_OPENS}` };
}

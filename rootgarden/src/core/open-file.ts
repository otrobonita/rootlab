/**
 * Opens a file in a session and sends what it holds on in parts (RG-004). The worker and the in-process backend of the
 * tests both run this, so the tests check the order and the batches that the browser gets.
 */

import type { BundleSession } from './bundle-session.ts';
import type { OpenedHead, TraceRecord } from './types.ts';

export type OpenKind = 'bundle' | 'traces';

export interface OpenParts {
  /** Bytes read so far of a file that is read as a stream. */
  progress?: (bytesRead: number) => void;
  /** The file is what it says and its counts are known. It comes once, before the first batch. */
  opened: (head: OpenedHead) => void;
  /** The next traces, in the order of the list. */
  traces: (batch: TraceRecord[]) => void;
}

/** Traces in one message: few enough that the page takes one in without missing more than a frame or two. */
const BATCH = 100;
/** Bytes read between two reports of progress. */
const REPORT_EVERY = 4 * 1024 * 1024;

/** Bytes that are all here, and not a file. It holds for bytes of another realm too, which `instanceof` does not. */
export const isBytes = (input: Uint8Array | Blob): input is Uint8Array => ArrayBuffer.isView(input);

async function* chunksOf(input: Uint8Array | Blob): AsyncGenerator<Uint8Array> {
  if (isBytes(input)) {
    yield input;
    return;
  }
  const reader = input.stream().getReader();
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) yield part.value;
  } finally {
    // a refused file is not read to its end
    void reader.cancel().catch(() => {});
  }
}

/** `check` throws when the reader of the page has opened another file since. */
export async function openFile(
  session: BundleSession,
  kind: OpenKind,
  fileName: string,
  input: Uint8Array | Blob,
  parts: OpenParts,
  check: () => void = () => {},
): Promise<void> {
  let opened: { head: OpenedHead; records: Iterable<TraceRecord> };
  if (kind === 'bundle') {
    session.checkArchiveSize(fileName, isBytes(input) ? input.length : input.size);
    const bytes = isBytes(input) ? input : new Uint8Array(await input.arrayBuffer());
    check();
    opened = session.readBundle(fileName, bytes);
  } else {
    let reported = 0;
    opened = await session.openTraces(fileName, chunksOf(input), (bytesRead) => {
      check();
      if (bytesRead - reported < REPORT_EVERY) return;
      reported = bytesRead;
      parts.progress?.(bytesRead);
    });
  }
  parts.opened(opened.head);
  let batch: TraceRecord[] = [];
  for (const record of opened.records) {
    batch.push(record);
    if (batch.length === BATCH) {
      parts.traces(batch);
      batch = [];
    }
  }
  if (batch.length > 0) parts.traces(batch);
}

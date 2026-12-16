/**
 * Opens a file in a session and sends what it holds on in parts (RG-004). The worker and the in-process backend of the
 * tests both run this, so the tests check the order and the batches that the browser gets.
 */

import type { BundleSession } from './bundle-session.ts';
import type { TraceIndex } from './trace-index.ts';
import type { OpenedHead, TraceRecord, TraceSummary } from './types.ts';

export type OpenKind = 'bundle' | 'traces';

export interface OpenParts {
  /** Bytes read so far of a file that is read as a stream. */
  progress?: (bytesRead: number) => void;
  /** The file is what it says and its counts are known. It comes once, before the rows, with the first trace to show. */
  opened: (head: OpenedHead, first: TraceRecord | null) => void;
  /** The next rows of the list, in order. The spans of a trace are asked for when it is opened. */
  rows: (batch: TraceSummary[]) => void;
}

/** Rows in one message: few enough that the page takes one in within a frame. */
const BATCH = 500;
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
  let opened: { head: OpenedHead; index: TraceIndex };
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
  const { head, index } = opened;
  const [top] = index.rows(0, 1);
  parts.opened(head, top ? index.trace(top.traceId) : null);
  for (let at = 0; at < index.length; at += BATCH) parts.rows(index.rows(at, at + BATCH));
  // the list is on its way to the page; what the filters need comes after it
  index.build();
}

/**
 * Opens a file in a session and sends what it holds on in parts (RG-004). The worker and the in-process backend of the
 * tests both run this, so the tests check the order and the batches that the browser gets.
 */

import type { BundleSession } from './bundle-session.ts';
import type { TraceIndex } from './trace-index.ts';
import { bytesOf, CaseSet } from './case-set.ts';
import { packBundle } from './unzipped.ts';
import type { OpenedHead, SetFile, SetView, ToolAnswer, TraceRecord, TraceSummary } from './types.ts';
import { GardenError } from './utf8.ts';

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
  session.set = null;
  sendOut(opened, parts);
}

/** Opens a bundle that was unzipped into a folder, checked as a bundle is. */
export async function openUnzipped(session: BundleSession, name: string, files: SetFile[], parts: OpenParts, check: () => void = () => {}): Promise<void> {
  const bytes = await packBundle(files, (size) => session.checkInflatedSize(size));
  check();
  session.checkArchiveSize(name, bytes.length);
  const opened = session.readBundle(name, bytes);
  session.set = null;
  sendOut(opened, parts);
}

/** Opens a case of the open folder: its bundle, or the telemetry of a blind case. */
export async function openCase(session: BundleSession, at: number, parts: OpenParts, check: () => void = () => {}): Promise<void> {
  const set = openSet(session);
  if (set.isBlind(at)) {
    const { traces, signals, ...blind } = set.blindOf(at);
    const beside = signals.map(({ path, file }) => ({ label: path.slice(path.lastIndexOf('/') + 1), bytes: () => bytesOf(file) }));
    sendOut(await session.openTraces('traces.otlp.json', chunksOf(traces), check, blind, beside), parts);
    return;
  }
  const { bytes, expected } = await set.bundleOf(at, (size) => session.checkArchiveSize('the bundle', size));
  check();
  sendOut(session.readBundle('the bundle', bytes, expected), parts);
}

export function openSet(session: BundleSession): CaseSet {
  if (!session.set) throw new GardenError('invalid_folder', 'open a folder first');
  return session.set;
}

/** Opens a folder, and closes the one before it. */
export async function openFolder(session: BundleSession, name: string, files: SetFile[], check: () => void = () => {}): Promise<SetView> {
  const set = await CaseSet.open(name, files, check);
  check();
  session.set = set;
  return set.view(set.cardCount > 0 ? 0 : null);
}

/** Adds a scorecard to the open folder, or opens it by itself. */
export async function openCard(session: BundleSession, fileName: string, file: SetFile['file']): Promise<SetView> {
  if (!session.set) {
    session.set = await CaseSet.ofCard(fileName, file);
    return session.set.view(0);
  }
  return session.set.view(await session.set.addCard(fileName, file));
}

/** Opens the answer of a tool to the case that is open, or null when the folder has none. */
export async function openCaseAnswer(session: BundleSession, at: number, tool: number): Promise<{ fileName: string; answer: ToolAnswer } | null> {
  const found = await openSet(session).answerOf(at, tool);
  return found && { fileName: found.fileName, answer: session.openAnswer(found.bytes) };
}

function sendOut({ head, index }: { head: OpenedHead; index: TraceIndex }, parts: OpenParts): void {
  const [top] = index.rows(0, 1);
  parts.opened(head, top ? index.trace(top.traceId) : null);
  for (let at = 0; at < index.length; at += BATCH) parts.rows(index.rows(at, at + BATCH));
  // the list is on its way to the page; what the filters need comes after it
  index.build();
}

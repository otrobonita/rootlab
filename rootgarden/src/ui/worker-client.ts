/**
 * Typed client for the Rootgarden Web Worker (RG-004), with a same-contract async fallback for jsdom unit tests where
 * `Worker` is not defined.
 */

import { CheckError, type ArchiveLimits } from '../../../rootproof/src/core/archive.ts';
import { BundleSession } from '../core/bundle-session.ts';
import { isBytes, openCard, openCase, openCaseAnswer, openFile, openFolder, openSet, openUnzipped, type OpenKind, type OpenParts } from '../core/open-file.ts';
import type { AttributeFacet, TraceQuery } from '../core/query.ts';
import type { AnswerReading, FieldPart, GuessReply, KeyView, LogRecord, RawPart, Scope, SetFile, SetView, SignalsSummary, SpanMarks, ToolAnswer, TraceRecord, WorkerRequest, WorkerResponse } from '../core/types.ts';
import { GardenError } from '../core/utf8.ts';

/** Where the parts of an opened file go, in order: its head, then its traces in batches. */
export type OpenSink = OpenParts;

/** A trace, and what the key says of its spans while it shows. */
export interface TraceReply {
  trace: TraceRecord;
  marks: Map<string, SpanMarks> | null;
}

export interface KeyReply {
  visible: boolean;
  key: KeyView | null;
  marks: Map<string, SpanMarks> | null;
}

export interface GardenBackend {
  /**
   * Opens a file. It resolves when the last trace has been given, with the attributes that can be filtered on, and rejects
   * before the first when the file is refused.
   */
  open(kind: OpenKind, fileName: string, input: Uint8Array | Blob, sink: OpenSink): Promise<AttributeFacet[]>;
  /** Opens a bundle that was unzipped into a folder, as `open` opens a bundle. */
  openUnzipped(name: string, files: SetFile[], sink: OpenSink): Promise<AttributeFacet[]>;
  /** Opens a folder and gives its list of cases (RG-016). */
  openSet(name: string, files: SetFile[]): Promise<SetView>;
  /** Adds a scorecard to the open folder, or opens it by itself. */
  addCard(fileName: string, file: Uint8Array | Blob): Promise<SetView>;
  /** The list for one scorecard of the open folder, or for the folder itself. */
  viewSet(card: number | null): Promise<SetView>;
  /** How the reader's guess reads against the key, and nothing else of it; `null` for "there is nothing to find". */
  guess(traceId: string | null, spanId: string | null): Promise<GuessReply>;
  /** The fields of a file of the open bundle under a path, from a place on (RG-006). */
  fileFields(name: string, path: Array<string | number>, from: number): Promise<FieldPart>;
  /** The text of a file of the open bundle, from a byte on. */
  fileRaw(name: string, from: number): Promise<RawPart>;
  /** Opens a case of the list, as `open` opens a file. */
  openCase(at: number, sink: OpenSink): Promise<AttributeFacet[]>;
  /** Opens the answer of a tool to the open case; null when the folder has none. */
  caseAnswer(at: number, tool: number): Promise<{ fileName: string; answer: ToolAnswer } | null>;
  /** The places in the list of the traces that a query keeps, in order (RG-012). */
  query(query: TraceQuery): Promise<Uint32Array>;
  /** One trace with its spans, which the rows of the list leave out. */
  trace(traceId: string): Promise<TraceReply>;
  /** Reads the logs and metrics of the open file. From then on a trace has the log records of its spans (RG-013). */
  readSignals(): Promise<SignalsSummary>;
  /** A part of the log records that are under no span. */
  logsApart(from: number, count: number): Promise<{ total: number; records: LogRecord[] }>;
  /** Turns the key on or off; `traceId` is the trace whose marks come with it. */
  setKeyVisible(visible: boolean, traceId: string | null): Promise<KeyReply>;
  openAnswer(fileName: string, bytes: Uint8Array): Promise<ToolAnswer>;
  /** The open answer read against the key; null while the key is hidden or no answer is open. */
  readAnswer(): Promise<AnswerReading | null>;
  clearAnswer(): Promise<void>;
  dispose(): void;
}

export class BackendError extends Error {
  readonly code: string;
  readonly scope: Scope;

  constructor(scope: Scope, code: string, message: string) {
    super(message);
    this.scope = scope;
    this.code = code;
  }
}

export class WebWorkerBackend implements GardenBackend {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void; sink?: OpenSink }
  >();

  constructor() {
    this.worker = new Worker(new URL('../worker/bundle.worker.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
      // the parts of a file that is being opened: the request is answered by the last message only
      if (msg.type === 'progress') return waiter.sink?.progress?.(msg.bytesRead);
      if (msg.type === 'opened') return waiter.sink?.opened(msg.head, msg.first);
      if (msg.type === 'rows') return waiter.sink?.rows(msg.rows);
      this.pending.delete(msg.id);
      if (msg.type === 'error') {
        waiter.reject(new BackendError(msg.scope, msg.code, msg.message));
      } else {
        waiter.resolve(msg);
      }
    });
    this.worker.addEventListener('error', (event) => {
      const err = new BackendError('bundle', 'worker_error', event.message || 'Web Worker error');
      for (const waiter of this.pending.values()) waiter.reject(err);
      this.pending.clear();
    });
  }

  private request(req: WorkerRequest, transfer: Transferable[] = [], sink?: OpenSink): Promise<WorkerResponse> {
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject, sink });
      this.worker.postMessage(req, transfer);
    });
  }

  async open(kind: OpenKind, fileName: string, input: Uint8Array | Blob, sink: OpenSink): Promise<AttributeFacet[]> {
    // a File goes over as a handle, and only the worker reads it
    const sent = isBytes(input) ? input.slice() : input;
    const transfer = isBytes(sent) ? [sent.buffer] : [];
    const res = await this.request({ id: this.nextId++, type: 'open', kind, fileName, input: sent }, transfer, sink);
    if (res.type !== 'open_done') throw new BackendError('bundle', 'unexpected', 'unexpected worker reply');
    return res.attributes;
  }

  async openUnzipped(name: string, files: SetFile[], sink: OpenSink): Promise<AttributeFacet[]> {
    const res = await this.request({ id: this.nextId++, type: 'open_unzipped', name, files }, [], sink);
    if (res.type !== 'open_done') throw new BackendError('bundle', 'unexpected', 'unexpected worker reply');
    return res.attributes;
  }

  async openCase(at: number, sink: OpenSink): Promise<AttributeFacet[]> {
    const res = await this.request({ id: this.nextId++, type: 'open_case', at }, [], sink);
    if (res.type !== 'open_done') throw new BackendError('bundle', 'unexpected', 'unexpected worker reply');
    return res.attributes;
  }

  private async askSet(req: WorkerRequest): Promise<SetView> {
    const res = await this.request(req);
    if (res.type !== 'set') throw new BackendError('set', 'unexpected', 'unexpected worker reply');
    return res.view;
  }

  openSet(name: string, files: SetFile[]): Promise<SetView> {
    return this.askSet({ id: this.nextId++, type: 'open_set', name, files });
  }

  addCard(fileName: string, file: Uint8Array | Blob): Promise<SetView> {
    return this.askSet({ id: this.nextId++, type: 'add_card', fileName, file });
  }

  viewSet(card: number | null): Promise<SetView> {
    return this.askSet({ id: this.nextId++, type: 'view_set', card });
  }

  async caseAnswer(at: number, tool: number): Promise<{ fileName: string; answer: ToolAnswer } | null> {
    const res = await this.request({ id: this.nextId++, type: 'case_answer', at, tool });
    if (res.type !== 'case_answer') throw new BackendError('answer', 'unexpected', 'unexpected worker reply');
    return res.found;
  }

  async query(query: TraceQuery): Promise<Uint32Array> {
    const res = await this.request({ id: this.nextId++, type: 'query', query });
    if (res.type !== 'matches') throw new BackendError('query', 'unexpected', 'unexpected worker reply');
    return res.places;
  }

  async readSignals(): Promise<SignalsSummary> {
    const res = await this.request({ id: this.nextId++, type: 'read_signals' });
    if (res.type !== 'signals') throw new BackendError('signals', 'unexpected', 'unexpected worker reply');
    return res.signals;
  }

  async guess(traceId: string | null, spanId: string | null): Promise<GuessReply> {
    const res = await this.request({ id: this.nextId++, type: 'guess', traceId, spanId });
    if (res.type !== 'guess') throw new BackendError('key', 'unexpected', 'unexpected worker reply');
    return res.reply;
  }

  async fileFields(name: string, path: Array<string | number>, from: number): Promise<FieldPart> {
    const res = await this.request({ id: this.nextId++, type: 'file_fields', name, path, from });
    if (res.type !== 'file_fields') throw new BackendError('file', 'unexpected', 'unexpected worker reply');
    return res.part;
  }

  async fileRaw(name: string, from: number): Promise<RawPart> {
    const res = await this.request({ id: this.nextId++, type: 'file_raw', name, from });
    if (res.type !== 'file_raw') throw new BackendError('file', 'unexpected', 'unexpected worker reply');
    return res.part;
  }

  async logsApart(from: number, count: number): Promise<{ total: number; records: LogRecord[] }> {
    const res = await this.request({ id: this.nextId++, type: 'logs_apart', from, count });
    if (res.type !== 'logs_apart') throw new BackendError('signals', 'unexpected', 'unexpected worker reply');
    return { total: res.total, records: res.records };
  }

  async trace(traceId: string): Promise<TraceReply> {
    const res = await this.request({ id: this.nextId++, type: 'get_trace', traceId });
    if (res.type !== 'trace') throw new BackendError('query', 'unexpected', 'unexpected worker reply');
    return { trace: res.trace, marks: res.marks };
  }

  async setKeyVisible(visible: boolean, traceId: string | null): Promise<KeyReply> {
    const res = await this.request({ id: this.nextId++, type: 'set_key_visible', visible, traceId });
    if (res.type !== 'key_visibility') throw new BackendError('key', 'unexpected', 'unexpected worker reply');
    return { visible: res.visible, key: res.key, marks: res.marks };
  }

  async openAnswer(fileName: string, bytes: Uint8Array): Promise<ToolAnswer> {
    const copy = bytes.slice();
    const res = await this.request({ id: this.nextId++, type: 'open_answer', fileName, bytes: copy }, [copy.buffer]);
    if (res.type !== 'answer_loaded') throw new BackendError('answer', 'unexpected', 'unexpected worker reply');
    return res.answer;
  }

  async readAnswer(): Promise<AnswerReading | null> {
    const res = await this.request({ id: this.nextId++, type: 'read_answer' });
    if (res.type !== 'answer_reading') throw new BackendError('answer', 'unexpected', 'unexpected worker reply');
    return res.reading;
  }

  async clearAnswer(): Promise<void> {
    await this.request({ id: this.nextId++, type: 'clear_answer' });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
  }
}

/** In-process async backend with identical structured-clone boundary for headless unit tests. */
export class SessionBackend implements GardenBackend {
  private readonly session: BundleSession;
  private newestOpen = 0;
  private opening: Promise<void> = Promise.resolve();

  constructor(limits?: ArchiveLimits) {
    this.session = new BundleSession(limits);
  }

  private async wrap<T>(scope: Scope, fn: () => T | Promise<T>): Promise<T> {
    try {
      return structuredClone(await fn());
    } catch (err) {
      throw this.asBackendError(scope, err);
    }
  }

  private asBackendError(scope: Scope, err: unknown): BackendError {
    const code = err instanceof CheckError || err instanceof GardenError ? err.code : 'unexpected_error';
    return new BackendError(scope, code, err instanceof Error ? err.message : 'unexpected failure');
  }

  open(kind: OpenKind, fileName: string, input: Uint8Array | Blob, sink: OpenSink): Promise<AttributeFacet[]> {
    return this.opened('bundle', async (parts, check) => {
      await openFile(this.session, kind, fileName, input, parts, check);
      return this.session.attributes();
    }, sink);
  }

  openUnzipped(name: string, files: SetFile[], sink: OpenSink): Promise<AttributeFacet[]> {
    return this.opened('bundle', async (parts, check) => {
      await openUnzipped(this.session, name, files, parts, check);
      return this.session.attributes();
    }, sink);
  }

  openCase(at: number, sink: OpenSink): Promise<AttributeFacet[]> {
    return this.opened('bundle', async (parts, check) => {
      await openCase(this.session, at, parts, check);
      return this.session.attributes();
    }, sink);
  }

  openSet(name: string, files: SetFile[]): Promise<SetView> {
    return this.opened('set', async (_, check) => structuredClone(await openFolder(this.session, name, files, check)));
  }

  addCard(fileName: string, file: Uint8Array | Blob): Promise<SetView> {
    return this.wrap('set', () => openCard(this.session, fileName, file));
  }

  viewSet(card: number | null): Promise<SetView> {
    return this.wrap('set', () => openSet(this.session).view(card));
  }

  caseAnswer(at: number, tool: number): Promise<{ fileName: string; answer: ToolAnswer } | null> {
    return this.wrap('answer', () => openCaseAnswer(this.session, at, tool));
  }

  /** Runs one opening after the other, and gives up those that a newer one has overtaken, as the worker does. */
  private async opened<T>(scope: Scope, run: (parts: OpenParts, check: () => void) => Promise<T>, sink?: OpenSink): Promise<T> {
    const id = ++this.newestOpen;
    const check = () => {
      if (this.newestOpen !== id) throw new GardenError('superseded', 'another file was opened');
    };
    const parts: OpenParts = {
      progress: (bytesRead) => sink?.progress?.(bytesRead),
      opened: (head, first) => sink?.opened(structuredClone(head), structuredClone(first)),
      rows: (batch) => sink?.rows(structuredClone(batch)),
    };
    const done = this.opening.then(() => {
      check();
      return run(parts, check);
    });
    this.opening = done.then(() => {}, () => {});
    try {
      return await done;
    } catch (err) {
      throw this.asBackendError(scope, err);
    }
  }

  query(query: TraceQuery): Promise<Uint32Array> {
    return this.wrap('query', () => this.session.query(query));
  }

  readSignals(): Promise<SignalsSummary> {
    return this.wrap('signals', () => this.session.readSignals());
  }

  guess(traceId: string | null, spanId: string | null): Promise<GuessReply> {
    return this.wrap('key', () => this.session.guess(traceId, spanId));
  }

  fileFields(name: string, path: Array<string | number>, from: number): Promise<FieldPart> {
    return this.wrap('file', () => this.session.fileFields(name, path, from));
  }

  fileRaw(name: string, from: number): Promise<RawPart> {
    return this.wrap('file', () => this.session.fileRaw(name, from));
  }

  logsApart(from: number, count: number): Promise<{ total: number; records: LogRecord[] }> {
    return this.wrap('signals', () => this.session.logsApart(from, count));
  }

  trace(traceId: string): Promise<TraceReply> {
    return this.wrap('query', () => ({ trace: this.session.trace(traceId), marks: this.session.marks(traceId) }));
  }

  setKeyVisible(visible: boolean, traceId: string | null): Promise<KeyReply> {
    return this.wrap('key', () => this.session.setKeyVisible(visible, traceId));
  }

  openAnswer(_fileName: string, bytes: Uint8Array): Promise<ToolAnswer> {
    return this.wrap('answer', () => this.session.openAnswer(bytes));
  }

  readAnswer(): Promise<AnswerReading | null> {
    return this.wrap('answer', () => this.session.readAnswer());
  }

  clearAnswer(): Promise<void> {
    this.session.clearAnswer();
    return Promise.resolve();
  }

  dispose(): void {
    // Nothing to terminate in-process
  }
}

export function createDefaultBackend(): GardenBackend {
  if (typeof Worker !== 'undefined') {
    return new WebWorkerBackend();
  }
  return new SessionBackend();
}

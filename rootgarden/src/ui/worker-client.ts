/**
 * Typed client for the Rootgarden Web Worker (RG-004), with a same-contract async fallback for jsdom unit tests where
 * `Worker` is not defined.
 */

import { CheckError, type ArchiveLimits } from '../../../rootproof/src/core/archive.ts';
import { BundleSession } from '../core/bundle-session.ts';
import type { AnswerReading, BundleViewData, GroundTruth, ToolAnswer, WorkerRequest, WorkerResponse } from '../core/types.ts';
import { GardenError } from '../core/utf8.ts';

export interface GardenBackend {
  openBundle(fileName: string, bytes: Uint8Array): Promise<BundleViewData>;
  setKeyVisible(visible: boolean): Promise<{ visible: boolean; groundTruth: GroundTruth | null }>;
  openAnswer(fileName: string, bytes: Uint8Array): Promise<ToolAnswer>;
  /** The open answer read against the key; null while the key is hidden or no answer is open. */
  readAnswer(): Promise<AnswerReading | null>;
  clearAnswer(): Promise<void>;
  dispose(): void;
}

export class BackendError extends Error {
  readonly code: string;
  readonly scope: 'bundle' | 'answer' | 'key';

  constructor(scope: 'bundle' | 'answer' | 'key', code: string, message: string) {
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
    { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
  >();

  constructor() {
    this.worker = new Worker(new URL('../worker/bundle.worker.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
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

  private request(req: WorkerRequest, transfer: Transferable[] = []): Promise<WorkerResponse> {
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      this.worker.postMessage(req, transfer);
    });
  }

  async openBundle(fileName: string, bytes: Uint8Array): Promise<BundleViewData> {
    const copy = bytes.slice();
    const res = await this.request({ id: this.nextId++, type: 'open_bundle', fileName, bytes: copy }, [copy.buffer]);
    if (res.type !== 'bundle_loaded') throw new BackendError('bundle', 'unexpected', 'unexpected worker reply');
    return res.bundle;
  }

  async setKeyVisible(visible: boolean): Promise<{ visible: boolean; groundTruth: GroundTruth | null }> {
    const res = await this.request({ id: this.nextId++, type: 'set_key_visible', visible });
    if (res.type !== 'key_visibility') throw new BackendError('key', 'unexpected', 'unexpected worker reply');
    return { visible: res.visible, groundTruth: res.groundTruth };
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

  constructor(limits?: ArchiveLimits) {
    this.session = new BundleSession(limits);
  }

  private wrap<T>(scope: 'bundle' | 'answer' | 'key', fn: () => T): Promise<T> {
    return Promise.resolve().then(() => {
      try {
        return structuredClone(fn());
      } catch (err) {
        const code = err instanceof CheckError || err instanceof GardenError ? err.code : 'unexpected_error';
        const msg = err instanceof Error ? err.message : 'unexpected failure';
        throw new BackendError(scope, code, msg);
      }
    });
  }

  openBundle(fileName: string, bytes: Uint8Array): Promise<BundleViewData> {
    return this.wrap('bundle', () => this.session.openBundle(fileName, bytes));
  }

  setKeyVisible(visible: boolean): Promise<{ visible: boolean; groundTruth: GroundTruth | null }> {
    return this.wrap('key', () => this.session.setKeyVisible(visible));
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

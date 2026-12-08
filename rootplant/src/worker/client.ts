/**
 * Async client bridge to the Rootplant Web Worker, with automatic in-process fallback for jsdom/Node test environments.
 */

import { ROOTPLANT_VERSION } from '../core/version.ts';
import type { Scenario, ValidationReport } from '../core/types.ts';
import type {
  PlantResultPayload,
  WorkerRequest,
  WorkerResponse,
  TestSuitePayload,
} from './protocol.ts';
import { executeWorkerRequest } from './rootplant.worker.ts';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export class RootplantWorkerClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<
    string,
    { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
  >();

  constructor(options: { forceInProcess?: boolean } = {}) {
    if (!options.forceInProcess && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./rootplant.worker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.addEventListener('message', (ev: MessageEvent<WorkerResponse>) => {
          const msg = ev.data;
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            entry.resolve(msg);
          }
        });
        this.worker.addEventListener('error', (err) => {
          for (const [, entry] of this.pending) {
            entry.reject(new Error(err.message || 'Worker execution error'));
          }
          this.pending.clear();
        });
      } catch {
        this.worker = null;
      }
    }
  }

  private dispatch(reqWithoutId: DistributiveOmit<WorkerRequest, 'id'>): Promise<WorkerResponse> {
    const id = `req-${++this.seq}`;
    const req = { ...reqWithoutId, id } as WorkerRequest;

    if (!this.worker) {
      return Promise.resolve().then(() => executeWorkerRequest(req));
    }

    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (req.type === 'validate_zip') {
        const copy = new Uint8Array(req.zipBytes);
        this.worker!.postMessage({ ...req, zipBytes: copy }, [copy.buffer]);
      } else {
        this.worker!.postMessage(req);
      }
    });
  }

  async plant(
    scenario: Scenario,
    seed: number,
    generatorVersion = ROOTPLANT_VERSION,
    includeTwin = false,
  ): Promise<PlantResultPayload> {
    const res = await this.dispatch({
      type: 'plant',
      scenario,
      seed,
      generatorVersion,
      includeTwin,
    });
    if (!res.ok) throw new Error(res.error);
    if (res.type !== 'plant') throw new Error('Unexpected worker response');
    return res.payload;
  }

  async generateTests(scenario: Scenario, generatorVersion = ROOTPLANT_VERSION): Promise<TestSuitePayload> {
    const res = await this.dispatch({ type: 'generate_tests', scenario, generatorVersion });
    if (!res.ok) throw new Error(res.error);
    if (res.type !== 'generate_tests') throw new Error('Unexpected worker response');
    return res.payload;
  }

  async validateFiles(files: Record<string, string>): Promise<ValidationReport> {
    const res = await this.dispatch({
      type: 'validate_files',
      files,
    });
    if (!res.ok) throw new Error(res.error);
    if (res.type !== 'validate') throw new Error('Unexpected worker response');
    return res.payload;
  }

  async validateZip(zipBytes: Uint8Array): Promise<ValidationReport> {
    const res = await this.dispatch({
      type: 'validate_zip',
      zipBytes,
    });
    if (!res.ok) throw new Error(res.error);
    if (res.type !== 'validate') throw new Error('Unexpected worker response');
    return res.payload;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}

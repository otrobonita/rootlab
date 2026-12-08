/**
 * Dedicated Web Worker running Rootplant generator, ZIP builder, and validator off the UI thread (RP-ARC-006, RP-NFR-004).
 */

import { createBundleZip } from '../core/bundle.ts';
import { generateBundle } from '../core/generator.ts';
import { buildTestSuite } from '../core/test-suite.ts';
import {
  validateBundle,
  validateBundleFiles,
  validateZipBytes,
} from '../core/validator.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

export function executeWorkerRequest(req: WorkerRequest): WorkerResponse {
  try {
    if (req.type === 'plant') {
      const t0 = performance.now();
      const bundle = generateBundle(req.scenario, req.seed, req.generatorVersion, {
        includeTwin: req.includeTwin,
      });
      const validation = validateBundle(bundle);
      const zipBytes = createBundleZip(bundle);
      const elapsedMs = Math.round(performance.now() - t0);
      return {
        id: req.id,
        ok: true,
        type: 'plant',
        payload: {
          bundle,
          zipBytes,
          validation,
          elapsedMs,
        },
      };
    }

    if (req.type === 'generate_tests') {
      const t0 = performance.now();
      const suite = buildTestSuite(req.scenario, undefined, undefined, req.generatorVersion);
      return {
        id: req.id,
        ok: true,
        type: 'generate_tests',
        payload: {
          name: suite.name,
          zipBytes: suite.zipBytes,
          bundles: suite.entries.length,
          passedChecks: suite.passedChecks,
          panelPrecisionOnControl: suite.panelPrecisionOnControl,
          elapsedMs: Math.round(performance.now() - t0),
        },
      };
    }

    if (req.type === 'validate_files') {
      const report = validateBundleFiles(req.files);
      return {
        id: req.id,
        ok: true,
        type: 'validate',
        payload: report,
      };
    }

    if (req.type === 'validate_zip') {
      const report = validateZipBytes(req.zipBytes);
      return {
        id: req.id,
        ok: true,
        type: 'validate',
        payload: report,
      };
    }

    return {
      id: (req as { id?: string }).id ?? 'unknown',
      ok: false,
      error: 'Unknown worker request type',
    };
  } catch (err) {
    return {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// Attach Web Worker message listener when running in a Worker global scope
const globalScope = globalThis as unknown as {
  postMessage?: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener?: (type: string, listener: (ev: MessageEvent<WorkerRequest>) => void) => void;
  document?: unknown;
};

if (typeof globalScope.document === 'undefined' && typeof globalScope.postMessage === 'function') {
  globalScope.addEventListener?.('message', (ev: MessageEvent<WorkerRequest>) => {
    const res = executeWorkerRequest(ev.data);
    if (res.ok && res.type === 'plant') {
      globalScope.postMessage!(res, [res.payload.zipBytes.buffer]);
    } else {
      globalScope.postMessage!(res);
    }
  });
}

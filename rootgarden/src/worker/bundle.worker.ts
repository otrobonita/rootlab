/**
 * Rootgarden Web Worker (RG-004).
 * Runs archive verification, OTLP JSONL parsing and answer schema validation off the main thread.
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { BundleSession } from '../core/bundle-session.ts';
import type { WorkerRequest, WorkerResponse } from '../core/types.ts';
import { GardenError } from '../core/utf8.ts';

const session = new BundleSession();

function reply(msg: WorkerResponse): void {
  self.postMessage(msg);
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req !== 'object' || typeof req.id !== 'number') return;

  try {
    switch (req.type) {
      case 'open_bundle': {
        const bundle = session.openBundle(req.fileName, req.bytes);
        reply({ id: req.id, type: 'bundle_loaded', bundle });
        return;
      }
      case 'set_key_visible': {
        const res = session.setKeyVisible(req.visible);
        reply({ id: req.id, type: 'key_visibility', visible: res.visible, groundTruth: res.groundTruth });
        return;
      }
      case 'open_answer': {
        const answer = session.openAnswer(req.bytes);
        reply({ id: req.id, type: 'answer_loaded', fileName: req.fileName, answer });
        return;
      }
      case 'read_answer': {
        reply({ id: req.id, type: 'answer_reading', reading: session.readAnswer() });
        return;
      }
      case 'clear_answer': {
        session.clearAnswer();
        reply({ id: req.id, type: 'answer_cleared' });
        return;
      }
    }
  } catch (err) {
    const scope: 'bundle' | 'answer' | 'key' =
      req.type === 'open_answer' || req.type === 'clear_answer' || req.type === 'read_answer'
        ? 'answer'
        : req.type === 'set_key_visible'
          ? 'key'
          : 'bundle';
    const code = err instanceof CheckError || err instanceof GardenError ? err.code : 'unexpected_error';
    const message = err instanceof Error ? err.message : 'unexpected worker failure';
    reply({ id: req.id, type: 'error', scope, code, message });
  }
});

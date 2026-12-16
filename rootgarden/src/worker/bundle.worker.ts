/**
 * Rootgarden Web Worker (RG-004).
 * Runs archive verification, the streaming OTLP reader and answer schema validation off the main thread. Requests are
 * answered one after another; a file that is still being read is given up when the reader opens another.
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { BundleSession } from '../core/bundle-session.ts';
import { openFile } from '../core/open-file.ts';
import type { WorkerRequest, WorkerResponse } from '../core/types.ts';
import { GardenError } from '../core/utf8.ts';

const session = new BundleSession();

function reply(msg: WorkerResponse): void {
  self.postMessage(msg);
}

let newestOpen = 0;
let queue: Promise<void> = Promise.resolve();

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req !== 'object' || typeof req.id !== 'number') return;
  if (req.type === 'open') newestOpen = req.id;
  queue = queue.then(() => answer(req));
});

async function answer(req: WorkerRequest): Promise<void> {
  const { id } = req;
  try {
    switch (req.type) {
      case 'open': {
        const check = () => {
          if (newestOpen !== id) throw new GardenError('superseded', 'another file was opened');
        };
        check();
        await openFile(
          session,
          req.kind,
          req.fileName,
          req.input,
          {
            progress: (bytesRead) => reply({ id, type: 'progress', bytesRead }),
            opened: (head, first) => reply({ id, type: 'opened', head, first }),
            rows: (rows) => reply({ id, type: 'rows', rows }),
          },
          check,
        );
        reply({ id, type: 'open_done', attributes: session.attributes() });
        return;
      }
      case 'get_trace': {
        reply({ id, type: 'trace', trace: session.trace(req.traceId) });
        return;
      }
      case 'query': {
        reply({ id, type: 'matches', places: session.query(req.query) });
        return;
      }
      case 'set_key_visible': {
        const res = session.setKeyVisible(req.visible);
        reply({ id, type: 'key_visibility', visible: res.visible, groundTruth: res.groundTruth });
        return;
      }
      case 'open_answer': {
        const toolAnswer = session.openAnswer(req.bytes);
        reply({ id, type: 'answer_loaded', fileName: req.fileName, answer: toolAnswer });
        return;
      }
      case 'read_answer': {
        reply({ id, type: 'answer_reading', reading: session.readAnswer() });
        return;
      }
      case 'clear_answer': {
        session.clearAnswer();
        reply({ id, type: 'answer_cleared' });
        return;
      }
    }
  } catch (err) {
    const scope: 'bundle' | 'answer' | 'key' | 'query' =
      req.type === 'open_answer' || req.type === 'clear_answer' || req.type === 'read_answer'
        ? 'answer'
        : req.type === 'set_key_visible'
          ? 'key'
          : req.type === 'query' || req.type === 'get_trace'
            ? 'query'
            : 'bundle';
    const code = err instanceof CheckError || err instanceof GardenError ? err.code : 'unexpected_error';
    const message = err instanceof Error ? err.message : 'unexpected worker failure';
    reply({ id, type: 'error', scope, code, message });
  }
}

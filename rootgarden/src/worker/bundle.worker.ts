/**
 * Rootgarden Web Worker (RG-004).
 * Runs archive verification, the streaming OTLP reader and answer schema validation off the main thread. Requests are
 * answered one after another; a file that is still being read is given up when the reader opens another.
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { BundleSession } from '../core/bundle-session.ts';
import { type OpenParts, openCard, openCase, openCaseAnswer, openFile, openFolder, openSet, openUnzipped } from '../core/open-file.ts';
import type { Scope, WorkerRequest, WorkerResponse } from '../core/types.ts';
import { GardenError } from '../core/utf8.ts';

/** What a request is about, for the page to say where it failed. */
const SCOPES: Record<WorkerRequest['type'], Scope> = {
  open: 'bundle',
  open_case: 'bundle',
  open_set: 'set',
  open_unzipped: 'bundle',
  add_card: 'set',
  view_set: 'set',
  case_answer: 'answer',
  read_signals: 'signals',
  guess: 'key',
  file_fields: 'file',
  file_raw: 'file',
  logs_apart: 'signals',
  get_trace: 'query',
  query: 'query',
  set_key_visible: 'key',
  open_answer: 'answer',
  read_answer: 'answer',
  clear_answer: 'answer',
};

const session = new BundleSession();

function reply(msg: WorkerResponse): void {
  self.postMessage(msg);
}

let newestOpen = 0;
let queue: Promise<void> = Promise.resolve();

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req !== 'object' || typeof req.id !== 'number') return;
  if (req.type === 'open' || req.type === 'open_case' || req.type === 'open_set' || req.type === 'open_unzipped') newestOpen = req.id;
  // logs and metrics are read beside the rest: what the reader of the page asks in the meantime does not wait for them
  if (req.type === 'read_signals') void queue.then(() => answer(req));
  else queue = queue.then(() => answer(req));
});

/** Lets the messages that have come in have their turn. */
const turn = (): Promise<void> => new Promise((done) => setTimeout(done));

async function answer(req: WorkerRequest): Promise<void> {
  const { id } = req;
  const check = () => {
    if (newestOpen !== id) throw new GardenError('superseded', 'another file was opened');
  };
  const parts: OpenParts = {
    progress: (bytesRead) => reply({ id, type: 'progress', bytesRead }),
    opened: (head, first) => reply({ id, type: 'opened', head, first }),
    rows: (rows) => reply({ id, type: 'rows', rows }),
  };
  try {
    switch (req.type) {
      case 'open':
      case 'open_unzipped':
      case 'open_case': {
        check();
        if (req.type === 'open') await openFile(session, req.kind, req.fileName, req.input, parts, check);
        else if (req.type === 'open_unzipped') await openUnzipped(session, req.name, req.files, parts, check);
        else await openCase(session, req.at, parts, check);
        reply({ id, type: 'open_done', attributes: session.attributes() });
        // the page has what it waits for
        session.getReady();
        return;
      }
      case 'open_set': {
        check();
        reply({ id, type: 'set', view: await openFolder(session, req.name, req.files, check) });
        return;
      }
      case 'add_card': {
        reply({ id, type: 'set', view: await openCard(session, req.fileName, req.file) });
        return;
      }
      case 'view_set': {
        reply({ id, type: 'set', view: openSet(session).view(req.card) });
        return;
      }
      case 'read_signals': {
        reply({ id, type: 'signals', signals: await session.readSignals(turn) });
        return;
      }
      case 'guess': {
        reply({ id, type: 'guess', reply: session.guess(req.traceId, req.spanId) });
        return;
      }
      case 'file_fields': {
        reply({ id, type: 'file_fields', part: session.fileFields(req.name, req.path, req.from) });
        return;
      }
      case 'file_raw': {
        reply({ id, type: 'file_raw', part: session.fileRaw(req.name, req.from) });
        return;
      }
      case 'logs_apart': {
        reply({ id, type: 'logs_apart', ...session.logsApart(req.from, req.count) });
        return;
      }
      case 'case_answer': {
        reply({ id, type: 'case_answer', found: await openCaseAnswer(session, req.at, req.tool) });
        return;
      }
      case 'get_trace': {
        reply({ id, type: 'trace', trace: session.trace(req.traceId), marks: session.marks(req.traceId) });
        return;
      }
      case 'query': {
        reply({ id, type: 'matches', places: session.query(req.query) });
        return;
      }
      case 'set_key_visible': {
        const res = session.setKeyVisible(req.visible, req.traceId);
        reply({ id, type: 'key_visibility', ...res });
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
    const scope = SCOPES[req.type];
    const code = err instanceof CheckError || err instanceof GardenError ? err.code : 'unexpected_error';
    const message = err instanceof Error ? err.message : 'unexpected worker failure';
    reply({ id, type: 'error', scope, code, message });
  }
}

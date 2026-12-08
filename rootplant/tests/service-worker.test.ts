// @vitest-environment node
/**
 * The offline service worker (RP-ARC-004): a file that is neither cached nor reachable gets a network error, never an
 * empty answer, which the browser would report as "Failed to convert value to 'Response'".
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type FetchHandler = (event: { request: Request; respondWith: (p: Promise<Response>) => void }) => void;

const ORIGIN = 'http://127.0.0.1:4420';

/** Runs public/sw.js with an empty cache and the given network, and returns its fetch handler. */
function loadWorker(network: (req: Request) => Promise<Response>): FetchHandler {
  const handlers: Record<string, FetchHandler> = {};
  const emptyCache = { put: async () => undefined, addAll: async () => undefined };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type: string, fn: FetchHandler) => (handlers[type] = fn),
      skipWaiting: () => undefined,
      clients: { claim: () => undefined },
    },
    caches: { match: async () => undefined, open: async () => emptyCache, keys: async () => [] },
    fetch: network,
    Response,
    URL,
    Promise,
  });
  const handler = handlers.fetch;
  if (!handler) throw new Error('public/sw.js registers no fetch handler');
  return handler;
}

/** Sends one request through the worker and returns its answer. */
function answer(handler: FetchHandler, request: Request): Promise<Response> {
  let reply: Promise<Response> | undefined;
  handler({ request, respondWith: (p) => (reply = p) });
  if (!reply) throw new Error('the worker did not answer');
  return reply;
}

const offline = (): Promise<Response> => Promise.reject(new TypeError('offline'));

describe('offline service worker', () => {
  it('answers a file with a network error when it is neither cached nor reachable', async () => {
    const res = await answer(loadWorker(offline), new Request(`${ORIGIN}/assets/app.js`));
    expect(res).toBeInstanceOf(Response);
    expect(res.type).toBe('error');
  });

  it('answers a page with a network error when it is neither cached nor reachable', async () => {
    const page = new Request(`${ORIGIN}/`);
    Object.defineProperty(page, 'mode', { value: 'navigate' });
    const res = await answer(loadWorker(offline), page);
    expect(res.type).toBe('error');
  });

  it('passes a reachable file through', async () => {
    const res = await answer(
      loadWorker(async () => new Response('ok', { status: 200 })),
      new Request(`${ORIGIN}/assets/app.js`),
    );
    expect(await res.text()).toBe('ok');
  });
});

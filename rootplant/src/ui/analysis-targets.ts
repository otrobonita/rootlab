/**
 * Where "Send" delivers a generated dataset (RP-UX-070).
 *
 * One target: a trace gateway. Its endpoint can be changed by the user and is saved in localStorage. A target saved by an
 * earlier version that no longer exists is ignored, and the gateway stands.
 *
 * Whatever the target, only the traces file of a dataset leaves this page. The answer key, the scenario and the template's
 * files name the cause, and a system under test must not get them (../schema/bundle-format.md, section 2).
 *
 * The gateway is an OpenTelemetry Collector that takes OTLP over HTTP. Send gives it the
 * traces of the dataset as a customer's agents give it theirs, and nothing else: the answer key stays here, so what the
 * gateway passes on is blind. A gateway asks for its receiver's token. The token is typed for the page that is open and is
 * kept in memory only: it is never saved (specs/analysis-targets.md).
 */
import { strFromU8, unzipSync } from 'fflate';

export type AnalysisTargetId = 'gateway';

export interface AnalysisTarget {
  id: AnalysisTargetId;
  label: string;
  description: string;
  defaultEndpoint: string;
}

export const ANALYSIS_TARGETS: readonly AnalysisTarget[] = [
  {
    id: 'gateway',
    label: 'Gateway',
    description: 'Sends the traces to your trace gateway, as your agents send theirs. The answer key stays here',
    defaultEndpoint: 'http://127.0.0.1:4318',
  },
];

export function getAnalysisTarget(id: AnalysisTargetId): AnalysisTarget {
  return ANALYSIS_TARGETS.find((t) => t.id === id) ?? ANALYSIS_TARGETS[0]!;
}

export interface AnalysisSettings {
  target: AnalysisTargetId;
  endpoints: Record<AnalysisTargetId, string>;
}

export const ANALYSIS_SETTINGS_STORAGE_KEY = 'rootplant.analysis.v1';

export function defaultAnalysisSettings(overrides?: Partial<Record<AnalysisTargetId, string>>): AnalysisSettings {
  // A caller's default goes through the same check as a typed address; one that fails it is ignored
  const endpoints = Object.fromEntries(
    ANALYSIS_TARGETS.map((t) => {
      const given = overrides?.[t.id];
      return [t.id, (given !== undefined && normaliseEndpoint(given)) || t.defaultEndpoint];
    }),
  ) as Record<AnalysisTargetId, string>;
  return { target: 'gateway', endpoints };
}

/** Hosts Send may reach: this computer only. Hosted targets would go through a relay later (specs/analysis-targets.md). */
// No IPv6 literal: a Content-Security-Policy source cannot name [::1], so the policy could not allow it
export const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', 'localhost'];

/**
 * An endpoint is an http address on this computer (a loopback host, any port), with an optional path. Anything else is
 * rejected, so the Content-Security-Policy can allow exactly that (its connect-src names the two loopback hosts).
 * https is refused too: the policy does not allow it, and a certificate on a loopback address is rare.
 */
export function normaliseEndpoint(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (!LOOPBACK_HOSTS.includes(url.hostname)) return null;
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readAnalysisSettings(
  storage?: Storage | null,
  overrides?: Partial<Record<AnalysisTargetId, string>>,
): AnalysisSettings {
  const settings = defaultAnalysisSettings(overrides);
  try {
    const raw = resolveStorage(storage)?.getItem(ANALYSIS_SETTINGS_STORAGE_KEY);
    if (!raw) return settings;
    const saved = JSON.parse(raw) as Partial<AnalysisSettings>;
    // A target that is not in the list (one an earlier version offered) is ignored: the default stands
    if (saved.target && ANALYSIS_TARGETS.some((t) => t.id === saved.target)) settings.target = saved.target;
    for (const t of ANALYSIS_TARGETS) {
      const endpoint = saved.endpoints?.[t.id];
      const clean = typeof endpoint === 'string' ? normaliseEndpoint(endpoint) : null;
      if (clean) settings.endpoints[t.id] = clean;
    }
  } catch {
    // Unreadable or blocked storage: the defaults stand
  }
  return settings;
}

export function writeAnalysisSettings(settings: AnalysisSettings, storage?: Storage | null): void {
  try {
    resolveStorage(storage)?.setItem(ANALYSIS_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the choice lasts for this page only
  }
}

export interface AnalysisSendRequest {
  target: AnalysisTargetId;
  endpoint: string;
  /** The name the dataset is sent under: `sendFileName`, never the download's name, which holds the scenario name */
  filename: string;
  zipBytes: Uint8Array;
  seed: number;
  /** The token of a gateway's receiver, typed for this page and never saved. */
  token?: string;
}

export interface AnalysisSendResult {
  /** What was sent, in a few words, for the status line */
  detail?: string;
}

/**
 * The name a dataset is sent under: `rootplant-<bundle id>.zip`. The download's name holds the scenario name, which often
 * names the fault; the bundle id is a hash and says nothing of it (RP-OUT-010), and every resource in the traces carries it.
 */
export function sendFileName(bundleId: string): string {
  return `rootplant-${bundleId}.zip`;
}

/** The file of a dataset that holds its traces: one OTLP/JSON export object per line. */
export const TRACES_FILE = 'traces.otlp.json';

/** The traces file of a dataset, and no other file of it. */
function tracesFile(zipBytes: Uint8Array): Uint8Array {
  let file: Uint8Array | undefined;
  try {
    file = unzipSync(zipBytes, { filter: (f) => f.name === TRACES_FILE })[TRACES_FILE];
  } catch {
    file = undefined;
  }
  if (!file) throw new Error(`the dataset has no ${TRACES_FILE}`);
  return file;
}

/** The most traces put into one request to a gateway. */
export const GATEWAY_BATCH = 20;

/**
 * The requests that carry a dataset's traces to a gateway: the export objects of the traces file in order, a number of them
 * in each, as one OTLP/JSON body. Only the traces file is unpacked; the answer key is not read.
 */
export function gatewayBatches(zipBytes: Uint8Array, size = GATEWAY_BATCH): { bodies: string[]; traces: number } {
  const text = strFromU8(tracesFile(zipBytes));
  const exports = text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as { resourceSpans?: unknown[] });
  const bodies: string[] = [];
  for (let i = 0; i < exports.length; i += size) bodies.push(JSON.stringify({ resourceSpans: exports.slice(i, i + size).flatMap((e) => e.resourceSpans ?? []) }));
  return { bodies, traces: exports.length };
}

/**
 * Sends the traces of the zip to the gateway over plain HTTP, and no other file of it. Throws with a readable message on
 * failure. The endpoint is checked here, where the request is made, whatever path it came by.
 */
export async function sendToAnalysisTarget(
  req: AnalysisSendRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<AnalysisSendResult> {
  const base = normaliseEndpoint(req.endpoint);
  if (!base) throw new Error(`"${req.endpoint}" is not an http address on this computer`);
  // OTLP over HTTP, as an agent's exporter sends it: JSON to /v1/traces, with the receiver's token when one was typed
  const { bodies, traces } = gatewayBatches(req.zipBytes);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (req.token?.trim()) headers.Authorization = `Bearer ${req.token.trim()}`;
  for (const [i, batch] of bodies.entries()) {
    const res = await fetchImpl(`${base}/v1/traces`, { method: 'POST', headers, body: batch });
    if (res.status === 401 || res.status === 403) throw new Error('the gateway refused the token');
    if (!res.ok) throw new Error(`the gateway answered HTTP ${res.status} for request ${i + 1} of ${bodies.length}`);
  }
  return { detail: `${traces} traces in ${bodies.length} requests` };
}

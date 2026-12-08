/**
 * Where "Send" delivers a generated dataset (RP-UX-070).
 *
 * Two targets today: a trace gateway (default) and Ordinance (local inbox). Each target has an endpoint the user can change;
 * the choice and the endpoints are saved in localStorage.
 *
 * Whatever the target, only the traces file of a dataset leaves this page. The answer key, the scenario and the template's
 * files name the cause, and a system under test must not get them (../schema/bundle-format.md, section 2).
 *
 * The gateway is an OpenTelemetry Collector that takes OTLP over HTTP, such as Ordinance's trace gateway. Send gives it the
 * traces of the dataset as a customer's agents give it theirs, and nothing else: the answer key stays here, so what the
 * gateway passes on is blind. A gateway asks for its receiver's token. The token is typed for the page that is open and is
 * kept in memory only: it is never saved (specs/analysis-targets.md).
 */
import { strFromU8, unzipSync, zipSync } from 'fflate';

export type AnalysisTargetId = 'gateway' | 'ordinance';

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
  {
    id: 'ordinance',
    label: 'Ordinance',
    description: "Uploads the traces to Ordinance's inbox, where you approve them. The answer key stays here",
    defaultEndpoint: 'http://127.0.0.1:8766',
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
  // An embedding host's default goes through the same check as a typed address; one that fails it is ignored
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

/**
 * A page Send may open after a send: an http(s) address on this computer. Anything else (another server, javascript:,
 * a file) is not opened.
 */
export function normaliseOpenUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return LOOPBACK_HOSTS.includes(url.hostname) ? url.toString() : null;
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
  /** Page to open after a successful send, if the target has one */
  openUrl?: string;
  /** Window name, so repeated sends reuse one tab */
  windowName?: string;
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

/**
 * The dataset as it may leave this page: a zip that holds the traces file and nothing else. The answer key, the scenario,
 * the manifest and the template's files stay here. The time in the zip is fixed, so the same traces give the same bytes.
 */
export function tracesOnlyZip(zipBytes: Uint8Array): Uint8Array {
  return zipSync({ [TRACES_FILE]: tracesFile(zipBytes) }, { mtime: new Date(1980, 0, 1) });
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
 * Sends the traces of the zip to the chosen target over plain HTTP, and no other file of it. Throws with a readable message on failure. The endpoint is checked
 * here, where the request is made, whatever path it came by; the page to open afterwards is checked the same way.
 */
export async function sendToAnalysisTarget(
  req: AnalysisSendRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<AnalysisSendResult> {
  const base = normaliseEndpoint(req.endpoint);
  if (!base) throw new Error(`"${req.endpoint}" is not an http address on this computer`);
  if (req.target === 'gateway') {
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
  // Ordinance: the traces land in its inbox and wait there for approval. The zip that goes holds the traces file only
  const body = new Uint8Array(tracesOnlyZip(req.zipBytes));
  const dataset = req.filename.replace(/\.zip$/i, '');
  const url = `${base}/api/inbox?dataset=${encodeURIComponent(dataset)}&filename=${encodeURIComponent(req.filename)}`;
  const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body });
  if (!res.ok) throw new Error(`Ordinance answered HTTP ${res.status}`);
  return { openUrl: normaliseOpenUrl(`${base}/`) ?? undefined, windowName: 'ordinance' };
}

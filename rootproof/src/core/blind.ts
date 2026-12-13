/**
 * The blind folder (spec §3, PRF-BLD-001..006): what a tool under test may read of a set of bundles, and nothing more. The
 * telemetry is copied byte for byte; of the answer key, only `target_outcome` is written, and of the bundle, only its
 * `bundle_id`. The folders are named by `bundle_id` and the cases sorted by it, so that neither the file names nor the order
 * of `index.json` tell how the faults are grouped.
 *
 * The table of the tabular projection (../schema/tabular.md) is made from that same telemetry and `target_outcome`.
 */

import { CheckError, checkBundle, checkIndex, type ArchiveLimits, type CheckedBundle } from './archive.ts';
import { canonicalJson } from './canonical-json.ts';
import type { NamedBytes } from './scorer.ts';
import { tabular } from './tabular.ts';
import type { Validators } from './types.ts';

export const BLIND_VERSION = '0.1';
export type Projection = 'otlp' | 'tabular' | 'both';

export class BlindError extends Error {
  readonly code: 'invalid_archive' | 'invalid_bundle';
  readonly subject: string | null;

  constructor(code: 'invalid_archive' | 'invalid_bundle', message: string, subject: string | null = null) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}

export interface BlindInput {
  bundles: NamedBytes[];
  indexText: string | null;
  projection: Projection;
  heldOut: boolean;
  allowAnnotated: boolean;
  validators: Validators;
  limits: ArchiveLimits;
}

export interface BlindCase {
  bundle_id: string;
  target_outcome: string;
  flow_traces: number;
  has_logs: boolean;
  has_metrics: boolean;
}

export interface BlindIndex {
  blind_version: string;
  projection: Projection;
  annotated: boolean;
  held_out: boolean;
  cases: BlindCase[];
}

export interface BlindFolder {
  index: BlindIndex;
  /** Every file of the folder, by its path under the folder with `/`. */
  files: Array<{ path: string; content: Uint8Array | string }>;
}

const OTLP_FILES = ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json'] as const;
const decoder = new TextDecoder('utf-8');

/** The blind folder of a set of bundles. Every bundle is checked first (SC-003); nothing is returned when one fails. */
export function prepareBlind(input: BlindInput): BlindFolder {
  const sorted = [...input.bundles].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (sorted.length === 0) throw new BlindError('invalid_bundle', 'There is no bundle to prepare.');
  const checked: CheckedBundle[] = [];
  try {
    if (input.indexText !== null) checkIndex(input.indexText, new Map(sorted.map((b) => [b.name, b.bytes])), input.validators.bundleIndex);
    for (const b of sorted) checked.push(checkBundle(b.name, b.bytes, input.limits));
  } catch (err) {
    if (err instanceof CheckError) throw new BlindError(err.code, err.message, err.subject);
    throw err;
  }

  const seen = new Set<string>();
  let annotated = false;
  const cases: Array<{ c: BlindCase; bundle: CheckedBundle }> = [];
  for (const b of checked) {
    const fail = (why: string): never => {
      throw new BlindError('invalid_bundle', why, b.file);
    };
    if (seen.has(b.bundleId)) fail('Two bundles have the same bundle_id.');
    seen.add(b.bundleId);
    if (b.manifest.annotation_mode !== 'blind') {
      if (!input.allowAnnotated) {
        fail('A bundle is annotated: its telemetry may name the cause, so it is not a fair test. Give --allow-annotated to prepare it anyway.');
      }
      annotated = true;
    }
    if (!b.files.has('traces.otlp.json')) fail('It has no traces.otlp.json.');
    // the answer key is read for its target_outcome alone
    let key: unknown;
    try {
      key = JSON.parse(decoder.decode(b.files.get('ground-truth.json') ?? fail('It has no ground-truth.json.')));
    } catch (err) {
      if (err instanceof BlindError) throw err;
      fail('ground-truth.json is not JSON.');
    }
    if (!input.validators.groundTruth(key)) fail('ground-truth.json is not valid against its schema.');
    const flows = b.manifest.counts?.flow_traces;
    cases.push({
      bundle: b,
      c: {
        bundle_id: b.bundleId,
        target_outcome: (key as { target_outcome: string }).target_outcome,
        flow_traces: typeof flows === 'number' && Number.isInteger(flows) && flows >= 0 ? flows : fail('manifest.json has no counts.flow_traces.'),
        has_logs: b.files.has('logs.otlp.json'),
        has_metrics: b.files.has('metrics.otlp.json'),
      },
    });
  }
  cases.sort((a, b) => (a.c.bundle_id < b.c.bundle_id ? -1 : 1));

  const index: BlindIndex = {
    blind_version: BLIND_VERSION,
    projection: input.projection,
    annotated,
    held_out: input.heldOut,
    cases: cases.map((x) => x.c),
  };
  const files: BlindFolder['files'] = [{ path: 'blind-index.json', content: `${canonicalJson(index)}\n` }];
  for (const { c, bundle } of cases) {
    const query = { blind_version: BLIND_VERSION, bundle_id: c.bundle_id, target_outcome: c.target_outcome, projection: input.projection };
    files.push({ path: `cases/${c.bundle_id}/query.json`, content: `${canonicalJson(query)}\n` });
    if (input.projection !== 'tabular') {
      for (const name of OTLP_FILES) {
        const data = bundle.files.get(name);
        if (data) files.push({ path: `cases/${c.bundle_id}/${name}`, content: data });
      }
    }
    if (input.projection !== 'otlp') {
      let table;
      try {
        table = tabular({ bundleId: c.bundle_id, targetOutcome: c.target_outcome, traces: decoder.decode(bundle.files.get('traces.otlp.json')) });
      } catch {
        throw new BlindError('invalid_bundle', 'traces.otlp.json is not OTLP in JSON Lines.', bundle.file);
      }
      files.push({ path: `cases/${c.bundle_id}/tabular.json`, content: `${canonicalJson(table)}\n` });
    }
  }
  return { index, files };
}

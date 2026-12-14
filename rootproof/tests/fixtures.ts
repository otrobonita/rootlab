/**
 * Small bundles made at test time (4-evaluation-plan.md section 2): the files of the bundle format with a fixed answer key,
 * a few lines of telemetry, and nothing of a real system. Each archive is a few kilobytes.
 */

import { zipSync, type Zippable } from 'fflate';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex } from '../src/core/sha256.ts';
import type { Validators } from '../src/core/types.ts';
import validateAnswer from '../src/cli/generated/answer-schema.validate.js';
import validateScorecard from '../src/cli/generated/scorecard-schema.validate.js';
import validateComparison from '../src/cli/generated/comparison-schema.validate.js';
import validateGroundTruth from '../src/cli/generated/ground-truth-schema.validate.js';
import validateIndex from '../src/cli/generated/bundle-index-schema.validate.js';
import validateTabular from '../src/cli/generated/tabular-schema.validate.js';

export const validators: Validators = {
  answer: validateAnswer,
  scorecard: validateScorecard,
  comparison: validateComparison,
  groundTruth: validateGroundTruth,
  bundleIndex: validateIndex,
  tabular: validateTabular,
};

const encoder = new TextEncoder();
const text = (value: string) => encoder.encode(value);
const hex = (seed: string, length: number) => sha256Hex(seed).slice(0, length);

export interface BundleSpec {
  template: 'credit' | 'logistics' | 'healthcare';
  /** The fault type, or null for a negative control. */
  fault: string | null;
  negative?: false | 'inert' | 'shuffled';
  seed: number;
  traces: number;
  noisy?: boolean;
  annotated?: boolean;
  pathLength?: number;
  logs?: boolean;
}

export interface Bundle {
  spec: BundleSpec;
  file: string;
  bundleId: string;
  bytes: Uint8Array;
  manifestSha256: string;
  origin: string | null;
  service: string | null;
  decoyId: string;
  targetOutcome: string;
  /** The files of the archive, by name. */
  files: Record<string, Uint8Array>;
}

const OUTCOME: Record<BundleSpec['template'], string> = {
  credit: 'policy_agent.credit.decision=deny',
  logistics: 'dispatch_agent.logistics.status=late',
  healthcare: 'triage_agent.clinical.priority=low',
};

/** One OTLP span as a line of a trace holds it; times in milliseconds after a fixed start. */
export interface SpanSpec {
  trace: string;
  span: string;
  parent?: string;
  service: string;
  start: number;
  end: number;
  attributes?: Record<string, string | number | boolean>;
  links?: Array<[trace: string, span: string]>;
  error?: boolean;
}

/** Spans as the lines of a `traces.otlp.json`, one line per trace. */
export function otlpLines(spans: SpanSpec[], bundleId = '000000000000'): string {
  const nano = (ms: number) => String(1_793_500_000_000_000_000n + BigInt(Math.round(ms * 1e6)));
  const value = (v: string | number | boolean) =>
    typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { boolValue: v } : Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  const attrs = (o: Record<string, string | number | boolean>) => Object.entries(o).map(([key, v]) => ({ key, value: value(v) }));
  const lines = [...new Set(spans.map((s) => s.trace))].map((trace) =>
    JSON.stringify({
      resourceSpans: spans
        .filter((s) => s.trace === trace)
        .map((s) => ({
          resource: { attributes: attrs({ 'service.name': s.service, 'rootplant.bundle.id': bundleId }) },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: s.trace,
                  spanId: s.span,
                  ...(s.parent ? { parentSpanId: s.parent } : {}),
                  startTimeUnixNano: nano(s.start),
                  endTimeUnixNano: nano(s.end),
                  attributes: attrs(s.attributes ?? {}),
                  ...(s.links ? { links: s.links.map(([traceId, spanId]) => ({ traceId, spanId })) } : {}),
                  status: { code: s.error ? 2 : 1 },
                },
              ],
            },
          ],
        })),
    }),
  );
  return `${lines.join('\n')}\n`;
}

/**
 * The flows of a bundle: a desk that calls a lookup, which reads one run of shared state, and then the agent of the outcome.
 * With a cause, the reading of the lookup is high in the flows that end in the outcome, all in the second half. In a negative
 * control, reading and outcome go through every pair of values equally often, so nothing moves with the outcome.
 */
function flowsOf(spec: BundleSpec, key: string, bundleId: string): string {
  const [agent, rest] = [OUTCOME[spec.template].split('.')[0]!, OUTCOME[spec.template].split('.').slice(1).join('.')];
  const [attribute, bad] = rest.split('=') as [string, string];
  const run = hex(`run ${key}`, 32);
  const runSpan = hex(`runspan ${key}`, 16);
  const spans: SpanSpec[] = [
    { trace: run, span: runSpan, service: 'feeds', start: 0, end: 50, attributes: { 'gen_ai.tool.name': 'feed_sync', [`${spec.template}.rows`]: 900 } },
  ];
  for (let i = 0; i < spec.traces; i += 1) {
    const trace = hex(`flow ${key} ${i}`, 32);
    const id = (n: number) => hex(`flow ${key} ${i} ${n}`, 16);
    const at = 1000 + i * 1000;
    const harmed = spec.fault ? i >= spec.traces / 2 && i % 3 !== 0 : i % 4 === 0;
    const reading = spec.fault ? (i % 5) + (harmed ? 20 : 0) : Math.floor(i / 4) % 5;
    spans.push(
      { trace, span: id(0), service: 'desk', start: at, end: at + 100, attributes: { 'gen_ai.agent.name': 'desk_agent' } },
      {
        trace,
        span: id(1),
        parent: id(0),
        service: 'lookup-service',
        start: at + 10,
        end: at + 40,
        attributes: { 'gen_ai.tool.name': 'lookup', [`${spec.template}.reading`]: reading },
        links: [[run, runSpan]],
      },
      {
        trace,
        span: id(2),
        parent: id(0),
        service: `${spec.template}-agent-1`,
        start: at + 50,
        end: at + 90,
        attributes: { 'gen_ai.agent.name': agent, [attribute]: harmed ? bad : 'other' },
      },
    );
  }
  return otlpLines(spans, bundleId);
}

/** One bundle, its archive and its answer key. */
export function makeBundle(spec: BundleSpec, overrides: { files?: Record<string, Uint8Array | null> } = {}, traces?: string): Bundle {
  const negative = spec.negative ?? false;
  const key = `${spec.template}-${spec.fault ?? `negative-${negative}`}-${spec.traces}-${spec.seed}`;
  const bundleId = hex(`bundle ${key}`, 12);
  const origin = spec.fault ? `tool:${spec.template}_${spec.fault}_sync` : null;
  const service = spec.fault ? `${spec.template}-store` : null;
  const decoyId = `${spec.template}_canary`;
  const targetOutcome = OUTCOME[spec.template];
  const trace = hex(`trace ${key}`, 32);
  const span = (n: number) => hex(`span ${key} ${n}`, 16);
  const pathLength = spec.pathLength ?? 2;
  const signal = { attributes: { [`${spec.template}.value`]: 1 } };
  const groundTruth = {
    schema_version: '0.2',
    scenario_name: key,
    template: spec.template,
    seed: spec.seed,
    fault_type: spec.fault ?? 'poisoned_data',
    path_length: pathLength,
    target_outcome: targetOutcome,
    root_cause: spec.fault
      ? {
          traceId: trace,
          spanId: span(0),
          service,
          origin,
          signal,
          event_name: null,
          timestamp_unix_nano: '1793532000005000000',
          description: 'The planted cause.',
        }
      : null,
    chain: spec.fault
      ? Array.from({ length: pathLength }, (_, i) => ({
          hop: i + 1,
          step: `step_${i + 1}`,
          agent: `${spec.template}_agent_${i + 1}`,
          service: `${spec.template}-agent-${i + 1}`,
          cross_trace: i === 0,
          traceId: trace,
          spanId: span(i + 1),
          mechanism: 'state',
          signal,
          explanation: 'A hop of the path.',
        }))
      : [],
    symptoms: spec.fault ? [{ traceId: trace, spanId: span(9), observable: 'The outcome shows.' }] : [],
    decoys: [
      {
        decoy_id: decoyId,
        traceId: trace,
        spanId: span(8),
        service: `${spec.template}-canary`,
        why_not_causal: 'It looks guilty and is not.',
      },
    ],
    affected_trace_ids: spec.fault ? [trace] : [],
    inert: !spec.fault,
  };
  const resource = (signalKey: string) => ({
    [signalKey]: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: `${spec.template}-agent-1` } },
            { key: 'rootplant.bundle.id', value: { stringValue: bundleId } },
          ],
        },
      },
    ],
  });
  const scenario = [
    'schema_version: "0.1"',
    `name: ${key}`,
    `template: ${spec.template}`,
    'size:',
    `  traces: ${spec.traces}`,
    `annotation_mode: ${spec.annotated ? 'annotated' : 'blind'}`,
    `seed: ${spec.seed}`,
    ...(spec.noisy ? ['realism:', '  retries: 0.2', '  dropped_links: 0'] : ['realism:', '  retries: 0']),
    ...(negative === 'shuffled' ? ['causal_model:', '  shuffle: true'] : []),
    '',
  ].join('\n');
  const files: Record<string, Uint8Array> = {
    'traces.otlp.json': text(traces ?? flowsOf(spec, key, bundleId)),
    'ground-truth.json': text(`${JSON.stringify(groundTruth, null, 2)}\n`),
    'scenario.yaml': text(scenario),
  };
  if (spec.logs) files['logs.otlp.json'] = text(`${JSON.stringify(resource('resourceLogs'))}\n`);
  const manifest = {
    manifest_version: '0.2',
    rootplant_version: '1.0.0',
    generator_version: '1.0.0',
    bundle_name: '',
    bundle_id: bundleId,
    scenario_name: key,
    template: spec.template,
    seed: spec.seed,
    annotation_mode: spec.annotated ? 'annotated' : 'blind',
    counts: { flow_traces: spec.traces, sync_traces: 1 },
    files: Object.fromEntries(
      Object.entries(files).map(([name, data]) => [name, { sha256: sha256Hex(data), bytes: data.length, format: 'test' }]),
    ),
  };
  const file = `rootplant-${key}-${bundleId}.zip`;
  manifest.bundle_name = file;
  files['manifest.json'] = text(`${JSON.stringify(manifest, null, 2)}\n`);
  for (const [name, data] of Object.entries(overrides.files ?? {})) {
    if (data === null) delete files[name];
    else files[name] = data;
  }
  const bytes = zip(files);
  return {
    spec,
    file,
    bundleId,
    bytes,
    manifestSha256: sha256Hex(files['manifest.json']!),
    origin,
    service,
    decoyId,
    targetOutcome,
    files,
  };
}

/** A ZIP archive of files, compressed, with a fixed time so that the bytes never change. */
export function zip(files: Record<string, Uint8Array>, options: { os?: number; attrs?: number; level?: 0 | 6 } = {}): Uint8Array {
  const entries: Zippable = {};
  for (const [name, data] of Object.entries(files)) entries[name] = [data, { mtime: new Date('2026-11-01T00:00:00Z'), ...options }];
  return zipSync(entries, { level: 6 });
}

/** The `index.json` of a folder of bundles, as `rootplant suite` writes it. */
export function makeIndex(bundles: Bundle[], args: string[]): string {
  const index = {
    index_version: '1.0',
    tool: 'rootplant',
    version: '1.0.0',
    args,
    bundles: [...bundles]
      .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
      .map((b) => ({
        file: b.file,
        sha256: sha256Hex(b.bytes),
        bytes: b.bytes.length,
        template: b.spec.template,
        fault: b.spec.fault,
        negative: b.spec.negative ?? false,
        seed: b.spec.seed,
        traces: b.spec.traces,
        flow_traces: b.spec.traces,
        sync_traces: 1,
        spans: 10,
        origin: b.origin ?? 'tool:none',
        path_length: b.spec.pathLength ?? 2,
        affected_traces: b.spec.fault ? 1 : 0,
        inert: !b.spec.fault,
        target_outcome: b.targetOutcome,
      })),
    skipped: [],
  };
  return `${JSON.stringify(index, null, 2)}\n`;
}

/**
 * The micro-fixture of the golden cases: 8 bundles with a cause over three templates, clean and noisy, and two negative
 * controls, one inert and one shuffled.
 */
export function microFixture(): Bundle[] {
  return [
    makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 }),
    makeBundle({ template: 'credit', fault: 'poisoned_data', seed: 2, traces: 200, noisy: true, pathLength: 4 }),
    makeBundle({ template: 'credit', fault: 'tool_timeout', seed: 3, traces: 60, pathLength: 3, logs: true }),
    makeBundle({ template: 'logistics', fault: 'stale_cache', seed: 4, traces: 200 }),
    makeBundle({ template: 'logistics', fault: 'hot_swap', seed: 5, traces: 60, noisy: true, pathLength: 1 }),
    makeBundle({ template: 'healthcare', fault: 'model_drift', seed: 6, traces: 60 }),
    makeBundle({ template: 'healthcare', fault: 'stale_cache', seed: 7, traces: 200, noisy: true, pathLength: 3 }),
    makeBundle({ template: 'healthcare', fault: 'prompt_injection', seed: 8, traces: 60 }),
    makeBundle({ template: 'credit', fault: null, negative: 'inert', seed: 9, traces: 60 }),
    makeBundle({ template: 'credit', fault: null, negative: 'shuffled', seed: 10, traces: 60 }),
  ];
}

/** The arguments of `rootplant suite` that would name the faults of the micro-fixture. */
export const FIXTURE_ARGS = ['--templates', 'credit,logistics,healthcare', '--faults', 'stale_cache,poisoned_data,tool_timeout,hot_swap,model_drift,prompt_injection', '--negatives', 'inert,shuffled'];

/** A fresh folder for one test, under the system's temporary folder. */
export function freshDir(name: string): string {
  return mkdtempSync(join(tmpdir(), `rootproof-${name}-`));
}

/** Writes bundles, and their index when given, into a folder. */
export function writeSet(dir: string, bundles: Bundle[], index?: string): string {
  mkdirSync(dir, { recursive: true });
  for (const b of bundles) writeFileSync(join(dir, b.file), b.bytes);
  if (index !== undefined) writeFileSync(join(dir, 'index.json'), index);
  return dir;
}

/** An answer for a bundle. */
export function answer(
  bundle: Bundle,
  status: 'found' | 'nothing_found' | 'error',
  components: string[] = [],
  tool = { name: 'example-tool', version: '1.0' },
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    answer_version: '0.1',
    bundle_id: bundle.bundleId,
    target_outcome: bundle.targetOutcome,
    tool,
    status,
    suspects: components.map((component) => ({ component })),
    ...(status === 'error' ? { error: 'it failed' } : {}),
    ...extra,
  };
}

/** Answers as files of a folder: `<bundle_id>.answer.json`, or the names given. */
export function answerFiles(answers: Array<Record<string, unknown>>): Map<string, Uint8Array> {
  return new Map(answers.map((a) => [`${String(a.bundle_id)}.answer.json`, text(`${JSON.stringify(a)}\n`)]));
}

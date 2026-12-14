import { zipSync, type Zippable } from 'fflate';
import { sha256Hex } from '../../rootproof/src/core/sha256.ts';
import type { GroundTruth, ToolAnswer } from '../src/core/types.ts';

const encoder = new TextEncoder();

export const textBytes = (s: string): Uint8Array => encoder.encode(s);

export const SAMPLE_BUNDLE_ID = '47e04b13d4d0';
export const SHARED_TRACE_ID = '11111111111111111111111111111111';
export const SHARED_SPAN_ID = 'aaaa1111aaaa1111';
export const FLOW_1_TRACE_ID = '22222222222222222222222222222222';
export const FLOW_1_ROOT_SPAN = 'bbbb1111bbbb1111';
export const FLOW_1_READ_SPAN = 'bbbb2222bbbb2222';
export const FLOW_1_DECOY_SPAN = 'bbbb3333bbbb3333';
export const FLOW_1_SYMPTOM_SPAN = 'bbbb4444bbbb4444';
export const FLOW_2_TRACE_ID = '33333333333333333333333333333333';
export const FLOW_2_ROOT_SPAN = 'cccc1111cccc1111';

export interface MakeBundleOptions {
  bundleId?: string;
  extraAttributeValue?: string;
  extraFiles?: Record<string, Uint8Array>;
  unlistedFiles?: Record<string, Uint8Array>;
  groundTruthOverride?: Partial<GroundTruth>;
}

export function makeZip(
  files: Record<string, Uint8Array>,
  opts: { level?: 0 | 1 | 6; os?: number; attrs?: number } = {},
): Uint8Array {
  const zippable: Zippable = {};
  for (const [name, data] of Object.entries(files)) {
    zippable[name] = [
      data,
      {
        level: opts.level ?? 6,
        ...(opts.os !== undefined ? { os: opts.os } : {}),
        ...(opts.attrs !== undefined ? { attrs: opts.attrs } : {}),
      },
    ];
  }
  return zipSync(zippable);
}

/** Rewrites uncompressed size fields in a ZIP archive so zip-bomb inflation counting is tested directly. */
export function lieAboutSize(archive: Uint8Array, claimed: number): Uint8Array {
  const copy = archive.slice();
  const view = new DataView(copy.buffer);
  for (let at = 0; at + 4 <= copy.length; at++) {
    const sig = view.getUint32(at, true);
    if (sig === 0x02014b50) view.setUint32(at + 24, claimed, true);
    if (sig === 0x04034b50) view.setUint32(at + 22, claimed, true);
  }
  return copy;
}

export function makeSampleBundle(options: MakeBundleOptions = {}): {
  bytes: Uint8Array;
  bundleId: string;
  files: Record<string, Uint8Array>;
  groundTruth: GroundTruth;
} {
  const bundleId = options.bundleId ?? SAMPLE_BUNDLE_ID;

  const sharedTraceLine = JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'feed-sync-service' } },
            { key: 'rootplant.bundle.id', value: { stringValue: bundleId } },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: SHARED_TRACE_ID,
                spanId: SHARED_SPAN_ID,
                name: 'bureau_feed_sync.run',
                startTimeUnixNano: '1700000000000000000',
                endTimeUnixNano: '1700000000025000000',
                status: { code: 1 },
                attributes: [
                  { key: 'gen_ai.tool.name', value: { stringValue: 'bureau_feed_sync' } },
                  { key: 'credit.cache_age_s', value: { intValue: '86400' } },
                ],
                events: [
                  {
                    name: 'cache.snapshot.written',
                    timeUnixNano: '1700000000010000000',
                    attributes: [{ key: 'records', value: { intValue: '42' } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const flow1Line = JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'credit-orchestrator' } },
            { key: 'rootplant.bundle.id', value: { stringValue: bundleId } },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: FLOW_1_TRACE_ID,
                spanId: FLOW_1_ROOT_SPAN,
                name: 'evaluate_application',
                startTimeUnixNano: '1700000001000000000',
                endTimeUnixNano: '1700000001080000000',
                status: { code: 1 },
                attributes: [{ key: 'gen_ai.agent.name', value: { stringValue: 'intake_agent' } }],
              },
              {
                traceId: FLOW_1_TRACE_ID,
                spanId: FLOW_1_READ_SPAN,
                parentSpanId: FLOW_1_ROOT_SPAN,
                name: 'read_bureau_profile',
                startTimeUnixNano: '1700000001010000000',
                endTimeUnixNano: '1700000001035000000',
                status: { code: 1 },
                links: [{ traceId: SHARED_TRACE_ID, spanId: SHARED_SPAN_ID }],
                attributes: [
                  { key: 'gen_ai.agent.name', value: { stringValue: 'kyc_agent' } },
                  { key: 'credit.score_band', value: { stringValue: 'stale_low' } },
                  ...(options.extraAttributeValue
                    ? [{ key: 'credit.raw_note', value: { stringValue: options.extraAttributeValue } }]
                    : []),
                ],
              },
              {
                traceId: FLOW_1_TRACE_ID,
                spanId: FLOW_1_DECOY_SPAN,
                parentSpanId: FLOW_1_ROOT_SPAN,
                name: 'audit_log_flush',
                startTimeUnixNano: '1700000001040000000',
                endTimeUnixNano: '1700000001055000000',
                status: { code: 2, message: 'transient audit queue retry' },
                attributes: [{ key: 'gen_ai.tool.name', value: { stringValue: 'audit_log_writer' } }],
              },
              {
                traceId: FLOW_1_TRACE_ID,
                spanId: FLOW_1_SYMPTOM_SPAN,
                parentSpanId: FLOW_1_ROOT_SPAN,
                name: 'decide_credit',
                startTimeUnixNano: '1700000001058000000',
                endTimeUnixNano: '1700000001078000000',
                status: { code: 1 },
                attributes: [
                  { key: 'gen_ai.agent.name', value: { stringValue: 'policy_agent' } },
                  { key: 'credit.decision', value: { stringValue: 'deny' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const flow2Line = JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'credit-orchestrator' } },
            { key: 'rootplant.bundle.id', value: { stringValue: bundleId } },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: FLOW_2_TRACE_ID,
                spanId: FLOW_2_ROOT_SPAN,
                name: 'evaluate_application',
                startTimeUnixNano: '1700000002000000000',
                endTimeUnixNano: '1700000002040000000',
                status: { code: 1 },
                attributes: [
                  { key: 'gen_ai.agent.name', value: { stringValue: 'policy_agent' } },
                  { key: 'credit.decision', value: { stringValue: 'approve' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const groundTruth: GroundTruth = {
    schema_version: '0.2',
    scenario_name: 'secret_canary_scenario_stale_cache',
    template: 'credit',
    seed: 31,
    fault_type: 'stale_cache',
    path_length: 2,
    target_outcome: 'policy_agent.credit.decision=deny',
    root_cause: {
      traceId: SHARED_TRACE_ID,
      spanId: SHARED_SPAN_ID,
      service: 'feed-sync-service',
      origin: 'tool:bureau_feed_sync',
      signal: { attributes: { 'credit.cache_age_s': 86400 } },
      event_name: 'cache.snapshot.written',
      timestamp_unix_nano: '1700000000000000000',
      description: 'SECRET_CANARY_CAUSE: Stale bureau feed snapshot served expired credit tiers.',
    },
    chain: [
      {
        hop: 1,
        step: 'read_bureau_profile',
        agent: 'kyc_agent',
        service: 'credit-orchestrator',
        cross_trace: true,
        traceId: FLOW_1_TRACE_ID,
        spanId: FLOW_1_READ_SPAN,
        mechanism: 'state',
        signal: { attributes: { 'credit.score_band': 'stale_low' } },
        explanation: 'SECRET_CANARY_HOP: kyc_agent read the expired snapshot from shared cache.',
      },
      {
        hop: 2,
        step: 'decide_credit',
        agent: 'policy_agent',
        service: 'credit-orchestrator',
        cross_trace: false,
        traceId: FLOW_1_TRACE_ID,
        spanId: FLOW_1_SYMPTOM_SPAN,
        mechanism: 'data',
        signal: { attributes: { 'credit.decision': 'deny' } },
        explanation: 'SECRET_CANARY_HOP_2: policy_agent denied credit based on stale score band.',
      },
    ],
    symptoms: [
      {
        traceId: FLOW_1_TRACE_ID,
        spanId: FLOW_1_SYMPTOM_SPAN,
        step: 'decide_credit',
        service: 'credit-orchestrator',
        signal: { attributes: { 'credit.decision': 'deny' } },
        observable: 'SECRET_CANARY_SYMPTOM: Unexpected credit denial spike on policy_agent.',
      },
    ],
    decoys: [
      {
        decoy_id: 'noisy_audit_writer',
        traceId: FLOW_1_TRACE_ID,
        spanId: FLOW_1_DECOY_SPAN,
        service: 'credit-orchestrator',
        description: 'Audit queue retry warning during evaluation window.',
        why_not_causal: 'SECRET_CANARY_DECOY: Audit writer runs asynchronously and never feeds policy_agent.',
      },
    ],
    affected_trace_ids: [FLOW_1_TRACE_ID],
    ...options.groundTruthOverride,
  };

  const scenarioYaml = `schema_version: "0.2"\ntemplate: credit\nseed: 31\nannotation_mode: blind\n`;
  const tracesText = `${sharedTraceLine}\n${flow1Line}\n${flow2Line}\n`;
  const gtText = `${JSON.stringify(groundTruth, null, 2)}\n`;

  const payloadFiles: Record<string, Uint8Array> = {
    'traces.otlp.json': textBytes(tracesText),
    'ground-truth.json': textBytes(gtText),
    'scenario.yaml': textBytes(scenarioYaml),
    'edge.yaml': textBytes('allow:\n  - credit.decision\n'),
    ...(options.extraFiles ?? {}),
  };

  const manifestFiles: Record<string, { sha256: string; bytes: number; format: string }> = {};
  for (const [name, data] of Object.entries(payloadFiles)) {
    manifestFiles[name] = {
      sha256: sha256Hex(data),
      bytes: data.length,
      format: name.endsWith('.yaml') ? 'yaml' : 'json',
    };
  }

  const manifest = {
    manifest_version: '0.3',
    rootplant_version: '2.2.1',
    generator_version: '2.2.1',
    bundle_name: `rootplant-credit-stale_cache-31-${bundleId}.zip`,
    bundle_id: bundleId,
    scenario_name: groundTruth.scenario_name,
    template: 'credit',
    organization: 'Nordic Credit Lab',
    seed: 31,
    semconv_version: '1.27.0',
    annotation_mode: 'blind',
    generated_at: '2026-12-14T00:00:00Z',
    counts: {
      flow_traces: 2,
      flow_spans: 5,
      shared_state_traces: 1,
      shared_state_spans: 1,
      traces_id: `otlp-${sha256Hex(payloadFiles['traces.otlp.json']!).slice(0, 12)}`,
    },
    files: manifestFiles,
  };

  const allFiles: Record<string, Uint8Array> = {
    'manifest.json': textBytes(`${JSON.stringify(manifest, null, 2)}\n`),
    ...payloadFiles,
    ...(options.unlistedFiles ?? {}),
  };

  return {
    bytes: makeZip(allFiles),
    bundleId,
    files: allFiles,
    groundTruth,
  };
}

export function makeLargeBundle(flowCount: number): Uint8Array {
  const bundleId = '999988887777';
  const lines: string[] = [];
  for (let i = 0; i < flowCount; i++) {
    const traceHex = (i + 1).toString(16).padStart(32, '0');
    const rootSpan = ((i + 1) * 2).toString(16).padStart(16, '0');
    const childSpan = ((i + 1) * 2 + 1).toString(16).padStart(16, '0');
    const baseNano = 1700000000000000000n + BigInt(i) * 1000000n;
    lines.push(
      JSON.stringify({
        resourceSpans: [
          {
            resource: { attributes: [{ key: 'service.name', value: { stringValue: 'logistics-router' } }] },
            scopeSpans: [
              {
                spans: [
                  {
                    traceId: traceHex,
                    spanId: rootSpan,
                    name: 'dispatch_order',
                    startTimeUnixNano: baseNano.toString(),
                    endTimeUnixNano: (baseNano + 500000n).toString(),
                    attributes: [{ key: 'gen_ai.agent.name', value: { stringValue: 'dispatch_agent' } }],
                  },
                  {
                    traceId: traceHex,
                    spanId: childSpan,
                    parentSpanId: rootSpan,
                    name: 'route_lookup',
                    startTimeUnixNano: (baseNano + 100000n).toString(),
                    endTimeUnixNano: (baseNano + 400000n).toString(),
                    attributes: [
                      { key: 'gen_ai.tool.name', value: { stringValue: 'route_cache' } },
                      { key: 'logistics.late', value: { stringValue: i % 3 === 0 ? 'true' : 'false' } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
  }

  const tracesBytes = textBytes(`${lines.join('\n')}\n`);
  const gt: GroundTruth = {
    schema_version: '0.2',
    scenario_name: 'logistics_large_scale',
    template: 'logistics',
    seed: 99,
    target_outcome: 'route_cache.logistics.late=true',
    root_cause: null,
    chain: [],
    symptoms: [],
    decoys: [],
    affected_trace_ids: [],
  };
  const gtBytes = textBytes(`${JSON.stringify(gt)}\n`);
  const scBytes = textBytes('schema_version: "0.2"\ntemplate: logistics\n');
  const manifest = {
    manifest_version: '0.3',
    bundle_id: bundleId,
    template: 'logistics',
    annotation_mode: 'blind',
    files: {
      'traces.otlp.json': { sha256: sha256Hex(tracesBytes), bytes: tracesBytes.length, format: 'json' },
      'ground-truth.json': { sha256: sha256Hex(gtBytes), bytes: gtBytes.length, format: 'json' },
      'scenario.yaml': { sha256: sha256Hex(scBytes), bytes: scBytes.length, format: 'yaml' },
    },
  };
  return makeZip({
    'manifest.json': textBytes(`${JSON.stringify(manifest)}\n`),
    'traces.otlp.json': tracesBytes,
    'ground-truth.json': gtBytes,
    'scenario.yaml': scBytes,
  });
}

export function makeSampleAnswer(
  bundleId = SAMPLE_BUNDLE_ID,
  overrides: Partial<ToolAnswer> = {},
): Uint8Array {
  const answer: ToolAnswer = {
    answer_version: '0.1',
    bundle_id: bundleId,
    target_outcome: 'policy_agent.credit.decision=deny',
    tool: { name: 'dowhy', version: '0.14.0' },
    adapter: { name: 'rootproof-python-adapter', version: '0.1.0' },
    status: 'found',
    suspects: [
      {
        component: 'tool:bureau_feed_sync',
        score: 0.7812,
        attribute: 'tool:bureau_feed_sync.credit.cache_age_s',
        span: { traceId: SHARED_TRACE_ID, spanId: SHARED_SPAN_ID },
        reason: 'Intrinsic causal influence 0.7812 on outcome variance.',
      },
      {
        component: 'agent:kyc_agent',
        score: 0.142,
        reason: 'Upstream reader of bureau profile.',
      },
    ],
    ...overrides,
  };
  return textBytes(`${JSON.stringify(answer, null, 2)}\n`);
}

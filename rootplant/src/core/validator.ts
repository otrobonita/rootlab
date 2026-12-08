/**
 * Standalone Rootplant Validator: Level 1 OTLP validity (L1-001..010) and
 * Level 2 compatibility profile v0.1 (L2-001..012) (RP-ARC-003, RP-VAL-001..003).
 *
 * Usable without the generator on in-memory bundles, ZIP archives, or hand-edited files.
 */

// Precompiled by scripts/compile-schemas.mjs: no code is built from strings at runtime (Content-Security-Policy)
import validateGroundTruthSchema from './generated/ground-truth-schema.validate.js';
import { extractBundleZip } from './bundle.ts';
import { sha256Hex, utf8Bytes } from './hash.ts';
import { parseScenarioYaml } from './scenario.ts';
import { getSemconvProfile } from './semconv.ts';
import { getTemplate, mustGetTemplate } from './templates.ts';
import type {
  AnnotationMode,
  Bundle,
  BundleManifest,
  ExportLogsServiceRequest,
  ExportMetricsServiceRequest,
  ExportTraceServiceRequest,
  GroundTruth,
  OtlpAnyValue,
  OtlpKeyValue,
  OtlpSpan,
  Scenario,
  SemconvVersion,
  SignalCarrier,
  TemplateDefinition,
  ValidationFinding,
  ValidationReport,
} from './types.ts';


const HEX32_RE = /^[0-9a-f]{32}$/;
const HEX16_RE = /^[0-9a-f]{16}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const ZERO32 = '0'.repeat(32);
const ZERO16 = '0'.repeat(16);
const NANO_RE = /^\d+$/;
const TOKEN_RE = /^[\w.:/@+\-=]{1,128}$/;
const EMAIL_PII_RE = /\w+@\w+\.\w+/;
// `rootplant.bundle.id` is the one key of Rootplant's own that a blind bundle carries: it names the bundle, not the fault (RP-OUT-010)
const BLIND_FORBIDDEN_KEY_RE = /^(rootplant\.(?!bundle\.id$)|ordinance\.causal\.)/;
const BLIND_FORBIDDEN_VALUES = new Set(['root_cause', 'planted_fault', 'decoy']);
// L2-007: the second token of a span name is the OTel operation
const SPAN_OPERATIONS = new Set(['invoke_agent', 'execute_tool', 'chat']);

const CONTENT_BLOCKLIST_PATTERNS: Array<{ re: RegExp; contentCapturable?: boolean }> = [
  { re: /^gen_ai\.prompt/, contentCapturable: true },
  { re: /^gen_ai\.completion/, contentCapturable: true },
  { re: /^gen_ai\.(input|output)\.messages$/, contentCapturable: true },
  { re: /^gen_ai\.system_instructions$/ },
  { re: /^gen_ai\.tool\.call\.(arguments|result)$/ },
  { re: /^gen_ai\.tool\.description$/ },
  { re: /^db\.(statement|query\.text|query\.parameter\.)/ },
  { re: /^http\.(request|response)\.body$/ },
  { re: /^url\.(full|query)$/ },
  { re: /^(user|enduser)\./ },
  { re: /^exception\.(message|stacktrace)$/ },
];

const KNOWN_ENTITY_ID_KEYS = new Set([
  'loan.application_id',
  'freight.shipment_id',
  'order.medication_order_id',
  'ordinance.unit.id',
  'ordinance.input.id',
]);

export interface ValidateOptions {
  contentCaptureAllowed?: boolean;
  annotationModeOverride?: AnnotationMode;
  ordinanceProfileOverride?: boolean;
  semconvVersionOverride?: SemconvVersion;
}

interface IndexedSpan {
  span: OtlpSpan;
  lineIdx: number;
  rsIdx: number;
  ssIdx: number;
  spanIdx: number;
  pointer: string;
  attrMap: Map<string, unknown>;
}

function extractPrimitiveValue(v: OtlpAnyValue | undefined): unknown {
  if (!v) return undefined;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.boolValue !== undefined) return v.boolValue;
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.intValue !== undefined) return Number(v.intValue);
  if (v.arrayValue?.values) {
    return v.arrayValue.values.map((item) => extractPrimitiveValue(item));
  }
  return undefined;
}

function collectStringsFromAnyValue(v: OtlpAnyValue | undefined): string[] {
  if (!v) return [];
  if (typeof v.stringValue === 'string') return [v.stringValue];
  if (v.arrayValue?.values) {
    return v.arrayValue.values.flatMap((x) => collectStringsFromAnyValue(x));
  }
  return [];
}

function collectEntityIdKeys(template?: TemplateDefinition): Set<string> {
  const keys = new Set(KNOWN_ENTITY_ID_KEYS);
  if (!template) return keys;
  for (const [k, spec] of Object.entries(template.flow.root.attributes)) {
    if (spec === 'hex64') keys.add(k);
  }
  for (const step of template.flow.steps) {
    for (const [k, spec] of Object.entries(step.attributes)) {
      if (spec === 'hex64') keys.add(k);
    }
  }
  return keys;
}

export function validateBundle(bundle: Bundle, options: ValidateOptions = {}): ValidationReport {
  return validateBundleFiles(bundle.files, options);
}

export function validateZipBytes(
  zipBytes: Uint8Array,
  options: ValidateOptions = {},
): ValidationReport {
  let files: Record<string, string>;
  try {
    files = extractBundleZip(zipBytes);
  } catch (err) {
    const finding: ValidationFinding = {
      ruleId: 'L1-001',
      profile: 'L1',
      profileVersion: '1.0',
      severity: 'error',
      location: { file: 'bundle.zip', pointer: '/' },
      message: `Failed to unpack ZIP archive: ${err instanceof Error ? err.message : String(err)}`,
    };
    return summarizeFindings([finding]);
  }
  return validateBundleFiles(files, options);
}

export function validateBundleFiles(
  files: Record<string, string>,
  options: ValidateOptions = {},
): ValidationReport {
  const findings: ValidationFinding[] = [];

  const pushL1 = (
    ruleId: string,
    severity: 'error' | 'warning',
    file: string,
    pointer: string,
    message: string,
  ) => {
    findings.push({
      ruleId,
      profile: 'L1',
      profileVersion: '1.0',
      severity,
      location: { file, pointer },
      message,
    });
  };

  const pushL2 = (
    ruleId: string,
    severity: 'error' | 'warning',
    file: string,
    pointer: string,
    message: string,
  ) => {
    findings.push({
      ruleId,
      profile: 'L2',
      profileVersion: '0.1',
      severity,
      location: { file, pointer },
      message,
    });
  };

  // -------------------------------------------------------------------------
  // Parse optional scenario.yaml & manifest.json
  // -------------------------------------------------------------------------
  let scenario: Scenario | null = null;
  if (files['scenario.yaml'] !== undefined) {
    const parsed = parseScenarioYaml(files['scenario.yaml']);
    findings.push(...parsed.findings);
    scenario = parsed.scenario;
  }

  let manifest: BundleManifest | null = null;
  if (files['manifest.json'] !== undefined) {
    try {
      manifest = JSON.parse(files['manifest.json']) as BundleManifest;
    } catch (err) {
      pushL1(
        'L1-010',
        'error',
        'manifest.json',
        '/',
        `manifest.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // L1-010: Manifest SHA-256 and byte counts
  if (manifest && manifest.files && typeof manifest.files === 'object') {
    for (const [fileName, content] of Object.entries(files)) {
      if (fileName === 'manifest.json') continue;
      const entry = manifest.files[fileName];
      if (!entry) {
        pushL1(
          'L1-010',
          'error',
          'manifest.json',
          `/files/${fileName}`,
          `Bundle file "${fileName}" is missing from manifest.json.`,
        );
        continue;
      }
      const actualBytes = utf8Bytes(content);
      const actualSha = sha256Hex(actualBytes);
      if (entry.bytes !== actualBytes.length) {
        pushL1(
          'L1-010',
          'error',
          'manifest.json',
          `/files/${fileName}/bytes`,
          `Byte length mismatch for "${fileName}": manifest says ${entry.bytes}, actual is ${actualBytes.length}.`,
        );
      }
      if (entry.sha256 !== actualSha) {
        pushL1(
          'L1-010',
          'error',
          'manifest.json',
          `/files/${fileName}/sha256`,
          `SHA-256 mismatch for "${fileName}": manifest says ${entry.sha256}, actual is ${actualSha}.`,
        );
      }
    }
    for (const listedFile of Object.keys(manifest.files)) {
      if (files[listedFile] === undefined) {
        pushL1(
          'L1-010',
          'error',
          'manifest.json',
          `/files/${listedFile}`,
          `Manifest lists "${listedFile}", which is absent from the bundle.`,
        );
      }
    }
  }

  // Parse optional ground-truth.json
  let groundTruth: GroundTruth | null = null;
  if (files['ground-truth.json'] !== undefined) {
    try {
      const gtRaw = JSON.parse(files['ground-truth.json']) as unknown;
      const gtValid = validateGroundTruthSchema(gtRaw);
      if (!gtValid && validateGroundTruthSchema.errors) {
        for (const err of validateGroundTruthSchema.errors) {
          pushL2(
            'L2-001',
            'error',
            'ground-truth.json',
            err.instancePath || '/',
            `${err.instancePath || 'root'}: ${err.message ?? 'ground-truth schema error'}`,
          );
        }
      } else {
        groundTruth = gtRaw as GroundTruth;
      }
    } catch (err) {
      pushL2(
        'L2-001',
        'error',
        'ground-truth.json',
        '/',
        `ground-truth.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const templateId = scenario?.template ?? groundTruth?.template ?? manifest?.template;
  const template = templateId ? getTemplate(templateId) : undefined;
  const entityIdKeys = collectEntityIdKeys(template);
  const declaredTools = template ? new Set(template.tools.map((t) => t.id)) : null;
  const syncToolIds = template
    ? new Set(template.sync_flows.map((sf) => sf.id))
    : new Set([
        'bureau_feed_sync',
        'sanctions_list_sync',
        'score_model_release',
        'policy_config_deploy',
        'corridor_feed_sync',
        'customs_list_sync',
        'eta_model_release',
        'sla_config_deploy',
      ]);

  const annotationMode: AnnotationMode =
    options.annotationModeOverride ??
    scenario?.annotation_mode ??
    manifest?.annotation_mode ??
    'blind';
  const ordinanceProfile: boolean =
    options.ordinanceProfileOverride ??
    scenario?.ordinance_profile ??
    manifest?.ordinance_profile ??
    true;
  const semconvVer: SemconvVersion =
    options.semconvVersionOverride ??
    scenario?.semconv_version ??
    manifest?.semconv_version ??
    '1.37.0';
  const semconv = getSemconvProfile(semconvVer);

  // -------------------------------------------------------------------------
  // Validate traces.otlp.json (L1-001..008, L2-004..012)
  // -------------------------------------------------------------------------
  const spanIndex = new Map<string, IndexedSpan>(); // "${traceId}:${spanId}"
  const globalSpanIds = new Set<string>();
  const spansByTrace = new Map<string, IndexedSpan[]>();
  const syncTraceIds = new Set<string>();

  const tracesContent = files['traces.otlp.json'];
  if (tracesContent !== undefined) {
    // L2-006: Uncompressed size <= 50 MB
    const traceBytesLen = utf8Bytes(tracesContent).length;
    if (traceBytesLen > 50 * 1024 * 1024) {
      pushL2(
        'L2-006',
        'error',
        'traces.otlp.json',
        '/',
        `traces.otlp.json exceeds 50 MB uncompressed limit (${traceBytesLen} bytes).`,
      );
    }

    const rawLines = tracesContent.split(/\r?\n/);
    const nonEmptyLines = rawLines.filter((l) => l.length > 0);
    if (nonEmptyLines.length === 0) {
      pushL1('L1-001', 'error', 'traces.otlp.json', '/', 'traces.otlp.json is empty.');
    }

    nonEmptyLines.forEach((line, lineIdx) => {
      const linePtr = `/line/${lineIdx}`;
      let parsed: ExportTraceServiceRequest;
      try {
        parsed = JSON.parse(line) as ExportTraceServiceRequest;
      } catch (err) {
        pushL1(
          'L1-001',
          'error',
          'traces.otlp.json',
          linePtr,
          `Line ${lineIdx + 1} is not a valid single-line JSON object (RP-GEN-010): ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }

      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.resourceSpans) || parsed.resourceSpans.length === 0) {
        pushL1(
          'L1-001',
          'error',
          'traces.otlp.json',
          linePtr,
          `Line ${lineIdx + 1} is not a valid ExportTraceServiceRequest (missing non-empty resourceSpans).`,
        );
        return;
      }

      const traceIdsOnLine = new Set<string>();

      parsed.resourceSpans.forEach((rs, rsIdx) => {
        const rsPtr = `${linePtr}/resourceSpans/${rsIdx}`;
        const resAttrs = rs?.resource?.attributes ?? [];
        const resMap = new Map<string, unknown>();
        resAttrs.forEach((kv, aIdx) => {
          resMap.set(kv.key, extractPrimitiveValue(kv.value));
          checkAttributeRules(kv, 'traces.otlp.json', `${rsPtr}/resource/attributes/${aIdx}`, true);
        });

        // L1-007: Required resource attributes
        for (const reqKey of ['service.name', 'service.version', 'deployment.environment.name']) {
          const val = resMap.get(reqKey);
          if (typeof val !== 'string' || val.length === 0) {
            pushL1(
              'L1-007',
              'error',
              'traces.otlp.json',
              `${rsPtr}/resource/attributes`,
              `Missing required resource attribute "${reqKey}".`,
            );
          }
        }

        const scopeSpans = rs?.scopeSpans;
        if (!Array.isArray(scopeSpans) || scopeSpans.length === 0) {
          pushL1(
            'L1-001',
            'error',
            'traces.otlp.json',
            rsPtr,
            'resourceSpans entry has no scopeSpans.',
          );
          return;
        }

        scopeSpans.forEach((ss, ssIdx) => {
          const spans = ss?.spans;
          if (!Array.isArray(spans) || spans.length === 0) {
            pushL1(
              'L1-001',
              'error',
              'traces.otlp.json',
              `${rsPtr}/scopeSpans/${ssIdx}`,
              'scopeSpans entry has no spans.',
            );
            return;
          }

          spans.forEach((span, spanIdx) => {
            const sPtr = `${rsPtr}/scopeSpans/${ssIdx}/spans/${spanIdx}`;

            // L1-002: traceId & spanId format, non-zero, unique
            if (typeof span.traceId !== 'string' || !HEX32_RE.test(span.traceId) || span.traceId === ZERO32) {
              pushL1(
                'L1-002',
                'error',
                'traces.otlp.json',
                `${sPtr}/traceId`,
                `Invalid or all-zero traceId "${String(span.traceId)}" (must be 32 lowercase hex chars).`,
              );
            } else {
              traceIdsOnLine.add(span.traceId);
            }

            if (typeof span.spanId !== 'string' || !HEX16_RE.test(span.spanId) || span.spanId === ZERO16) {
              pushL1(
                'L1-002',
                'error',
                'traces.otlp.json',
                `${sPtr}/spanId`,
                `Invalid or all-zero spanId "${String(span.spanId)}" (must be 16 lowercase hex chars).`,
              );
            } else if (globalSpanIds.has(span.spanId)) {
              pushL1(
                'L1-002',
                'error',
                'traces.otlp.json',
                `${sPtr}/spanId`,
                `Duplicate spanId "${span.spanId}" across bundle.`,
              );
            } else {
              globalSpanIds.add(span.spanId);
            }

            if (span.parentSpanId !== undefined && span.parentSpanId !== '') {
              if (!HEX16_RE.test(span.parentSpanId) || span.parentSpanId === ZERO16) {
                pushL1(
                  'L1-002',
                  'error',
                  'traces.otlp.json',
                  `${sPtr}/parentSpanId`,
                  `Invalid or all-zero parentSpanId "${span.parentSpanId}".`,
                );
              }
            }

            // L1-005: Timestamps format & start <= end
            if (
              typeof span.startTimeUnixNano !== 'string' ||
              !NANO_RE.test(span.startTimeUnixNano) ||
              typeof span.endTimeUnixNano !== 'string' ||
              !NANO_RE.test(span.endTimeUnixNano)
            ) {
              pushL1(
                'L1-005',
                'error',
                'traces.otlp.json',
                sPtr,
                'startTimeUnixNano and endTimeUnixNano must be decimal integer strings.',
              );
            } else if (BigInt(span.startTimeUnixNano) > BigInt(span.endTimeUnixNano)) {
              pushL1(
                'L1-005',
                'error',
                'traces.otlp.json',
                sPtr,
                `Span startTimeUnixNano (${span.startTimeUnixNano}) > endTimeUnixNano (${span.endTimeUnixNano}).`,
              );
            }

            // L2-007: Span name grammar (<= 2 whitespace-separated tokens, tool declared in template)
            const nameTokens = typeof span.name === 'string' ? span.name.trim().split(/\s+/) : [];
            if (
              typeof span.name !== 'string' ||
              span.name.trim() !== span.name ||
              span.name.includes('  ') ||
              nameTokens.length < 1 ||
              nameTokens.length > 2
            ) {
              pushL2(
                'L2-007',
                'error',
                'traces.otlp.json',
                `${sPtr}/name`,
                `Span name "${String(span.name)}" must have 1 or 2 single-space-separated tokens.`,
              );
            } else if (nameTokens.length === 2 && !SPAN_OPERATIONS.has(nameTokens[1])) {
              pushL2(
                'L2-007',
                'error',
                'traces.otlp.json',
                `${sPtr}/name`,
                `Span name "${span.name}" must end with an operation: invoke_agent, execute_tool or chat.`,
              );
            } else if (nameTokens[1] === 'execute_tool') {
              // Step-first grammar: the first token is the step ID (the tool for execute_tool)
              if (syncToolIds.has(nameTokens[0])) {
                syncTraceIds.add(span.traceId);
              }
              if (declaredTools && !declaredTools.has(nameTokens[0])) {
                pushL2(
                  'L2-007',
                  'error',
                  'traces.otlp.json',
                  `${sPtr}/name`,
                  `Tool "${nameTokens[0]}" in span "${span.name}" is not declared in template "${template?.id}".`,
                );
              }
            }

            // L2-008: status.message must never be set
            if (span.status?.message && span.status.message.length > 0) {
              pushL2(
                'L2-008',
                'error',
                'traces.otlp.json',
                `${sPtr}/status/message`,
                'status.message must never be set (content-free privacy rule L2-008).',
              );
            }

            // Span attributes
            const attrMap = new Map<string, unknown>();
            (span.attributes ?? []).forEach((kv, aIdx) => {
              attrMap.set(kv.key, extractPrimitiveValue(kv.value));
              checkAttributeRules(kv, 'traces.otlp.json', `${sPtr}/attributes/${aIdx}`, false);
            });

            // L1-008: GenAI semantic conventions check
            for (const forbidden of semconv.forbiddenKeys) {
              if (attrMap.has(forbidden)) {
                pushL1(
                  'L1-008',
                  'error',
                  'traces.otlp.json',
                  `${sPtr}/attributes`,
                  `Deprecated attribute "${forbidden}" is forbidden in semconv ${semconvVer}.`,
                );
              }
            }
            const opName = attrMap.get(semconv.keys.operationName);
            if (opName === 'invoke_agent' || opName === 'chat' || opName === 'execute_tool') {
              const reqKeys = semconv.requiredByOperation[opName];
              for (const rk of reqKeys) {
                if (!attrMap.has(rk)) {
                  pushL1(
                    'L1-008',
                    'error',
                    'traces.otlp.json',
                    `${sPtr}/attributes`,
                    `Span "${span.name}" (${opName}) is missing required semconv ${semconvVer} attribute "${rk}".`,
                  );
                }
              }
              if (nameTokens[nameTokens.length - 1] !== opName) {
                pushL1(
                  'L1-008',
                  'error',
                  'traces.otlp.json',
                  `${sPtr}/name`,
                  `Span name "${span.name}" does not end with gen_ai.operation.name "${opName}".`,
                );
              }
              // L2-011: ordinance.agent.id on every agent, tool, and chat span when ordinance_profile === true
              if (ordinanceProfile && typeof attrMap.get('ordinance.agent.id') !== 'string') {
                pushL2(
                  'L2-011',
                  'error',
                  'traces.otlp.json',
                  `${sPtr}/attributes`,
                  `Span "${span.name}" must carry "ordinance.agent.id" when ordinance_profile is true.`,
                );
              }
            }

            // Span events check (L2-004, L2-008, L2-009, L2-012)
            (span.events ?? []).forEach((ev, evIdx) => {
              const evPtr = `${sPtr}/events/${evIdx}`;
              if (annotationMode === 'blind' && ev.name === 'rootplant.fault') {
                pushL2(
                  'L2-004',
                  'error',
                  'traces.otlp.json',
                  `${evPtr}/name`,
                  'Blind mode telemetry leaked event name "rootplant.fault".',
                );
              }
              if (annotationMode === 'blind' && BLIND_FORBIDDEN_VALUES.has(ev.name)) {
                pushL2(
                  'L2-004',
                  'error',
                  'traces.otlp.json',
                  `${evPtr}/name`,
                  `Blind mode telemetry leaked event name "${ev.name}".`,
                );
              }
              (ev.attributes ?? []).forEach((kv, aIdx) => {
                checkAttributeRules(kv, 'traces.otlp.json', `${evPtr}/attributes/${aIdx}`, false);
              });
            });

            // Span link attributes check
            (span.links ?? []).forEach((lnk, lIdx) => {
              (lnk.attributes ?? []).forEach((kv, aIdx) => {
                checkAttributeRules(
                  kv,
                  'traces.otlp.json',
                  `${sPtr}/links/${lIdx}/attributes/${aIdx}`,
                  false,
                );
              });
            });

            const indexed: IndexedSpan = {
              span,
              lineIdx,
              rsIdx,
              ssIdx,
              spanIdx,
              pointer: sPtr,
              attrMap,
            };
            spanIndex.set(`${span.traceId}:${span.spanId}`, indexed);
            let tList = spansByTrace.get(span.traceId);
            if (!tList) {
              tList = [];
              spansByTrace.set(span.traceId, tList);
            }
            tList.push(indexed);
          });
        });
      });

      if (traceIdsOnLine.size > 1) {
        pushL1(
          'L1-001',
          'error',
          'traces.otlp.json',
          linePtr,
          `JSONL line ${lineIdx + 1} mixes multiple traceIds (${Array.from(traceIdsOnLine).join(', ')}); RP-GEN-010 requires one trace per line.`,
        );
      }
    });

    // Cross-span L1 checks: L1-003 (parentSpanId), L1-004 (links), L1-005 (parent timing), L1-006 (flow span bounds), L2-011 root attrs
    const spanRange = mustGetTemplate(scenario?.template ?? 'credit').span_range;
    const minBounds = scenario?.spans_per_trace.min ?? spanRange.min;
    const maxBounds = scenario?.spans_per_trace.max ?? spanRange.max;
    let flowTraceCounter = 0;

    for (const [traceId, traceSpans] of spansByTrace.entries()) {
      const isSync = syncTraceIds.has(traceId);
      const localMap = new Map(traceSpans.map((ts) => [ts.span.spanId, ts]));

      if (!isSync) {
        flowTraceCounter += 1;
        // L1-006: Spans per flow trace within scenario bounds. With retries (RP-GEN-072), each tool call that was tried
        // again adds one span, an error that timed out; those are counted apart.
        const retries = scenario?.realism?.retries
          ? traceSpans.filter((ts) => ts.span.status.code === 2 && ts.attrMap.get('error.type') === 'timeout').length
          : 0;
        if (traceSpans.length < minBounds || traceSpans.length - retries > maxBounds) {
          pushL1(
            'L1-006',
            'error',
            'traces.otlp.json',
            traceSpans[0].pointer,
            `Flow trace "${traceId}" has ${traceSpans.length} spans, outside scenario bounds [${minBounds}, ${maxBounds}].`,
          );
        }

        // L2-011: Flow trace root span carries ordinance.unit.id, ordinance.input.id, ordinance.record.complete
        if (ordinanceProfile) {
          const roots = traceSpans.filter((ts) => !ts.span.parentSpanId);
          for (const r of roots) {
            for (const reqRootKey of ['ordinance.unit.id', 'ordinance.input.id', 'ordinance.record.complete']) {
              if (!r.attrMap.has(reqRootKey)) {
                pushL2(
                  'L2-011',
                  'error',
                  'traces.otlp.json',
                  `${r.pointer}/attributes`,
                  `Flow trace root span "${r.span.spanId}" is missing "${reqRootKey}" when ordinance_profile is true.`,
                );
              }
            }
          }
        }
      }

      for (const ts of traceSpans) {
        const { span, pointer } = ts;
        if (span.parentSpanId && span.parentSpanId !== '') {
          const parent = localMap.get(span.parentSpanId);
          if (!parent) {
            pushL1(
              'L1-003',
              'error',
              'traces.otlp.json',
              `${pointer}/parentSpanId`,
              `parentSpanId "${span.parentSpanId}" does not resolve to any span within trace "${traceId}".`,
            );
          } else if (span.spanId === span.parentSpanId) {
            pushL1(
              'L1-003',
              'error',
              'traces.otlp.json',
              `${pointer}/parentSpanId`,
              `Span "${span.spanId}" cannot be its own parent.`,
            );
          } else if (
            span.kind !== 5 &&
            NANO_RE.test(span.startTimeUnixNano) &&
            NANO_RE.test(span.endTimeUnixNano) &&
            NANO_RE.test(parent.span.startTimeUnixNano) &&
            NANO_RE.test(parent.span.endTimeUnixNano)
          ) {
            // L1-005 / RP-GEN-014: Child within parent [start, end], except CONSUMER (kind 5)
            const cStart = BigInt(span.startTimeUnixNano);
            const cEnd = BigInt(span.endTimeUnixNano);
            const pStart = BigInt(parent.span.startTimeUnixNano);
            const pEnd = BigInt(parent.span.endTimeUnixNano);
            if (cStart < pStart || cEnd > pEnd) {
              pushL1(
                'L1-005',
                'error',
                'traces.otlp.json',
                pointer,
                `Child span "${span.spanId}" [${cStart}, ${cEnd}] falls outside parent "${parent.span.spanId}" [${pStart}, ${pEnd}].`,
              );
            }
          }
        }

        // L1-004: Every Span.Link resolves to a span in the bundle
        (span.links ?? []).forEach((lnk, lIdx) => {
          const targetKey = `${lnk.traceId}:${lnk.spanId}`;
          if (!spanIndex.has(targetKey)) {
            pushL1(
              'L1-004',
              'error',
              'traces.otlp.json',
              `${pointer}/links/${lIdx}`,
              `Dangling Span.Link to (${lnk.traceId}, ${lnk.spanId}): target span does not exist in bundle.`,
            );
          }
        });
      }
    }

    // L2-006 warnings on flow trace count
    if (flowTraceCounter > 4000) {
      pushL2(
        'L2-006',
        'warning',
        'traces.otlp.json',
        '/',
        `Bundle has ${flowTraceCounter} flow traces (> 4000), approaching the 50 MB ingestion limit.`,
      );
    }
    if (annotationMode === 'blind' && flowTraceCounter > 0 && flowTraceCounter < 60) {
      pushL2(
        'L2-006',
        'warning',
        'traces.otlp.json',
        '/',
        `Bundle has ${flowTraceCounter} flow traces (< 60) in blind mode; statistical causal discovery typically requires >= 60 traces.`,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Validate logs.otlp.json (L1-001, L1-007, L1-009, L2-004, L2-006, L2-008..012)
  // -------------------------------------------------------------------------
  if (files['logs.otlp.json'] !== undefined) {
    const logsContent = files['logs.otlp.json'];
    const logBytesLen = utf8Bytes(logsContent).length;
    if (logBytesLen > 50 * 1024 * 1024) {
      pushL2(
        'L2-006',
        'error',
        'logs.otlp.json',
        '/',
        `logs.otlp.json exceeds 50 MB uncompressed limit (${logBytesLen} bytes).`,
      );
    }

    const lines = logsContent.split(/\r?\n/).filter((l) => l.length > 0);
    if (lines.length === 0) {
      pushL1('L1-001', 'error', 'logs.otlp.json', '/', 'logs.otlp.json is empty.');
    }
    lines.forEach((line, lineIdx) => {
      const lPtr = `/line/${lineIdx}`;
      let parsed: ExportLogsServiceRequest;
      try {
        parsed = JSON.parse(line) as ExportLogsServiceRequest;
      } catch (err) {
        pushL1(
          'L1-001',
          'error',
          'logs.otlp.json',
          lPtr,
          `Line ${lineIdx + 1} is not valid single-line JSON: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
      if (!parsed || !Array.isArray(parsed.resourceLogs) || parsed.resourceLogs.length === 0) {
        pushL1(
          'L1-001',
          'error',
          'logs.otlp.json',
          lPtr,
          `Line ${lineIdx + 1} is not a valid ExportLogsServiceRequest.`,
        );
        return;
      }
      parsed.resourceLogs.forEach((rl, rlIdx) => {
        const resMap = new Map<string, unknown>();
        (rl.resource?.attributes ?? []).forEach((kv, aIdx) => {
          resMap.set(kv.key, extractPrimitiveValue(kv.value));
          checkAttributeRules(kv, 'logs.otlp.json', `${lPtr}/resourceLogs/${rlIdx}/resource/attributes/${aIdx}`, true);
        });
        for (const reqKey of ['service.name', 'service.version', 'deployment.environment.name']) {
          if (typeof resMap.get(reqKey) !== 'string') {
            pushL1(
              'L1-007',
              'error',
              'logs.otlp.json',
              `${lPtr}/resourceLogs/${rlIdx}/resource`,
              `Missing required resource attribute "${reqKey}".`,
            );
          }
        }
        (rl.scopeLogs ?? []).forEach((sl, slIdx) => {
          (sl.logRecords ?? []).forEach((rec, rIdx) => {
            const rPtr = `${lPtr}/resourceLogs/${rlIdx}/scopeLogs/${slIdx}/logRecords/${rIdx}`;
            if (tracesContent !== undefined) {
              const key = `${rec.traceId}:${rec.spanId}`;
              if (!rec.traceId || !rec.spanId || !spanIndex.has(key)) {
                pushL1(
                  'L1-009',
                  'error',
                  'logs.otlp.json',
                  rPtr,
                  `Log correlation (${rec.traceId}, ${rec.spanId}) does not resolve to any span in traces.otlp.json.`,
                );
              }
            }
            if (typeof rec.body?.stringValue === 'string') {
              if (annotationMode === 'blind' && BLIND_FORBIDDEN_VALUES.has(rec.body.stringValue)) {
                pushL2(
                  'L2-004',
                  'error',
                  'logs.otlp.json',
                  `${rPtr}/body`,
                  `Blind mode log body leaked "${rec.body.stringValue}".`,
                );
              }
            }
            (rec.attributes ?? []).forEach((kv, aIdx) => {
              checkAttributeRules(kv, 'logs.otlp.json', `${rPtr}/attributes/${aIdx}`, false);
            });
          });
        });
      });
    });
  }

  // -------------------------------------------------------------------------
  // Validate metrics.otlp.json (L1-001, L1-007, L1-009, L2-006)
  // -------------------------------------------------------------------------
  if (files['metrics.otlp.json'] !== undefined) {
    const metricsContent = files['metrics.otlp.json'];
    const mBytesLen = utf8Bytes(metricsContent).length;
    if (mBytesLen > 50 * 1024 * 1024) {
      pushL2(
        'L2-006',
        'error',
        'metrics.otlp.json',
        '/',
        `metrics.otlp.json exceeds 50 MB uncompressed limit (${mBytesLen} bytes).`,
      );
    }
    const lines = metricsContent.split(/\r?\n/).filter((l) => l.length > 0);
    if (lines.length === 0) {
      pushL1('L1-001', 'error', 'metrics.otlp.json', '/', 'metrics.otlp.json is empty.');
    }
    lines.forEach((line, lineIdx) => {
      const lPtr = `/line/${lineIdx}`;
      let parsed: ExportMetricsServiceRequest;
      try {
        parsed = JSON.parse(line) as ExportMetricsServiceRequest;
      } catch (err) {
        pushL1(
          'L1-001',
          'error',
          'metrics.otlp.json',
          lPtr,
          `Line ${lineIdx + 1} is not valid single-line JSON: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
      if (!parsed || !Array.isArray(parsed.resourceMetrics) || parsed.resourceMetrics.length === 0) {
        pushL1(
          'L1-001',
          'error',
          'metrics.otlp.json',
          lPtr,
          `Line ${lineIdx + 1} is not a valid ExportMetricsServiceRequest.`,
        );
        return;
      }
      parsed.resourceMetrics.forEach((rm, rmIdx) => {
        const resMap = new Map<string, unknown>();
        (rm.resource?.attributes ?? []).forEach((kv, aIdx) => {
          resMap.set(kv.key, extractPrimitiveValue(kv.value));
          checkAttributeRules(kv, 'metrics.otlp.json', `${lPtr}/resourceMetrics/${rmIdx}/resource/attributes/${aIdx}`, true);
        });
        for (const reqKey of ['service.name', 'service.version', 'deployment.environment.name']) {
          if (typeof resMap.get(reqKey) !== 'string') {
            pushL1(
              'L1-007',
              'error',
              'metrics.otlp.json',
              `${lPtr}/resourceMetrics/${rmIdx}/resource`,
              `Missing required resource attribute "${reqKey}".`,
            );
          }
        }
        (rm.scopeMetrics ?? []).forEach((sm, smIdx) => {
          (sm.metrics ?? []).forEach((m, mIdx) => {
            (m.histogram?.dataPoints ?? []).forEach((dp, dpIdx) => {
              const dpPtr = `${lPtr}/resourceMetrics/${rmIdx}/scopeMetrics/${smIdx}/metrics/${mIdx}/histogram/dataPoints/${dpIdx}`;
              (dp.attributes ?? []).forEach((kv, aIdx) => {
                checkAttributeRules(kv, 'metrics.otlp.json', `${dpPtr}/attributes/${aIdx}`, false);
              });
              (dp.exemplars ?? []).forEach((ex, exIdx) => {
                if (tracesContent !== undefined) {
                  const key = `${ex.traceId}:${ex.spanId}`;
                  if (!ex.traceId || !ex.spanId || !spanIndex.has(key)) {
                    pushL1(
                      'L1-009',
                      'error',
                      'metrics.otlp.json',
                      `${dpPtr}/exemplars/${exIdx}`,
                      `Metric exemplar (${ex.traceId}, ${ex.spanId}) does not resolve to any span in traces.otlp.json.`,
                    );
                  }
                }
              });
            });
          });
        });
      });
    });
  }

  // -------------------------------------------------------------------------
  // Cross-check ground-truth.json against traces.otlp.json (L2-002..005, AC #14..15)
  // -------------------------------------------------------------------------
  if (groundTruth && tracesContent !== undefined) {
    const affectedSet = new Set(groundTruth.affected_trace_ids);

    // L2-002: Referential integrity
    const verifyRef = (traceId: string, spanId: string, ptr: string): IndexedSpan | undefined => {
      const found = spanIndex.get(`${traceId}:${spanId}`);
      if (!found) {
        pushL2(
          'L2-002',
          'error',
          'ground-truth.json',
          ptr,
          `Ground-truth span (${traceId}, ${spanId}) does not exist in traces.otlp.json.`,
        );
      }
      return found;
    };

    const rootCause = groundTruth.root_cause;
    const rootSpanEntry = rootCause ? verifyRef(rootCause.traceId, rootCause.spanId, '/root_cause') : undefined;
    groundTruth.chain.forEach((h, idx) => {
      verifyRef(h.traceId, h.spanId, `/chain/${idx}`);
    });
    groundTruth.symptoms.forEach((s, idx) => {
      verifyRef(s.traceId, s.spanId, `/symptoms/${idx}`);
      if (!affectedSet.has(s.traceId)) {
        pushL2(
          'L2-002',
          'error',
          'ground-truth.json',
          `/symptoms/${idx}/traceId`,
          `Symptom traceId "${s.traceId}" is not listed in affected_trace_ids.`,
        );
      }
    });
    groundTruth.decoys.forEach((d, idx) => {
      verifyRef(d.traceId, d.spanId, `/decoys/${idx}`);
    });
    (groundTruth.affected_traces ?? []).forEach((at, idx) => {
      verifyRef(at.traceId, at.origin_span_id, `/affected_traces/${idx}/origin_span_id`);
      verifyRef(at.traceId, at.symptom_span_id, `/affected_traces/${idx}/symptom_span_id`);
      at.hop_span_ids.forEach((hid, hIdx) => {
        verifyRef(at.traceId, hid, `/affected_traces/${idx}/hop_span_ids/${hIdx}`);
      });
    });

    // L2-003a: Hop numbers run 1..path_length without gaps
    const expectedHops = groundTruth.path_length ?? scenario?.path_length ?? groundTruth.chain.length;
    if (rootCause && groundTruth.chain.length !== expectedHops) {
      pushL2(
        'L2-003',
        'error',
        'ground-truth.json',
        '/chain',
        `Chain has ${groundTruth.chain.length} hops, expected path_length=${expectedHops}.`,
      );
    }
    groundTruth.chain.forEach((h, idx) => {
      if (h.hop !== idx + 1) {
        pushL2(
          'L2-003',
          'error',
          'ground-truth.json',
          `/chain/${idx}/hop`,
          `Hop index must be contiguous (expected ${idx + 1}, got ${h.hop}).`,
        );
      }
    });

    // L2-003b: Verify structured signal carriers WITHOUT consulting span.events[] (AC #15). With real-world noise (RP-GEN-075)
    // a signal attribute may have been left out, and a retried call is shorter than the call it repeats: then it is a warning.
    const absentSeverity = scenario?.realism?.dropped_attributes ? 'warning' : 'error';
    const durationSeverity = scenario?.realism?.retries ? 'warning' : 'error';
    const verifySignalCarrier = (
      carrier: SignalCarrier | undefined,
      entry: IndexedSpan | undefined,
      ptr: string,
    ) => {
      if (!carrier || !entry) return;
      if (carrier.attributes) {
        for (const [k, expectedVal] of Object.entries(carrier.attributes)) {
          const actualVal = entry.attrMap.get(k);
          if (actualVal === undefined) {
            pushL2(
              'L2-003',
              absentSeverity,
              'ground-truth.json',
              `${ptr}/signal/attributes/${k}`,
              `Signal attribute "${k}" is absent on span "${entry.span.spanId}" (structured signal required without span events).`,
            );
          } else if (typeof expectedVal === 'number' && typeof actualVal === 'number') {
            if (Math.abs(expectedVal - actualVal) > 1e-2) {
              pushL2(
                'L2-003',
                'error',
                'ground-truth.json',
                `${ptr}/signal/attributes/${k}`,
                `Signal attribute "${k}" value mismatch: expected ${expectedVal}, actual ${actualVal}.`,
              );
            }
          } else if (String(expectedVal) !== String(actualVal)) {
            pushL2(
              'L2-003',
              'error',
              'ground-truth.json',
              `${ptr}/signal/attributes/${k}`,
              `Signal attribute "${k}" value mismatch: expected "${String(expectedVal)}", actual "${String(actualVal)}".`,
            );
          }
        }
      }
      if (carrier.status_code !== undefined) {
        if ((entry.span.status?.code ?? 0) !== carrier.status_code) {
          pushL2(
            'L2-003',
            'error',
            'ground-truth.json',
            `${ptr}/signal/status_code`,
            `Expected status.code=${carrier.status_code} on span "${entry.span.spanId}", got ${String(entry.span.status?.code)}.`,
          );
        }
      }
      if (carrier.duration_ms !== undefined) {
        const durMs =
          Number(BigInt(entry.span.endTimeUnixNano) - BigInt(entry.span.startTimeUnixNano)) / 1e6;
        if (Math.abs(durMs - carrier.duration_ms) > 5) {
          pushL2(
            'L2-003',
            durationSeverity,
            'ground-truth.json',
            `${ptr}/signal/duration_ms`,
            `Expected duration_ms≈${carrier.duration_ms} on span "${entry.span.spanId}", got ${durMs}.`,
          );
        }
      }
    };

    verifySignalCarrier(rootCause?.signal, rootSpanEntry, '/root_cause');
    groundTruth.chain.forEach((h, idx) => {
      verifySignalCarrier(h.signal, spanIndex.get(`${h.traceId}:${h.spanId}`), `/chain/${idx}`);
    });
    groundTruth.symptoms.forEach((s, idx) => {
      verifySignalCarrier(s.signal, spanIndex.get(`${s.traceId}:${s.spanId}`), `/symptoms/${idx}`);
    });

    // L2-003c: Build causal reachability graph (parent/child within trace + directed Span.Links across traces)
    const adj = new Map<string, Set<string>>();
    const addEdge = (u: string, v: string) => {
      let s = adj.get(u);
      if (!s) {
        s = new Set();
        adj.set(u, s);
      }
      s.add(v);
    };

    for (const [traceId, traceSpans] of spansByTrace.entries()) {
      for (const ts of traceSpans) {
        const key = `${traceId}:${ts.span.spanId}`;
        if (ts.span.parentSpanId) {
          const pKey = `${traceId}:${ts.span.parentSpanId}`;
          if (spanIndex.has(pKey)) {
            // Within a trace, parent/child tree mediates data flow between orchestrator and steps
            addEdge(key, pKey);
            addEdge(pKey, key);
          }
        }
        for (const lnk of ts.span.links ?? []) {
          const upstreamKey = `${lnk.traceId}:${lnk.spanId}`;
          if (spanIndex.has(upstreamKey)) {
            // Directed cross-trace provenance: upstream sync/producer -> reading span
            addEdge(upstreamKey, key);
          }
        }
      }
    }

    const reachableFrom = (startKey: string): Set<string> => {
      const visited = new Set<string>();
      if (!spanIndex.has(startKey)) return visited;
      const queue = [startKey];
      visited.add(startKey);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nxt of adj.get(cur) ?? []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      return visited;
    };

    const rootKey = rootCause ? `${rootCause.traceId}:${rootCause.spanId}` : '';
    const reachableFromRoot = reachableFrom(rootKey);
    const isCrossTraceRoot = Boolean(groundTruth.chain[0]?.cross_trace);

    groundTruth.symptoms.forEach((sym, idx) => {
      const symKey = `${sym.traceId}:${sym.spanId}`;
      if (isCrossTraceRoot || idx === 0) {
        if (!reachableFromRoot.has(symKey)) {
          // with links left out on purpose (RP-GEN-070), a symptom may be cut off from its cause: then it is a warning
          pushL2(
            'L2-003',
            scenario?.realism?.dropped_links ? 'warning' : 'error',
            'ground-truth.json',
            `/symptoms/${idx}`,
            `Symptom span (${sym.traceId}, ${sym.spanId}) is not reachable from root_cause (${rootKey}) via parent/child edges and Span.Links.`,
          );
        }
      }
    });

    (groundTruth.affected_traces ?? []).forEach((at, idx) => {
      const origKey = `${at.traceId}:${at.origin_span_id}`;
      const symKey = `${at.traceId}:${at.symptom_span_id}`;
      const reachOrig = reachableFrom(origKey);
      if (!reachOrig.has(symKey)) {
        pushL2(
          'L2-003',
          'error',
          'ground-truth.json',
          `/affected_traces/${idx}`,
          `Symptom span "${at.symptom_span_id}" is not reachable from trace origin "${at.origin_span_id}" in trace "${at.traceId}".`,
        );
      }
    });

    // RP-GEN-032 / AC #14: Verify every flow trace links to sync spans and mirrors links on root
    if (template && template.sync_flows.length > 0 && syncTraceIds.size > 0) {
      for (const [traceId, traceSpans] of spansByTrace.entries()) {
        if (syncTraceIds.has(traceId)) continue;
        const root = traceSpans.find((ts) => !ts.span.parentSpanId);
        const childLinks: Array<{ traceId: string; spanId: string }> = [];
        for (const ts of traceSpans) {
          if (ts === root) continue;
          for (const l of ts.span.links ?? []) {
            if (syncTraceIds.has(l.traceId)) {
              childLinks.push({ traceId: l.traceId, spanId: l.spanId });
            }
          }
        }
        if (childLinks.length === 0) {
          pushL2(
            'L2-003',
            'error',
            'traces.otlp.json',
            root?.pointer ?? '/',
            `Flow trace "${traceId}" reads shared state in template "${template.id}" but emits zero sync Span.Links (RP-GEN-032).`,
          );
        } else if (root && template.flow.root.links === 'mirror') {
          const rootLinkKeys = new Set(
            (root.span.links ?? []).map((l) => `${l.traceId}:${l.spanId}`),
          );
          for (const cl of childLinks) {
            if (!rootLinkKeys.has(`${cl.traceId}:${cl.spanId}`)) {
              pushL2(
                'L2-003',
                'error',
                'traces.otlp.json',
                `${root.pointer}/links`,
                `Flow trace "${traceId}" root span does not mirror child sync link (${cl.traceId}, ${cl.spanId}) (RP-GEN-032).`,
              );
            }
          }
        }
      }
    }

    // L2-004: Trace-shape distribution check in blind mode (RP-GEN-037)
    if (annotationMode === 'blind') {
      const affectedNameCounts = new Map<string, number>();
      const unaffectedNameCounts = new Map<string, number>();
      let affTotal = 0;
      let unaffTotal = 0;

      for (const [traceId, traceSpans] of spansByTrace.entries()) {
        if (syncTraceIds.has(traceId)) continue;
        const namesInTrace = new Set(traceSpans.map((ts) => ts.span.name));
        if (affectedSet.has(traceId)) {
          affTotal += 1;
          for (const n of namesInTrace) {
            affectedNameCounts.set(n, (affectedNameCounts.get(n) ?? 0) + 1);
          }
        } else {
          unaffTotal += 1;
          for (const n of namesInTrace) {
            unaffectedNameCounts.set(n, (unaffectedNameCounts.get(n) ?? 0) + 1);
          }
        }
      }

      if (affTotal >= 5 && unaffTotal >= 5) {
        for (const [spanName, affCount] of affectedNameCounts.entries()) {
          const unaffCount = unaffectedNameCounts.get(spanName) ?? 0;
          if (affCount / affTotal >= 0.8 && unaffCount === 0) {
            pushL2(
              'L2-004',
              'error',
              'traces.otlp.json',
              '/',
              `Trace-shape leakage (RP-GEN-037): span "${spanName}" appears in ${affCount}/${affTotal} affected traces and 0/${unaffTotal} unaffected traces.`,
            );
          }
        }
      }
    }

    // L2-005: Annotated mode causal evidence attributes check
    if (annotationMode === 'annotated') {
      const ns = ordinanceProfile ? 'ordinance' : 'rootplant';
      const validMechs = new Set(['data', 'state', 'message', 'config', 'model']);

      const checkAnnotatedSpan = (
        traceId: string,
        spanId: string,
        expectedRoles: string[],
        expectHopZero: boolean,
        expectPositiveHop: boolean,
        expectUpstream: boolean,
        ptr: string,
      ) => {
        const entry = spanIndex.get(`${traceId}:${spanId}`);
        if (!entry) return;
        const profVer = entry.attrMap.get(`${ns}.causal.profile_version`);
        const role = entry.attrMap.get(`${ns}.causal.role`);
        const hopIdx = entry.attrMap.get(`${ns}.causal.hop_index`);
        const mech = entry.attrMap.get(`${ns}.causal.mechanism`);
        const upstream = entry.attrMap.get(`${ns}.causal.upstream_span_id`);

        if (profVer !== '0.1') {
          pushL2(
            'L2-005',
            'error',
            'traces.otlp.json',
            `${entry.pointer}/attributes`,
            `Annotated span (${ptr}) must carry ${ns}.causal.profile_version="0.1".`,
          );
        }
        if (typeof role !== 'string' || !expectedRoles.includes(role)) {
          pushL2(
            'L2-005',
            'error',
            'traces.otlp.json',
            `${entry.pointer}/attributes`,
            `Annotated span (${ptr}) must carry ${ns}.causal.role in [${expectedRoles.join(', ')}]; got "${String(role)}".`,
          );
        }
        if (typeof mech !== 'string' || !validMechs.has(mech)) {
          pushL2(
            'L2-005',
            'error',
            'traces.otlp.json',
            `${entry.pointer}/attributes`,
            `Annotated span (${ptr}) must carry valid ${ns}.causal.mechanism.`,
          );
        }
        if (expectHopZero) {
          if (hopIdx !== 0) {
            pushL2(
              'L2-005',
              'error',
              'traces.otlp.json',
              `${entry.pointer}/attributes`,
              `Root-cause span must carry ${ns}.causal.hop_index=0 and omit upstream_span_id.`,
            );
          }
          if (upstream !== undefined) {
            pushL2(
              'L2-005',
              'error',
              'traces.otlp.json',
              `${entry.pointer}/attributes`,
              `Root-cause span must omit ${ns}.causal.upstream_span_id.`,
            );
          }
        }
        if (expectPositiveHop && (typeof hopIdx !== 'number' || hopIdx < 1)) {
          pushL2(
            'L2-005',
            'error',
            'traces.otlp.json',
            `${entry.pointer}/attributes`,
            `Hop/symptom span (${ptr}) must carry ${ns}.causal.hop_index >= 1.`,
          );
        }
        if (expectUpstream && (typeof upstream !== 'string' || !HEX16_RE.test(upstream))) {
          pushL2(
            'L2-005',
            'error',
            'traces.otlp.json',
            `${entry.pointer}/attributes`,
            `Hop/symptom span (${ptr}) must carry 16-hex ${ns}.causal.upstream_span_id.`,
          );
        }
      };

      if (rootCause) {
        checkAnnotatedSpan(rootCause.traceId, rootCause.spanId, ['root_cause'], true, false, false, 'root_cause');
      }
      groundTruth.chain.forEach((h, idx) => {
        const isLast = idx === groundTruth.chain.length - 1;
        checkAnnotatedSpan(
          h.traceId,
          h.spanId,
          isLast ? ['hop', 'symptom'] : ['hop'],
          false,
          true,
          true,
          `chain[${idx}]`,
        );
      });
      groundTruth.symptoms.forEach((s, idx) => {
        checkAnnotatedSpan(
          s.traceId,
          s.spanId,
          ['symptom'],
          false,
          true,
          true,
          `symptoms[${idx}]`,
        );
      });
      groundTruth.decoys.forEach((d, idx) => {
        checkAnnotatedSpan(
          d.traceId,
          d.spanId,
          ['decoy'],
          false,
          false,
          false,
          `decoys[${idx}]`,
        );
      });
    }
  }

  // Helper enforcing L2-004, L2-008, L2-009, L2-010, L2-012 on every OtlpKeyValue
  function checkAttributeRules(
    kv: OtlpKeyValue,
    file: string,
    ptr: string,
    isResourceAttr: boolean,
  ) {
    const key = kv.key;

    // L2-012: When ordinance_profile is false, zero keys may start with ordinance.
    if (!ordinanceProfile && key.startsWith('ordinance.')) {
      pushL2(
        'L2-012',
        'error',
        file,
        ptr,
        `Attribute "${key}" is forbidden when ordinance_profile is false.`,
      );
    }

    // L2-004: Blind mode key leakage check
    if (annotationMode === 'blind' && BLIND_FORBIDDEN_KEY_RE.test(key)) {
      pushL2(
        'L2-004',
        'error',
        file,
        ptr,
        `Blind mode telemetry leaked causal attribute key "${key}".`,
      );
    }

    // L2-008: Content-free blocklist
    for (const entry of CONTENT_BLOCKLIST_PATTERNS) {
      if (entry.re.test(key)) {
        const sev = entry.contentCapturable && options.contentCaptureAllowed ? 'warning' : 'error';
        pushL2(
          'L2-008',
          sev,
          file,
          ptr,
          `Content-bearing attribute "${key}" violates content-free rule L2-008.`,
        );
      }
    }

    const strValues = collectStringsFromAnyValue(kv.value);
    for (const sVal of strValues) {
      if (annotationMode === 'blind' && BLIND_FORBIDDEN_VALUES.has(sVal)) {
        pushL2(
          'L2-004',
          'error',
          file,
          ptr,
          `Blind mode telemetry leaked forbidden string value "${sVal}".`,
        );
      }

      if (entityIdKeys.has(key)) {
        // L2-010: Entity identifiers must be 64 lowercase hex characters
        if (!HEX64_RE.test(sVal)) {
          pushL2(
            'L2-010',
            'error',
            file,
            ptr,
            `Entity identifier "${key}" must be 64 lowercase hex characters; got "${sVal}".`,
          );
        }
      } else if (!isResourceAttr || key !== 'service.name') {
        // Check causal upstream_span_id (16 hex, already matches TOKEN_RE) and all string tokens
        if (!TOKEN_RE.test(sVal) || EMAIL_PII_RE.test(sVal)) {
          pushL2(
            'L2-009',
            'error',
            file,
            ptr,
            `String attribute "${key}"="${sVal}" violates L2-009 token rule (no spaces, <=128 chars, no email pattern).`,
          );
        }
      } else if (!TOKEN_RE.test(sVal) || EMAIL_PII_RE.test(sVal)) {
        pushL2(
          'L2-009',
          'error',
          file,
          ptr,
          `Resource attribute "${key}"="${sVal}" violates L2-009 token rule.`,
        );
      }
    }
  }

  return summarizeFindings(findings);
}

function summarizeFindings(findings: ValidationFinding[]): ValidationReport {
  const l1Errors = findings.filter((f) => f.profile === 'L1' && f.severity === 'error').length;
  const l1Warns = findings.filter((f) => f.profile === 'L1' && f.severity === 'warning').length;
  const l2Errors = findings.filter((f) => f.profile === 'L2' && f.severity === 'error').length;
  const l2Warns = findings.filter((f) => f.profile === 'L2' && f.severity === 'warning').length;
  const scnErrors = findings.filter((f) => f.profile === 'scenario' && f.severity === 'error').length;

  return {
    valid: l1Errors === 0 && l2Errors === 0 && scnErrors === 0,
    l1Status: l1Errors > 0 ? 'fail' : l1Warns > 0 ? 'warn' : 'pass',
    l2Status: l2Errors > 0 ? 'fail' : l2Warns > 0 ? 'warn' : 'pass',
    findings,
  };
}

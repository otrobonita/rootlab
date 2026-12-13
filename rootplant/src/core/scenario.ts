/**
 * Scenario validation (JSON Schema Draft 2020-12 + semantic rules RP-SCN-030..040),
 * YAML import/export (RP-SCN-034), and RFC 6902 JSON Patch engine (RP-AI-001..005).
 */

import { causalModelProblems } from './causal-model.ts';
import { catalogueTypes, causalModelForFault, isFlowFault } from './fault-catalogue.ts';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
// Precompiled by scripts/compile-schemas.mjs: no code is built from strings at runtime (Content-Security-Policy)
import validateScenarioSchema from './generated/scenario-schema.validate.js';
import { tryParseIsoDurationMs } from './duration.ts';
import {
  getMinFlowSpans,
  getOfferedPathLengths,
  getRequiredAgentCount,
  getTemplate,
} from './templates.ts';
import type {
  FaultType,
  JsonPatchOp,
  Scenario,
  SectionId,
  ValidationFinding,
} from './types.ts';


const VENDOR_MODEL_PREFIXES = ['gpt-', 'claude-', 'gemini-', 'llama-', 'qwen', 'mistral'];

export function pointerToSection(pointer: string): SectionId {
  if (pointer.startsWith('/spans_per_trace')) return 'spans_per_trace';
  if (pointer.startsWith('/fault')) return 'fault';
  if (pointer.startsWith('/path_length') || pointer.startsWith('/propagation_delay')) {
    return 'propagation';
  }
  if (pointer.startsWith('/noise')) return 'noise';
  if (
    pointer.startsWith('/size') ||
    pointer.startsWith('/max_depth') ||
    pointer.startsWith('/time_anchor')
  ) {
    return 'size';
  }
  if (pointer.startsWith('/annotation_mode')) return 'mode';
  if (
    pointer.startsWith('/template') ||
    pointer.startsWith('/risk_class') ||
    pointer.startsWith('/semconv_version')
  ) {
    return 'template';
  }
  if (pointer.startsWith('/seed')) return 'seed';
  if (pointer.startsWith('/signals')) return 'signals';
  if (pointer.startsWith('/models')) return 'models';
  if (pointer.startsWith('/generation')) return 'generation';
  return 'patch';
}

/**
 * Validates a Scenario object against scenario.schema.json and template-coupled semantic rules.
 */
export function validateScenario(
  input: unknown,
  options: { enforceUiTraceFloor?: boolean } = {},
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    findings.push({
      ruleId: 'RP-SCN-030',
      profile: 'scenario',
      profileVersion: '0.1',
      severity: 'error',
      location: { file: 'scenario.yaml', pointer: '/' },
      message: 'Scenario must be a YAML/JSON object.',
      section: 'patch',
    });
    return findings;
  }

  const raw = input as Record<string, unknown>;

  // RP-SCN-032: Unknown major schema versions MUST be rejected explicitly
  if (typeof raw.schema_version === 'string') {
    const major = Number(raw.schema_version.split('.')[0]);
    if (Number.isNaN(major) || major > 1) {
      findings.push({
        ruleId: 'RP-SCN-032',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/schema_version' },
        message: `Unknown scenario schema major version "${raw.schema_version}". Supported: 0.x or 1.x.`,
        section: 'patch',
      });
    }
  }

  const schemaOk = validateScenarioSchema(input);
  if (!schemaOk && validateScenarioSchema.errors) {
    for (const err of validateScenarioSchema.errors) {
      const ptr = err.instancePath || '/';
      findings.push({
        ruleId: 'RP-SCN-030',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: ptr },
        message: `${ptr === '/' ? 'root' : ptr}: ${err.message ?? 'schema validation failed'}`,
        section: pointerToSection(ptr),
      });
    }
  }

  // Even if schema had partial errors, run semantic checks on fields that exist
  const scn = input as Partial<Scenario>;

  if (options.enforceUiTraceFloor && scn.size && typeof scn.size.traces === 'number') {
    if (scn.size.traces < 10) {
      findings.push({
        ruleId: 'RP-SCN-004',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/size/traces' },
        message: 'UI editor requires at least 10 flow traces (10–5000).',
        section: 'size',
      });
    }
  }

  // RP-SCN-058: a legacy generation draws the outcome first, so a causal model of its own cannot be used with it
  if (scn.generation === 'legacy' && scn.causal_model) {
    findings.push({ ruleId: 'RP-SCN-058', profile: 'scenario', profileVersion: '0.1', severity: 'error', location: { file: 'scenario.yaml', pointer: '/generation' }, message: 'A legacy generation cannot use a causal model. Remove one of them.', section: 'generation' });
  }

  // RP-SCN-052, RP-SCN-055, RP-SCN-056: a causal model
  if (scn.causal_model && typeof scn.causal_model === 'object' && Array.isArray(scn.causal_model.nodes) && Array.isArray(scn.causal_model.edges) && scn.causal_model.fault) {
    const push = (ruleId: string, severity: 'error' | 'warning', pointer: string, message: string) =>
      findings.push({ ruleId, profile: 'scenario', profileVersion: '0.1', severity, location: { file: 'scenario.yaml', pointer }, message, section: 'patch' });
    for (const problem of causalModelProblems(scn.causal_model)) push('RP-SCN-052', 'error', '/causal_model', problem);
    const catalogued = catalogueTypes(String(scn.template)).includes(scn.fault?.type as FaultType);
    if (!catalogued) {
      push('RP-SCN-055', 'error', '/causal_model', 'A causal model requires a template with a causal world (credit, logistics, healthcare) and a fault type of its catalogue.');
    } else {
      // the fault acts where its catalogue entry does: on a node of the flows, or on a value of a sync run
      const entry = causalModelForFault(String(scn.template), scn.fault?.type as FaultType);
      const flow = entry ? isFlowFault(entry) : false;
      if (isFlowFault(scn.causal_model) !== flow) {
        push('RP-SCN-055', 'error', '/causal_model/fault/node', `Fault type ${scn.fault?.type} acts on ${flow ? 'a node of the flows' : 'a value of a sync run'}.`);
      }
    }
    push('RP-SCN-056', 'warning', '/fault/blast_radius', 'With a causal model, blast_radius has no effect: who is affected is measured by replay.');
  }

  // RP-SCN-036: min <= max checks
  if (scn.spans_per_trace) {
    const { min, max } = scn.spans_per_trace;
    if (typeof min === 'number' && typeof max === 'number' && min > max) {
      findings.push({
        ruleId: 'RP-SCN-036',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/spans_per_trace' },
        message: `spans_per_trace.min (${min}) must be <= spans_per_trace.max (${max}).`,
        section: 'spans_per_trace',
      });
    }
  }

  let propMaxMs = 0;
  if (scn.propagation_delay) {
    const minMs = tryParseIsoDurationMs(scn.propagation_delay.min ?? '');
    const maxMs = tryParseIsoDurationMs(scn.propagation_delay.max ?? '');
    if (minMs !== null && maxMs !== null) {
      propMaxMs = maxMs;
      if (minMs > maxMs) {
        findings.push({
          ruleId: 'RP-SCN-036',
          profile: 'scenario',
          profileVersion: '0.1',
          severity: 'error',
          location: { file: 'scenario.yaml', pointer: '/propagation_delay' },
          message: `propagation_delay.min (${scn.propagation_delay.min}) must be <= propagation_delay.max (${scn.propagation_delay.max}).`,
          section: 'propagation',
        });
      }
    }
  }

  // RP-SCN-005: window range PT1H..P7D
  const windowMs = scn.size?.window ? tryParseIsoDurationMs(scn.size.window) : null;
  if (windowMs !== null) {
    const minWindow = 3600 * 1000;
    const maxWindow = 7 * 86400 * 1000;
    if (windowMs < minWindow || windowMs > maxWindow) {
      findings.push({
        ruleId: 'RP-SCN-005',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/size/window' },
        message: `size.window (${scn.size?.window}) must be between PT1H and P7D.`,
        section: 'size',
      });
    }
  }

  // RP-SCN-038: Model weights sum to 1.0 (+-1e-6) and fictional IDs
  if (Array.isArray(scn.models) && scn.models.length > 0) {
    const weightSum = scn.models.reduce((acc, m) => acc + (typeof m.weight === 'number' ? m.weight : 0), 0);
    if (Math.abs(weightSum - 1.0) > 1e-6) {
      findings.push({
        ruleId: 'RP-SCN-038',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/models' },
        message: `Model weights must sum to 1.0 (±1e-6); current sum is ${weightSum.toFixed(6)}.`,
        section: 'models',
      });
    }
    scn.models.forEach((m, idx) => {
      if (typeof m.id === 'string') {
        const lower = m.id.toLowerCase();
        const badPrefix = VENDOR_MODEL_PREFIXES.find((p) => lower.startsWith(p));
        if (badPrefix) {
          findings.push({
            ruleId: 'RP-SCN-038',
            profile: 'scenario',
            profileVersion: '0.1',
            severity: 'error',
            location: { file: 'scenario.yaml', pointer: `/models/${idx}/id` },
            message: `Model ID "${m.id}" uses forbidden real vendor prefix "${badPrefix}". Use fictional model IDs.`,
            section: 'models',
          });
        }
      }
    });
  }

  // Template-coupled semantic checks
  if (scn.template) {
    const tpl = getTemplate(scn.template);
    if (!tpl) {
      findings.push({
        ruleId: 'RP-SCN-001',
        profile: 'scenario',
        profileVersion: '0.1',
        severity: 'error',
        location: { file: 'scenario.yaml', pointer: '/template' },
        message: `Template cartridge "${scn.template}" is not installed in this build.`,
        section: 'template',
      });
      return findings;
    }

    // RP-SCN-003: Active agent count within template bounds
    const minAgents = getRequiredAgentCount(tpl);
    const maxAgents = tpl.agents.length;
    if (scn.size && typeof scn.size.agents === 'number') {
      if (scn.size.agents < minAgents || scn.size.agents > maxAgents) {
        findings.push({
          ruleId: 'RP-SCN-003',
          profile: 'scenario',
          profileVersion: '0.1',
          severity: 'error',
          location: { file: 'scenario.yaml', pointer: '/size/agents' },
          message: `Template "${tpl.id}" requires ${minAgents === maxAgents ? `${minAgents}` : `${minAgents}–${maxAgents}`} active agents; got ${scn.size.agents}.`,
          section: 'size',
        });
      }
    }

    // RP-SCN-039: Fault type & origin
    if (scn.fault?.type) {
      const faultDef = tpl.faults[scn.fault.type];
      if (!faultDef) {
        findings.push({
          ruleId: 'RP-SCN-039',
          profile: 'scenario',
          profileVersion: '0.1',
          severity: 'error',
          location: { file: 'scenario.yaml', pointer: '/fault/type' },
          message: `Fault "${scn.fault.type}" does not exist in template "${tpl.id}".`,
          section: 'fault',
        });
      } else {
        if (
          scn.fault.origin &&
          scn.fault.origin !== 'auto' &&
          scn.fault.origin !== faultDef.root.origin
        ) {
          findings.push({
            ruleId: 'RP-SCN-039',
            profile: 'scenario',
            profileVersion: '0.1',
            severity: 'error',
            location: { file: 'scenario.yaml', pointer: '/fault/origin' },
            message: `Fault "${scn.fault.type}" requires origin "${faultDef.root.origin}" (or "auto"); got "${scn.fault.origin}".`,
            section: 'fault',
          });
        }

        // RP-SCN-006: spans_per_trace must lie inside the template's span range
        if (
          scn.spans_per_trace &&
          (scn.spans_per_trace.min < tpl.span_range.min || scn.spans_per_trace.max > tpl.span_range.max)
        ) {
          findings.push({
            ruleId: 'RP-SCN-006',
            profile: 'scenario',
            profileVersion: '0.1',
            severity: 'error',
            location: { file: 'scenario.yaml', pointer: '/spans_per_trace' },
            message: `spans_per_trace must lie inside the span range ${tpl.span_range.min}–${tpl.span_range.max} for "${tpl.id}".`,
            section: 'spans_per_trace',
          });
        }

        // RP-SCN-035: spans_per_trace.max >= mandatory flow spans
        const minRequiredSpans = getMinFlowSpans(tpl, scn.fault.type);
        if (scn.spans_per_trace && typeof scn.spans_per_trace.max === 'number') {
          if (scn.spans_per_trace.max < minRequiredSpans) {
            findings.push({
              ruleId: 'RP-SCN-035',
              profile: 'scenario',
              profileVersion: '0.1',
              severity: 'error',
              location: { file: 'scenario.yaml', pointer: '/spans_per_trace/max' },
              message: `spans_per_trace.max (${scn.spans_per_trace.max}) is below minimum mandatory flow span count ${minRequiredSpans} for "${tpl.id}" (${scn.fault.type}).`,
              section: 'spans_per_trace',
            });
          }
        }

        // RP-SCN-031: path_length satisfiable by template flow graph
        if (typeof scn.path_length === 'number') {
          const offered = getOfferedPathLengths(tpl, scn.fault.type);
          if (!offered.includes(scn.path_length)) {
            const chainDesc = faultDef.chain.map((h, i) => `hop ${i + 1}:${h.step}`).join(' -> ');
            findings.push({
              ruleId: 'RP-SCN-031',
              profile: 'scenario',
              profileVersion: '0.1',
              severity: 'error',
              location: { file: 'scenario.yaml', pointer: '/path_length' },
              message: `path_length=${scn.path_length} is impossible for "${scn.fault.type}" in "${tpl.id}": hop ${scn.path_length} cannot reach symptom "${tpl.symptom.at_step}" (template chain has ${offered.join('/')} hops: ${chainDesc}).`,
              section: 'propagation',
            });
          }
        }

        // RP-SCN-037: fault.at inside size.window with room for cross-trace propagation_delay.max
        if (scn.fault.at && scn.fault.at !== 'auto' && windowMs !== null) {
          const faultAtMs = tryParseIsoDurationMs(scn.fault.at);
          const crossTraceHops = faultDef.chain.filter((h) => h.cross_trace).length;
          const neededRoomMs = crossTraceHops * propMaxMs;
          if (faultAtMs === null) {
            findings.push({
              ruleId: 'RP-SCN-037',
              profile: 'scenario',
              profileVersion: '0.1',
              severity: 'error',
              location: { file: 'scenario.yaml', pointer: '/fault/at' },
              message: `Invalid ISO 8601 duration for fault.at: "${scn.fault.at}".`,
              section: 'fault',
            });
          } else if (faultAtMs < 0 || faultAtMs >= windowMs || faultAtMs + neededRoomMs >= windowMs) {
            findings.push({
              ruleId: 'RP-SCN-037',
              profile: 'scenario',
              profileVersion: '0.1',
              severity: 'error',
              location: { file: 'scenario.yaml', pointer: '/fault/at' },
              message: `fault.at (${scn.fault.at}) must lie inside size.window (${scn.size?.window}) with at least ${Math.round(neededRoomMs / 1000)}s remaining for ${crossTraceHops} cross-trace hop(s) at propagation_delay.max.`,
              section: 'fault',
            });
          }
        }
      }
    }

    // RP-SCN-040: Decoy catalogue membership & count
    if (scn.noise && typeof scn.noise.decoys === 'number') {
      if (scn.noise.decoys > tpl.decoys.length) {
        findings.push({
          ruleId: 'RP-SCN-040',
          profile: 'scenario',
          profileVersion: '0.1',
          severity: 'error',
          location: { file: 'scenario.yaml', pointer: '/noise/decoys' },
          message: `noise.decoys (${scn.noise.decoys}) exceeds template "${tpl.id}" decoy catalogue size (${tpl.decoys.length}).`,
          section: 'noise',
        });
      }
      if (scn.noise.decoy_ids !== undefined) {
        if (scn.noise.decoy_ids.length !== scn.noise.decoys) {
          findings.push({
            ruleId: 'RP-SCN-040',
            profile: 'scenario',
            profileVersion: '0.1',
            severity: 'error',
            location: { file: 'scenario.yaml', pointer: '/noise/decoy_ids' },
            message: `noise.decoy_ids length (${scn.noise.decoy_ids.length}) must equal noise.decoys (${scn.noise.decoys}).`,
            section: 'noise',
          });
        }
        const validIds = new Set(tpl.decoys.map((d) => d.id));
        scn.noise.decoy_ids.forEach((id, idx) => {
          if (!validIds.has(id)) {
            findings.push({
              ruleId: 'RP-SCN-040',
              profile: 'scenario',
              profileVersion: '0.1',
              severity: 'error',
              location: { file: 'scenario.yaml', pointer: `/noise/decoy_ids/${idx}` },
              message: `Unknown decoy ID "${id}" for template "${tpl.id}".`,
              section: 'noise',
            });
          }
        });
      }
    }
  }

  return findings;
}

export function serializeScenarioYaml(scenario: Scenario): string {
  return stringifyYaml(scenario, { lineWidth: 100 });
}

/** The scenario field of a profile that format 0.3 removed. A loaded scenario that still has it is read by RP-SCN-061. */
export const REMOVED_PROFILE_FIELD = 'ordinance_profile';

export function parseScenarioYaml(yamlText: string): {
  scenario: Scenario | null;
  findings: ValidationFinding[];
} {
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (err) {
    return {
      scenario: null,
      findings: [
        {
          ruleId: 'RP-SCN-034',
          profile: 'scenario',
          profileVersion: '0.1',
          severity: 'error',
          location: { file: 'scenario.yaml', pointer: '/' },
          message: `Failed to parse YAML: ${err instanceof Error ? err.message : String(err)}`,
          section: 'patch',
        },
      ],
    };
  }

  // A field that format 0.3 removed (RP-SCN-061): v1.1.0 wrote it into every scenario, so a saved file still has it
  const removedFieldFindings: ValidationFinding[] = [];
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && REMOVED_PROFILE_FIELD in parsed) {
    const obj = parsed as Record<string, unknown>;
    const on = obj[REMOVED_PROFILE_FIELD] === true;
    removedFieldFindings.push({
      ruleId: 'RP-SCN-061',
      profile: 'scenario',
      profileVersion: '0.1',
      severity: on ? 'error' : 'warning',
      location: { file: 'scenario.yaml', pointer: `/${REMOVED_PROFILE_FIELD}` },
      message: on
        ? `${REMOVED_PROFILE_FIELD}: true asks for a profile that was removed in format 0.3. Remove the line.`
        : `${REMOVED_PROFILE_FIELD} was removed in format 0.3 and is ignored. Remove the line.`,
      section: 'patch',
    });
    if (on) return { scenario: null, findings: removedFieldFindings };
    delete obj[REMOVED_PROFILE_FIELD];
  }

  // Fill defaults from schema if omitted in compact YAML
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.history === undefined) obj.history = [];
    if (obj.annotation_mode === undefined) obj.annotation_mode = 'blind';
    if (obj.semconv_version === undefined) obj.semconv_version = '1.37.0';
    if (obj.signals === undefined) obj.signals = ['traces', 'logs'];
    if (obj.time_anchor === undefined) obj.time_anchor = '2026-01-01T00:00:00Z';
    if (obj.max_depth === undefined) obj.max_depth = 4;
    if (obj.seed === undefined) obj.seed = 4217;
  }

  const findings = [...removedFieldFindings, ...validateScenario(parsed)];
  const hasError = findings.some((f) => f.severity === 'error');
  return {
    scenario: hasError ? null : (structuredClone(parsed) as Scenario),
    findings,
  };
}

function unescapeJsonPointerToken(token: string): string {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

export function getByPointer(root: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') return root;
  const parts = pointer
    .replace(/^\//, '')
    .split('/')
    .map(unescapeJsonPointerToken);
  let cur: unknown = root;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      cur = Number.isInteger(idx) ? cur[idx] : undefined;
    } else {
      cur = (cur as Record<string, unknown>)[part];
    }
  }
  return cur;
}

/**
 * Pure RFC 6902 JSON Patch applier on a deep clone.
 */
export function applyJsonPatch<T>(target: T, ops: readonly JsonPatchOp[]): T {
  const clone = structuredClone(target) as Record<string, unknown>;

  for (const op of ops) {
    if (!op.path.startsWith('/')) {
      throw new Error(`Invalid JSON Patch path "${op.path}"`);
    }
    const tokens = op.path
      .slice(1)
      .split('/')
      .map(unescapeJsonPointerToken);
    if (tokens.some((t) => t === '__proto__' || t === 'constructor' || t === 'prototype')) {
      throw new Error(`Unsafe JSON Patch path "${op.path}"`);
    }

    let parent: unknown = clone;
    for (let i = 0; i < tokens.length - 1; i++) {
      const tok = tokens[i];
      if (parent === null || typeof parent !== 'object') {
        throw new Error(`Cannot traverse path "${op.path}" at "${tok}"`);
      }
      parent = Array.isArray(parent)
        ? parent[Number(tok)]
        : (parent as Record<string, unknown>)[tok];
    }

    const last = tokens[tokens.length - 1];
    if (parent === null || typeof parent !== 'object') {
      throw new Error(`Invalid parent for path "${op.path}"`);
    }

    if (op.op === 'replace' || op.op === 'add') {
      if (Array.isArray(parent)) {
        if (last === '-' && op.op === 'add') {
          parent.push(structuredClone(op.value));
        } else {
          const idx = Number(last);
          if (!Number.isInteger(idx) || idx < 0) {
            throw new Error(`Invalid array index "${last}" in "${op.path}"`);
          }
          if (op.op === 'add') {
            parent.splice(idx, 0, structuredClone(op.value));
          } else {
            parent[idx] = structuredClone(op.value);
          }
        }
      } else {
        (parent as Record<string, unknown>)[last] = structuredClone(op.value);
      }
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) {
        const idx = Number(last);
        if (Number.isInteger(idx) && idx >= 0 && idx < parent.length) {
          parent.splice(idx, 1);
        }
      } else {
        delete (parent as Record<string, unknown>)[last];
      }
    } else if (op.op === 'test') {
      const current = Array.isArray(parent)
        ? parent[Number(last)]
        : (parent as Record<string, unknown>)[last];
      if (JSON.stringify(current) !== JSON.stringify(op.value)) {
        throw new Error(`JSON Patch test failed at "${op.path}"`);
      }
    } else if (op.op === 'copy' || op.op === 'move') {
      if (!op.from) throw new Error(`JSON Patch ${op.op} requires "from"`);
      const val = structuredClone(getByPointer(clone, op.from));
      if (op.op === 'move') {
        const removed = applyJsonPatch(clone, [{ op: 'remove', path: op.from }]);
        Object.keys(clone).forEach((k) => delete clone[k]);
        Object.assign(clone, removed);
      }
      const added = applyJsonPatch(clone, [{ op: 'add', path: op.path, value: val }]);
      Object.keys(clone).forEach((k) => delete clone[k]);
      Object.assign(clone, added);
    }
  }

  return clone as T;
}

/**
 * Applies a user RFC 6902 patch and appends it to `scenario.history`.
 */
export function commitPatchToScenario(
  scenario: Scenario,
  ops: readonly JsonPatchOp[],
  origin: 'user' = 'user',
  timestampIso = new Date().toISOString(),
): Scenario {
  const next = applyJsonPatch(scenario, ops);
  next.history = [
    ...(scenario.history ?? []),
    {
      timestamp: timestampIso,
      origin,
      patch: ops.map((o) => structuredClone(o)),
    },
  ];
  return next;
}

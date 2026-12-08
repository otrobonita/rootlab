/**
 * What can be chosen (specs/cli-spec.md, section 4.2). Every row is read from the installed templates and the core's own
 * tables when the command runs: this file holds no list of its own (RP-CLI-020).
 */

import { causalModelForFault } from '../core/fault-catalogue.ts';
import { ALL_INDUSTRIES, BUILTIN_PATCHES, INSTALLED_TEMPLATES, TEMPLATE_PURPOSE, getOfferedPathLengths } from '../core/templates.ts';
import { SUITE_ARMS } from '../core/test-suite.ts';
import { TRACE_FORMATS } from '../core/trace-formats.ts';
import type { FaultType, TemplateDefinition, TemplateId } from '../core/types.ts';
import { ANNOTATION_MODES, REALISM_KEYS, SIGNALS } from './scenario-flags.ts';

export type Row = Record<string, unknown>;

export interface ListKind {
  about: string;
  /** Whether `--template` narrows it. */
  perTemplate: boolean;
  rows: (templates: TemplateDefinition[]) => Row[];
  /** The columns of the plain form, in order; the JSON form carries every key. */
  columns: string[];
}

const installed = (): TemplateDefinition[] => Object.values(INSTALLED_TEMPLATES) as TemplateDefinition[];
export const installedTemplateIds = (): TemplateId[] => installed().map((t) => t.id);

/** The reason code a fault's last hop writes, if it writes one. */
function reasonCode(template: TemplateDefinition, type: FaultType): string | null {
  const chain = template.faults[type].chain;
  const signal = chain[chain.length - 1]?.signal ?? {};
  const key = Object.keys(signal).find((k) => k.endsWith('reason_code'));
  return key ? String(signal[key]) : null;
}

function faultRows(templates: TemplateDefinition[]): Row[] {
  return templates.flatMap((template) =>
    (Object.keys(template.faults) as FaultType[]).map((type) => {
      const fault = template.faults[type];
      const origin = fault.root.origin;
      const shared = template.sync_flows.some((flow) => flow.id === origin.replace(/^(tool|agent):/, ''));
      return {
        template: template.id,
        fault: type,
        origin,
        starts_in: shared ? 'shared_state' : 'flow',
        hops: fault.chain.length,
        path_lengths: getOfferedPathLengths(template, type),
        scope: fault.effect_scope,
        note: fault.note ?? null,
        chain: fault.chain.map((hop) => ({ step: hop.step, mechanism: hop.mechanism, cross_trace: Boolean(hop.cross_trace), effect: hop.effect })),
        target_outcome: template.symptom.target_outcome,
        reason_code: reasonCode(template, type),
        causal_world: causalModelForFault(template.id, type) !== null,
      };
    }),
  );
}

export const LIST_KINDS: Record<string, ListKind> = {
  templates: {
    about: 'The installed templates.',
    perTemplate: false,
    columns: ['id', 'default_fault', 'faults', 'target_outcome', 'name'],
    rows: (templates) =>
      templates.map((t) => ({
        id: t.id,
        name: t.name,
        organization: t.organization.name,
        risk_class: t.risk_class,
        purpose: TEMPLATE_PURPOSE[t.id] ?? t.description,
        default_fault: t.default_patch.fault.type,
        default_traces: t.default_patch.size.traces,
        faults: Object.keys(t.faults).length,
        target_outcome: t.symptom.target_outcome,
        observable: t.symptom.observable,
        reason_codes: t.reason_codes,
      })),
  },
  faults: {
    about: 'The fault types of each template: where each starts, its chain and its outcome. Under blind annotation this is the answer to a bundle.',
    perTemplate: true,
    columns: ['template', 'fault', 'origin', 'starts_in', 'hops', 'scope'],
    rows: faultRows,
  },
  presets: {
    about: 'The built-in scenarios, as the page offers them.',
    perTemplate: true,
    columns: ['id', 'template', 'fault', 'seed', 'traces', 'description'],
    rows: (templates) =>
      BUILTIN_PATCHES.filter((p) => templates.some((t) => t.id === p.scenario.template)).map((p) => ({
        id: p.id,
        industry: ALL_INDUSTRIES.find((i) => i.id === p.industryId)?.label ?? null,
        label: p.label,
        template: p.scenario.template,
        fault: p.scenario.fault.type,
        seed: p.scenario.seed,
        traces: p.scenario.size.traces,
        window: p.scenario.size.window,
        description: p.description,
        purpose: p.purpose,
      })),
  },
  decoys: {
    about: 'The decoys of each template: changes that look like a cause and are not.',
    perTemplate: true,
    columns: ['template', 'id', 'description'],
    rows: (templates) => templates.flatMap((t) => t.decoys.map((d) => ({ template: t.id, id: d.id, description: d.description, why_not_causal: d.why_not_causal }))),
  },
  signals: {
    about: 'The values of --signals.',
    perTemplate: false,
    columns: ['id'],
    rows: () => SIGNALS.map((id) => ({ id })),
  },
  annotations: {
    about: 'The values of --annotation.',
    perTemplate: false,
    columns: ['id'],
    rows: () => ANNOTATION_MODES.map((id) => ({ id })),
  },
  realism: {
    about: 'The kinds of real-world noise that --realism takes.',
    perTemplate: false,
    columns: ['id'],
    rows: () => REALISM_KEYS.map((id) => ({ id })),
  },
  formats: {
    about: 'The trace formats a bundle can also be written in.',
    perTemplate: false,
    columns: ['id', 'label', 'use'],
    rows: () => TRACE_FORMATS.map((f) => ({ id: f.id, label: f.label, manifest_format: f.manifestFormat, use: f.use })),
  },
  arms: {
    about: 'The negative controls of a test suite.',
    perTemplate: false,
    columns: ['id', 'title'],
    rows: () => SUITE_ARMS.filter((arm) => arm.negative).map((arm) => ({ id: arm.negative, title: arm.title })),
  },
};

export function listRows(kind: string, template?: TemplateId): Row[] {
  const templates = installed().filter((t) => template === undefined || t.id === template);
  return LIST_KINDS[kind].rows(templates);
}

const cell = (value: unknown): string => (Array.isArray(value) ? value.join(',') : value === null || value === undefined ? '-' : String(value));

/** Rows as lines for a person: padded columns, one row per line, at most `width` characters (RP-CLI-022). */
export function plainTable(rows: Row[], columns: string[], width = 100): string {
  if (rows.length === 0) return '';
  const table = [columns.map((c) => c.toUpperCase()), ...rows.map((row) => columns.map((c) => cell(row[c])))];
  const widths = columns.map((_, i) => Math.max(...table.map((line) => line[i].length)));
  return table
    .map((line) => {
      const text = line.map((value, i) => (i === line.length - 1 ? value : value.padEnd(widths[i]))).join('  ');
      return text.length > width ? `${text.slice(0, width - 3)}...` : text;
    })
    .join('\n')
    .concat('\n');
}

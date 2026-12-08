/**
 * The bundle's own allowlist for the analysis platform's edge gate (RP-OUT-002 addition): `edge.yaml` and `actions.yaml`,
 * derived from the template's attribute catalog, so a Rootplant dataset arrives in the platform with every causal
 * signal intact. A gate of this kind drops every attribute key it is not told about, and a generic allowlist knows
 * nothing of `credit.*` or `logistics.*`.
 *
 * Catalog type → gate rule: `int` / `double` / `bool` → allow; `enum[a, b]` and a literal value → vocab;
 * `string` → allow (version strings are one token); `hex64` → pseudonym. `ordinance.*` and `gen_ai.*` are allowed by
 * the platform's contract and need no entry, except the ids, which are pseudonymised like the template's own.
 * `links: keep` carries the sync → flow link the cross-trace hop depends on. Output is deterministic (sorted).
 */

import type { CausalModel, TemplateDefinition } from './types.ts';

export interface EdgeAllowlist {
  allow: string[];
  vocab: Record<string, string[]>;
  pseudonym: string[];
}

const CONTRACT_PSEUDONYMS = ['ordinance.unit.id', 'ordinance.input.id', 'ordinance.decision.id'];
const NUMERIC = new Set(['int', 'double', 'bool']);

function catalog(template: TemplateDefinition): Record<string, string> {
  const out: Record<string, string> = {};
  const take = (attrs: Record<string, string> | undefined) => {
    for (const [key, kind] of Object.entries(attrs ?? {})) out[key] = String(kind);
  };
  take(template.flow.root.attributes);
  take(template.flow.closing.attributes);
  for (const step of template.flow.steps) {
    take(step.attributes);
    for (const child of step.children) take(child.attributes);
  }
  for (const sync of template.sync_flows) take(sync.attributes);
  return out;
}

export function buildAllowlist(template: TemplateDefinition, model?: CausalModel): EdgeAllowlist {
  const allow = new Set<string>();
  const vocab: Record<string, Set<string>> = {};
  const pseudonym = new Set<string>(CONTRACT_PSEUDONYMS);
  for (const [key, kind] of Object.entries(catalog(template))) {
    const m = /^enum\[(.*)\]$/.exec(kind);
    if (m) {
      vocab[key] = new Set([...(vocab[key] ?? []), ...m[1].split(',').map((v) => v.trim()).filter(Boolean)]);
    } else if (kind === 'hex64') {
      pseudonym.add(key);
    } else if (NUMERIC.has(kind) || kind === 'string') {
      allow.add(key);
    } else {
      vocab[key] = new Set([...(vocab[key] ?? []), kind]);           // a literal value: the one word allowed
    }
  }
  // the template's own names for its decision and its record format (its domain section, RP-TPL-001)
  const decisionKey = String(template.domain.decision_key);
  const recordFormatKey = `${String(template.domain.prefix)}.record_format`;
  for (const node of model?.nodes ?? []) {
    if (node.logged === false || node.source || node.attribute === 'duration_ms') continue;
    if (node.attribute !== decisionKey) allow.add(node.attribute);
  }
  if (model?.report_outcome) vocab['workflow.outcome'] = new Set(['completed', 'failed']);
  if (model?.absorbed_deviation) vocab[recordFormatKey] = new Set(['v1', 'v2']);
  const toolNames = template.tools.map((t) => t.id);
  vocab['gen_ai.tool.name'] = new Set([...(vocab['gen_ai.tool.name'] ?? []), ...toolNames]);
  return {
    allow: [...allow].sort(),
    vocab: Object.fromEntries(Object.keys(vocab).sort().map((k) => [k, [...vocab[k]].sort()])),
    pseudonym: [...pseudonym].sort(),
  };
}

function yamlList(items: string[], indent: string): string {
  return items.map((v) => `${indent}- ${yamlScalar(v)}`).join('\n');
}

function yamlScalar(v: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.:/@+\-]*$/.test(v) && !/^(true|false|null|yes|no|on|off)$/i.test(v) ? v : JSON.stringify(v);
}

/** edge.yaml: an attribute allowlist for a gate that drops unknown keys (version 1). */
export function renderEdgeYaml(template: TemplateDefinition, model?: CausalModel): string {
  const a = buildAllowlist(template, model);
  const lines = [
    `# edge.yaml — the allowlist for this bundle, derived from the ${template.id} template's attribute catalog.`,
    '# A gate that reads this keeps only the keys named here; everything else is dropped.',
    '# Give it to the gate together with the traces of this bundle.',
    'version: 1',
    'allow:',
    yamlList(a.allow, '  '),
    'vocab:',
  ];
  for (const [key, values] of Object.entries(a.vocab)) {
    lines.push(`  ${yamlScalar(key)}:`, '    values:', yamlList(values, '      '));
  }
  lines.push('pseudonym:', yamlList(a.pseudonym, '  '));
  lines.push('ids: hmac', 'links: keep                       # the sync → flow link carries the cross-trace hop', '');
  return lines.join('\n');
}

/** actions.yaml: the template's tools as the mandate guard's actions (one per tool, data handling, reversible). */
export function renderActionsYaml(template: TemplateDefinition): string {
  const lines = [
    `# actions.yaml — the ${template.id} template's tools, for a guard that checks which tools an agent may call (gen_ai.tool.name vocabulary).`,
    'actions:',
  ];
  for (const tool of [...template.tools].sort((x, y) => x.id.localeCompare(y.id))) {
    lines.push(`  - name: ${yamlScalar(tool.id)}`, `    field: data_handling`, `    reversible: true`, `    kind: ${yamlScalar(tool.kind)}`);
  }
  lines.push('');
  return lines.join('\n');
}

/** Every attribute key the ground truth's signals carry must be covered by the allowlist (allow, vocab or pseudonym). */
export function uncoveredKeys(template: TemplateDefinition, keys: Iterable<string>, model?: CausalModel): string[] {
  const a = buildAllowlist(template, model);
  const covered = new Set([...a.allow, ...Object.keys(a.vocab), ...a.pseudonym]);
  return [...new Set(keys)].filter((k) => !covered.has(k) && !k.startsWith('ordinance.') && !k.startsWith('gen_ai.')).sort();
}

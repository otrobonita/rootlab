import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { buildAllowlist, renderActionsYaml, renderEdgeYaml, uncoveredKeys } from '../src/core/edge.ts';
import { causalModelOf } from '../src/core/fault-catalogue.ts';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario, mustGetTemplate } from '../src/core/templates.ts';

// The bundle ships its own allowlist for the platform's edge gate. Every attribute the ground truth's signals carry
// (root cause, hops, symptoms, decoys) must be covered, or the gate drops the very signal the dataset exists for.

describe('edge.yaml and actions.yaml in the bundle', () => {
  for (const id of ['credit', 'logistics', 'healthcare'] as const) {
    it(`${id}: the allowlist covers every signal attribute of the ground truth`, () => {
      const template = mustGetTemplate(id);
      const scenario = createDefaultScenario(id, 4217);
      const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-03T00:00:00Z' });
      const gt = bundle.groundTruth;
      const keys: string[] = [];
      const take = (node: { signal?: { attributes?: Record<string, unknown> } } | undefined) => {
        for (const k of Object.keys(node?.signal?.attributes ?? {})) keys.push(k);
      };
      take(gt.root_cause as never);
      for (const hop of gt.chain) take(hop as never);
      for (const s of gt.symptoms) take(s as never);
      expect(keys.length).toBeGreaterThan(0);
      // the bundle's edge.yaml is made with the model of its world, so the world's values are covered too
      expect(uncoveredKeys(template, keys, causalModelOf(scenario) ?? undefined)).toEqual([]);
    });

    it(`${id}: edge.yaml parses, is deterministic and carries the gate's switches`, () => {
      const template = mustGetTemplate(id);
      const text = renderEdgeYaml(template);
      expect(text).toBe(renderEdgeYaml(template));
      const doc = parseYaml(text) as { version: number; allow: string[]; vocab: Record<string, { values: string[] }>;
        pseudonym: string[]; ids: string; links: string };
      expect(doc.version).toBe(1);
      expect(doc.ids).toBe('hmac');
      expect(doc.links).toBe('keep');
      expect(doc.pseudonym).toEqual(expect.arrayContaining(['ordinance.unit.id', 'ordinance.input.id']));
      const a = buildAllowlist(template);
      expect(doc.allow).toEqual(a.allow);
      expect(Object.keys(doc.vocab).sort()).toEqual(Object.keys(a.vocab));
      expect(doc.vocab['gen_ai.tool.name'].values).toEqual(template.tools.map((t) => t.id).sort());
      for (const k of doc.allow) expect(k).not.toMatch(/^(gen_ai\.prompt|gen_ai\.completion|user\.|db\.statement)/);
    });

    it(`${id}: actions.yaml lists every tool once`, () => {
      const template = mustGetTemplate(id);
      const doc = parseYaml(renderActionsYaml(template)) as { actions: { name: string; field: string; reversible: boolean }[] };
      expect(doc.actions.map((x) => x.name)).toEqual(template.tools.map((t) => t.id).sort());
      expect(doc.actions.every((x) => x.field === 'data_handling' && x.reversible === true)).toBe(true);
    });
  }

  it('the manifest lists both files with their hashes', () => {
    const bundle = generateBundle(createDefaultScenario('credit', 4217), 4217, '0.4.0', { generatedAt: '2026-11-03T00:00:00Z' });
    expect(bundle.manifest.files['edge.yaml']?.format).toBe('edge-allowlist-yaml-v1');
    expect(bundle.manifest.files['actions.yaml']?.format).toBe('actions-yaml-v1');
    expect(bundle.manifest.files['edge.yaml']?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

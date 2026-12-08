import { describe, expect, it } from 'vitest';
import validateTemplate from '../src/core/generated/template-schema.validate.js';
import { INSTALLED_TEMPLATES } from '../src/core/templates.ts';

describe('a template is its story and its parameter set (RP-TPL-001..003)', () => {
  const templates = Object.values(INSTALLED_TEMPLATES);

  it('every installed template passes template.schema.json', () => {
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const t of templates) {
      const ok = validateTemplate(t);
      expect(validateTemplate.errors ?? [], t.id).toEqual([]);
      expect(ok).toBe(true);
    }
  });

  it('every installed template has the same parameters, so the generator needs no branch per template', () => {
    const keys = (t: (typeof templates)[number]) => Object.keys(t.domain).sort();
    for (const t of templates) expect(keys(t), t.id).toEqual(keys(templates[0]));
  });

  it('a template without its domain, or with a parameter the generator does not know, is refused', () => {
    const { domain: _domain, ...without } = templates[0];
    expect(validateTemplate(without)).toBe(false);
    expect(validateTemplate({ ...templates[0], domain: { ...templates[0].domain, made_up_key: 'x' } })).toBe(false);
    expect(validateTemplate({ ...templates[0], domain: { ...templates[0].domain, ranges: { ...(templates[0].domain.ranges as object), term: { times: 2 } } } })).toBe(false);
  });

  it('a template has the eight steps and four shared-state syncs that the generator has places for (RP-TPL-002)', () => {
    for (const t of templates) {
      expect(t.flow.steps.length, t.id).toBe(8);
      expect(t.sync_flows.length, t.id).toBe(4);
    }
  });
});

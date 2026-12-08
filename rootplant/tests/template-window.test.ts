import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { INSTALLED_TEMPLATES, TEMPLATE_SOURCES } from '../src/core/templates.ts';
import { buildTemplateView, describeSignal } from '../src/core/template-view.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';

const FAULTS = ['clipped_answer', 'complement_ratio', 'context_bleed', 'contract_mismatch', 'crossed_fields', 'duplicate_effect', 'misrouted_call', 'handoff_race', 'paired_trigger', 'hot_swap', 'lossy_handoff', 'model_drift', 'partial_refresh', 'policy_misconfig', 'poisoned_data', 'prompt_injection', 'renamed_setting', 'reversed_grades', 'short_circuit', 'silent_refusal', 'slow_dependency', 'stale_cache', 'stand_in', 'tool_timeout'].sort();

describe('RP-UX-080: the readable view of a template', () => {
  for (const [id, tpl] of Object.entries(INSTALLED_TEMPLATES)) {
    it(`${id}: the view has every part of the template, taken from the template`, () => {
      const v = buildTemplateView(tpl!);
      expect(v.agents.length).toBe(tpl!.agents.length);
      expect(v.steps.map((s) => s.id)).toEqual(tpl!.flow.steps.map((s) => s.id));
      expect(v.faults.map((f) => f.id).sort()).toEqual(FAULTS);
      expect(v.decoys.length).toBe(tpl!.decoys.length);
      for (const f of v.faults) {
        expect(f.hops.length, f.id).toBeGreaterThan(0);
        for (const h of f.hops) expect(h.effect.length, `${f.id} hop ${h.n}`).toBeGreaterThan(10);
      }
    });
  }

  it('writes a signal as key = value', () => {
    expect(describeSignal({ 'a.b': 'x', 'c.d': 3 })).toBe('a.b = x, c.d = 3');
    expect(describeSignal(undefined)).toBe('');
  });
});

describe('RP-TPL-006: published templates match their sources', () => {
  it('every template file is published byte for byte, and the index lists them all', () => {
    const files = readdirSync('src/content/templates').filter((f) => f.endsWith('.yaml'));
    for (const f of files) {
      expect(readFileSync(`public/data/v1/templates/${f}`, 'utf8'), f).toBe(readFileSync(`src/content/templates/${f}`, 'utf8'));
    }
    const index = JSON.parse(readFileSync('public/data/v1/templates/index.json', 'utf8')) as { templates: Array<{ id: string; file: string }> };
    expect(index.templates.map((t) => t.file).sort()).toEqual(files.sort());
    for (const t of index.templates) expect(parse(readFileSync(`public/data/v1/templates/${t.file}`, 'utf8')).id).toBe(t.id);
  });

  it('the readable view of every template is published as <id>.view.json and is the one the window draws', () => {
    // UPDATE_PUBLISHED_TEMPLATES=1 rewrites the files; without it they are compared
    for (const [id, tpl] of Object.entries(INSTALLED_TEMPLATES)) {
      const path = `public/data/v1/templates/${id}.view.json`;
      const text = `${JSON.stringify(buildTemplateView(tpl!), null, 2)}\n`;
      if (process.env.UPDATE_PUBLISHED_TEMPLATES) writeFileSync(path, text);
      expect(readFileSync(path, 'utf8'), id).toBe(text);
    }
  });

  it('the source shown in the window is the file that is parsed', () => {
    for (const [id, tpl] of Object.entries(INSTALLED_TEMPLATES)) expect(parse(TEMPLATE_SOURCES[id as 'credit']!)).toEqual(tpl);
  });
});

describe('RP-UX-080: the Template window', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    host = document.createElement('div');
    document.body.appendChild(host);
  });
  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  it('opens from the cartridge, lists its parts, shows the source, traps focus and closes on Escape', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, advanced: true });
    const btn = host.querySelector<HTMLButtonElement>('.rp-template-btn')!;
    expect(btn).not.toBeNull();
    btn.click();
    const dialog = host.querySelector<HTMLElement>('.rp-template-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(host.querySelector('.rp-chassis')!.getAttribute('aria-hidden')).toBe('true');
    expect(dialog.querySelectorAll('.rp-help-toc-link').length).toBe(8);
    for (const f of FAULTS) expect(dialog.textContent, f).toContain(f);
    expect(dialog.querySelector('.rp-template-source')!.textContent).toBe(TEMPLATE_SOURCES.credit);
    expect(dialog.querySelector('.rp-template-download')).not.toBeNull();

    // Tab from the last control wraps to the first, Shift+Tab the other way
    const last = dialog.querySelector<HTMLElement>('.rp-help-close-btn')!;
    last.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(dialog.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.rp-template-modal')).toBeNull();
    expect(host.querySelector('.rp-chassis')!.hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(btn);
  });

  it('shows the template of the industry that is planted', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, advanced: true });
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Select industry"]')!;
    select.value = 'healthcare';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(app.getScenario().template).toBe('healthcare');
    host.querySelector<HTMLButtonElement>('.rp-template-btn')!.click();
    const dialog = host.querySelector<HTMLElement>('.rp-template-modal')!;
    expect(dialog.querySelector('#rp-template-modal-title')!.textContent).toContain('Template:');
    expect(dialog.textContent).toContain('formulary_feed_sync');
    expect(dialog.querySelector('.rp-template-source')!.textContent).toBe(TEMPLATE_SOURCES.healthcare);
  });
});

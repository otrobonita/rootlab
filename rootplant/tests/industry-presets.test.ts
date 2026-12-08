import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateScenario } from '../src/core/scenario.ts';
import {
  ALL_INDUSTRIES,
  TAXONOMY,
  getPresetsForIndustry,
} from '../src/core/templates.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';

describe('Industry Presets & Two-Step Scenario Selector Suite', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  it('loads taxonomy from shared taxonomy.v1.json with full metadata', () => {
    expect(TAXONOMY.version).toBe('1.0.0');
    expect(TAXONOMY.industries.length).toBe(7);
    expect(TAXONOMY.risk_classes.length).toBeGreaterThanOrEqual(10);
    expect(TAXONOMY.fault_types.length).toBe(24);
    expect(TAXONOMY.causal_mechanisms.length).toBe(5);
    expect(TAXONOMY.reason_codes.length).toBe(6);

    // Verify industries map directly to ALL_INDUSTRIES
    expect(ALL_INDUSTRIES.length).toBe(TAXONOMY.industries.length);
    for (let i = 0; i < ALL_INDUSTRIES.length; i++) {
      expect(ALL_INDUSTRIES[i].id).toBe(TAXONOMY.industries[i].id);
      expect(ALL_INDUSTRIES[i].label).toBe(TAXONOMY.industries[i].name);
    }
  });

  it('declares 7 distinct industries including Banking, Healthcare, Manufacturing, Retail, Insurance, Defence, and Other', () => {
    expect(ALL_INDUSTRIES.length).toBe(7);
    const ids = ALL_INDUSTRIES.map((i) => i.id);
    expect(ids).toContain('banking');
    expect(ids).toContain('healthcare');
    expect(ids).toContain('retail');
    expect(ids).toContain('manufacturing');
    expect(ids).toContain('insurance');
    expect(ids).toContain('defence');
    expect(ids).toContain('other');
  });

  it('provides valid scenarios and crisp shortLabels for every industry', () => {
    for (const ind of ALL_INDUSTRIES) {
      const presets = getPresetsForIndustry(ind.id);
      expect(presets.length).toBeGreaterThanOrEqual(4);

      for (const p of presets) {
        expect(p.shortLabel).toBeDefined();
        expect(p.shortLabel!.length).toBeLessThanOrEqual(50);
        expect(p.description.length).toBeGreaterThan(20);
        expect(p.industryId).toBe(ind.id);

        const findings = validateScenario(p.scenario);
        const hasError = findings.some((f) => f.severity === 'error');
        expect(hasError).toBe(false);
      }
    }
  });

  it('renders two-step selectors (Industry -> Preset) and live Scenario Details Card in UI', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, advanced: true });

    const industrySelect = host.querySelector<HTMLSelectElement>('select[aria-label="Select industry"]')!;
    expect(industrySelect).not.toBeNull();
    // Seven industries plus Custom setup
    expect(industrySelect.options.length).toBe(8);

    const presetSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Built-in scenario preset"]')!;
    expect(presetSelect).not.toBeNull();

    // Default industry is Banking & Finance
    expect(industrySelect.value).toBe('banking');
    const bankingPresets = getPresetsForIndustry('banking');
    // First option is placeholder, subsequent options match banking presets
    expect(presetSelect.options.length).toBe(bankingPresets.length + 1);

    // Verify Scenario Details Card is rendered
    const card = host.querySelector<HTMLElement>('.rp-scenario-card')!;
    expect(card).not.toBeNull();
    expect(card.querySelector('.rp-scenario-card-title')?.textContent).toContain('Bureau Feed Unit Shift');
    expect(card.querySelector('.rp-scenario-card-industry')?.textContent).toContain('BANKING & FINANCE');
    expect(card.querySelector('.rp-scenario-card-narrative')?.textContent).toContain('credit bureau feed');

    // Switch industry to Defence & Security
    industrySelect.value = 'defence';
    industrySelect.dispatchEvent(new Event('change', { bubbles: true }));

    const updatedCard = host.querySelector<HTMLElement>('.rp-scenario-card')!;
    expect(updatedCard.querySelector('.rp-scenario-card-industry')?.textContent).toContain('DEFENCE & SECURITY');
    expect(app.getScenario().template).toBe('logistics');

    // Switch scenario preset in Defence
    const updatedPresetSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Built-in scenario preset"]')!;
    const intelOption = Array.from(updatedPresetSelect.options).find((o) => o.value === 'defence-stale-intel-cache')!;
    expect(intelOption).toBeDefined();
    updatedPresetSelect.value = intelOption.value;
    updatedPresetSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(app.getScenario().name).toBe('defence-stale-intel-cache');
    expect(app.getScenario().fault.type).toBe('stale_cache');
    expect(host.querySelector('.rp-scenario-card-narrative')?.textContent).toContain('threat clearance list');
  });
});

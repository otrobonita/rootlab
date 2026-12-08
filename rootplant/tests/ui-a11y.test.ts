// @vitest-environment jsdom
import { ROOTPLANT_VERSION, displayVersion } from '../src/core/version.ts';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractBundleZip } from '../src/core/bundle.ts';
import { serializeScenarioYaml } from '../src/core/scenario.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { SectionId } from '../src/core/types.ts';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';
import type { AnalysisSendRequest } from '../src/ui/analysis-targets.ts';
import { ADVANCED_VIEW_STORAGE_KEY } from '../src/ui/view-mode.ts';
import {
  mountRootplant,
  registerRootplantElement,
  type EjectEventPayload,
  type RootplantAppInstance,
} from '../src/ui/app.ts';
import { countWords, GUIDE_ENTRIES, HELP_ENTRIES } from '../src/ui/help.ts';

const ALL_SECTIONS: SectionId[] = [
  'patch',
  'validation_lights',
  'spans_per_trace',
  'scope',
  'fault',
  'propagation',
  'noise',
  'size',
  'mode',
  'template',
  'seed',
  'signals',
  'models',
  'ordinance_profile',
  'plant_eject',
];

describe('Rootplant UI, Keyboard, Mobile & WCAG 2.1 Level A Acceptance Suite (AC #1, #6..#11)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    // These tests cover every control, so they run in the full panel; the simple view has its own tests
    window.localStorage.setItem(ADVANCED_VIEW_STORAGE_KEY, 'true');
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

  it('RP-UX-043 & RP-UX-056: no manual layout switch, layout follows width, and Help window has a table of contents, guide and every control help', () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });

    // No VIEW toggle anywhere in the header
    expect(host.querySelector('.rp-layout-toggle-btn')).toBeNull();
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-layout-mode')).toBe('panel');

    // Narrow width switches to List, wide width back to Panel, with no click needed
    app.setViewportWidth(390);
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-layout-mode')).toBe('list');
    app.setViewportWidth(1360);
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-layout-mode')).toBe('panel');

    // Help button opens one window
    const helpBtn = host.querySelector<HTMLButtonElement>('.rp-header-help-btn')!;
    expect(helpBtn.getAttribute('aria-label')).toBe('Help');
    helpBtn.click();
    const dialog = host.querySelector<HTMLElement>('.rp-help-modal')!;
    expect(dialog).not.toBeNull();
    expect(host.querySelector('.rp-chassis')!.getAttribute('aria-hidden')).toBe('true');

    // Table of contents lists every guide section and every control
    const tocButtons = dialog.querySelectorAll<HTMLButtonElement>('.rp-help-toc-link');
    expect(tocButtons.length).toBe(GUIDE_ENTRIES.length + ALL_SECTIONS.length);

    // Every control help text is in the window
    for (const secId of ALL_SECTIONS) {
      expect(dialog.querySelector(`#rp-help-control-${secId}`)?.textContent).toContain(
        HELP_ENTRIES[secId].body,
      );
    }

    // Escape closes and returns focus to the Help button
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.rp-help-modal')).toBeNull();
    expect(document.activeElement).toBe(helpBtn);
  });

  it('AC #9 (RP-UX-050..055): About modal opens on first load, persists startup checkbox, traps focus, closes on Esc, and reopens from header & footer', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });

    // 1. Shown automatically on first load before panel can be used
    const modal = host.querySelector('[role="dialog"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('About Rootplant');
    expect(modal?.textContent).toContain(`Rootplant ${displayVersion(ROOTPLANT_VERSION)}`);
    // the name the project had before 2026-12-01 is nowhere on the page; it is spelled in two halves so that this file does not hold it
    expect(modal?.textContent).not.toMatch(new RegExp(['au', 'ga'].join(''), 'i'));

    // Checkbox is unchecked by default
    const checkbox = host.querySelector<HTMLInputElement>('#rp-about-hide-checkbox')!;
    expect(checkbox.checked).toBe(false);

    // Focus trap cycles inside dialog on Tab
    const startBtn = host.querySelector<HTMLButtonElement>('.rp-about-start-btn')!;
    const repoLink = modal?.querySelector<HTMLAnchorElement>('a[href="https://github.com/otrobonita/rootlab"]')!;
    expect(repoLink).not.toBeNull();
    startBtn.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(repoLink);

    // Check "Don't show this on startup" and click Start
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(window.localStorage.getItem(ABOUT_HIDDEN_STORAGE_KEY)).toBe('true');

    startBtn.click();
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    // 2. Reload (re-mount): modal stays hidden on startup
    app.dispose();
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    // 3. Reopen from header About button — checkbox reflects stored choice; Esc closes & restores focus
    const headerAbout = host.querySelector<HTMLButtonElement>('.rp-header-about-btn')!;
    headerAbout.click();
    const reopenedCheckbox = host.querySelector<HTMLInputElement>('#rp-about-hide-checkbox')!;
    expect(reopenedCheckbox).not.toBeNull();
    expect(reopenedCheckbox.checked).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(headerAbout);

    // 4. Reopen from footer About button as well
    const footerAbout = host.querySelector<HTMLButtonElement>('.rp-footer-about-btn')!;
    footerAbout.click();
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();

    // 5. Graceful fallback when localStorage throws SecurityError (RP-UX-052)
    app.dispose();
    const brokenStorage = {
      getItem: () => {
        throw new Error('QuotaExceeded / SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded / SecurityError');
      },
      removeItem: () => {
        throw new Error('QuotaExceeded / SecurityError');
      },
      clear: () => {},
      key: () => null,
      length: 0,
    } as Storage;

    // A new browser session, so the startup modal is due again (see about-modal.test.ts)
    window.sessionStorage.clear();
    expect(() => {
      app = mountRootplant(host, {
        storage: brokenStorage,
        forceInProcessWorker: true,
        viewportWidthOverride: 1360,
      });
    }).not.toThrow();
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('AC #10 (RP-UX-024..028): all 16 sections have <= 60-word plain-English help, LED state, single-open popover, and Esc/outside-click close', () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });

    for (const secId of ALL_SECTIONS) {
      const entry = HELP_ENTRIES[secId];
      expect(entry).toBeDefined();
      expect(countWords(entry.body)).toBeLessThanOrEqual(60);

      const secEl = host.querySelector<HTMLElement>(`[data-section="${secId}"]`);
      expect(secEl).not.toBeNull();

      const led = secEl!.querySelector<HTMLElement>('.rp-status-led');
      expect(led).not.toBeNull();
      expect(led!.dataset.ledState).toBe('lit');

      const infoBtn = secEl!.querySelector<HTMLButtonElement>(
        `button[aria-label="Help: ${entry.title}"]`,
      );
      expect(infoBtn).not.toBeNull();
    }

    // Open Fault help popover
    const faultBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Help: Fault"]')!;
    const noiseBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Help: Noise"]')!;

    faultBtn.click();
    expect(host.querySelectorAll('.rp-help-popover').length).toBe(1);
    expect(host.querySelector('.rp-help-popover')?.textContent).toContain(HELP_ENTRIES.fault.body);
    expect(host.querySelector('.rp-help-popover')?.textContent).toContain('Status light: LIT');

    // Opening Noise help closes Fault help (max one open at a time, RP-UX-025)
    noiseBtn.click();
    const openPops = host.querySelectorAll('.rp-help-popover');
    expect(openPops.length).toBe(1);
    expect(openPops[0].textContent).toContain(HELP_ENTRIES.noise.body);
    expect(faultBtn.getAttribute('aria-expanded')).toBe('false');
    expect(noiseBtn.getAttribute('aria-expanded')).toBe('true');

    // Escape closes popover and returns focus to Noise info button
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelectorAll('.rp-help-popover').length).toBe(0);
    expect(document.activeElement).toBe(noiseBtn);

    // Outside click also closes popover
    faultBtn.click();
    expect(host.querySelectorAll('.rp-help-popover').length).toBe(1);
    document.body.click();
    expect(host.querySelectorAll('.rp-help-popover').length).toBe(0);
  });

  it('AC #1: user creates credit scenario, edits parameters, plants, and ejects valid .zip bundle without AI', async () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    let ejected: EjectEventPayload | null = null;
    const sent: AnalysisSendRequest[] = [];

    app = mountRootplant(host, {
      forceInProcessWorker: true,
      viewportWidthOverride: 1360,
      onEject: (payload) => {
        ejected = payload;
      },
      sendForAnalysis: async (req) => {
        sent.push(req);
        return { openUrl: 'http://127.0.0.1:4425/?session=test-session-001' };
      },
    });

    // Send starts disabled before Generate dataset is pressed; the gateway is the default target
    const sendBtnBefore = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Send to Gateway',
    )!;
    expect(sendBtnBefore).toBeDefined();
    expect(sendBtnBefore.disabled).toBe(true);

    // Reduce trace count to 70 via keyboard inline numeric entry on "Flow traces" knob for fast test run
    const tracesSlider = host.querySelector<HTMLElement>('[role="slider"][aria-label="Flow traces"]')!;
    tracesSlider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const inlineInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="Enter numeric value for Flow traces"]',
    )!;
    expect(inlineInput).not.toBeNull();
    inlineInput.value = '70';
    inlineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(app.getScenario().size.traces).toBe(70);

    // In the causal world, the default, who is affected is measured by replay: no blast radius, a readout instead (RP-SCN-058)
    expect(host.querySelector('[aria-label="Blast radius"]')).toBeNull();
    expect(host.textContent).toContain('Who is affected: measured by replay');
    // Advanced switches to the legacy generation, which names it in the scenario, and the blast radius comes back
    host.querySelector<HTMLButtonElement>('[role="switch"][data-focus-key="Causal world"]')!.click();
    expect(app.getScenario().generation).toBe('legacy');

    // Step blast radius up with ArrowRight (+0.05 -> 0.35)
    const blastSlider = host.querySelector<HTMLElement>('[role="slider"][aria-label="Blast radius"]')!;
    blastSlider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(app.getScenario().fault.blast_radius).toBe(0.35);

    // Enable metrics signal switch
    const metricsSwitch = host.querySelector<HTMLButtonElement>('[role="switch"][data-focus-key="Metrics"]')!;
    metricsSwitch.click();
    expect(app.getScenario().signals).toContain('metrics');

    // Press Generate dataset
    const plantBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Generate dataset',
    )!;
    plantBtn.click();

    // Wait for async worker generation to complete
    await new Promise((r) => setTimeout(r, 50));
    for (let tries = 0; tries < 40 && !app.getLastPlanted(); tries++) {
      await new Promise((r) => setTimeout(r, 25));
    }

    expect(app.getLastPlanted()).not.toBeNull();
    expect(app.getLastPlanted()!.validation.valid).toBe(true);

    // The busy spinner holds for a moment after the work is done (RP-UX-070); Download lights up when it ends
    for (let tries = 0; tries < 120 && host.querySelector('.is-busy'); tries++) {
      await new Promise((r) => setTimeout(r, 25));
    }

    // Press Download dataset
    const ejectBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Download dataset',
    )!;
    expect(ejectBtn.disabled).toBe(false);
    ejectBtn.click();

    expect(ejected).not.toBeNull();
    expect(ejected!.filename).toMatch(/^rootplant-credit-wrongful-denial-bureau-feed-4217-[0-9a-f]{12}\.zip$/);
    const extracted = extractBundleZip(ejected!.zipBytes);
    expect(Object.keys(extracted).sort()).toEqual([
      'actions.yaml',
      'edge.yaml',
      'ground-truth.json',
      'logs.otlp.json',
      'manifest.json',
      'metrics.otlp.json',
      'scenario.yaml',
      'traces.otlp.json',
    ]);

    // Send is enabled after Generate dataset completes, and goes to the gateway
    const sendBtn = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('.rp-split-main')!;
    expect(sendBtn().disabled).toBe(false);
    sendBtn().click();
    for (let tries = 0; tries < 40 && sent.length === 0; tries++) await new Promise((r) => setTimeout(r, 10));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.target).toBe('gateway');
    expect(sent[0]!.endpoint).toBe('http://127.0.0.1:4318');
    // Sent under the bundle id, which the download's name ends with, and never under the scenario name, which names the fault
    const bundleId = /-([0-9a-f]{12})\.zip$/.exec(ejected!.filename)![1];
    expect(sent[0]!.filename).toBe(`rootplant-${bundleId}.zip`);
    expect(sent[0]!.filename).not.toContain('wrongful-denial');
    await new Promise((r) => setTimeout(r, 10));
    expect(host.querySelector('[role="status"]')?.textContent).toContain(`Sent rootplant-${bundleId}.zip`);

    // The caret opens the target menu; choosing Ordinance relabels the button and is remembered
    const caret = host.querySelector<HTMLButtonElement>('.rp-split-caret')!;
    expect(caret.getAttribute('aria-haspopup')).toBe('menu');
    caret.click();
    expect(host.querySelector('.rp-split-caret')!.getAttribute('aria-expanded')).toBe('true');
    const items = host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    expect(Array.from(items, (i) => i.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(document.activeElement).toBe(items[0]);
    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    items[1]!.click();
    expect(host.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('.rp-split-caret'));
    expect(sendBtn().textContent).toBe('Send to Ordinance');
    expect(JSON.parse(window.localStorage.getItem('rootplant.analysis.v1')!).target).toBe('ordinance');

    // Endpoints…: a bad address is refused, a good one is saved and used
    host.querySelector<HTMLButtonElement>('.rp-split-caret')!.click();
    host.querySelector<HTMLButtonElement>('.rp-send-menu-edit')!.click();
    const ordinanceInput = (): HTMLInputElement => host.querySelector<HTMLInputElement>('[data-focus-key="endpoint-ordinance"]')!;
    ordinanceInput().value = 'https://rca.example.test';
    ordinanceInput().dispatchEvent(new Event('input', { bubbles: true }));
    host.querySelector<HTMLFormElement>('.rp-endpoint-editor')!.requestSubmit();
    expect(host.querySelector('.rp-endpoint-editor [role="alert"]')?.textContent).toContain('not an http address on this computer');
    ordinanceInput().value = 'http://127.0.0.1:9000/';
    ordinanceInput().dispatchEvent(new Event('input', { bubbles: true }));
    host.querySelector<HTMLFormElement>('.rp-endpoint-editor')!.requestSubmit();
    expect(host.querySelector('.rp-endpoint-editor')).toBeNull();
    sendBtn().click();
    for (let tries = 0; tries < 40 && sent.length < 2; tries++) await new Promise((r) => setTimeout(r, 10));
    expect(sent[1]!.target).toBe('ordinance');
    expect(sent[1]!.endpoint).toBe('http://127.0.0.1:9000');
  });

  it('AC #7, #8 & RP-UX-017: keyboard operates every control type, safety cover requires 2 deliberate actions, and axe-core reports ZERO WCAG 2.1 Level A violations', async () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });

    // RP-UX-001..002 (AC #8): standalone engraved wordmark + attribution limited to footer
    expect(host.querySelector('h1.rp-wordmark')?.textContent).toBe('ROOTPLANT');
    expect(host.querySelector('.rp-serial-plate')).toBeNull();
    expect(host.querySelector('.rp-header-about-btn')?.nextElementSibling).toBe(
      host.querySelector('.rp-header-help-btn'),
    );
    expect(host.querySelector('footer')?.textContent).not.toMatch(new RegExp(['au', 'ga'].join(''), 'i'));

    // RP-UX-017: Annotated mode switch is disabled until safety cover is lifted (2 deliberate actions)
    const getModeSwitch = () =>
      host.querySelector<HTMLButtonElement>(
        '[role="switch"].rp-annotated-switch',
      )!;
    expect(getModeSwitch().disabled).toBe(true);

    const coverBtn = host.querySelector<HTMLButtonElement>('.rp-safety-cover-btn')!;
    coverBtn.click(); // Action 1: lift cover
    expect(getModeSwitch().disabled).toBe(false);
    getModeSwitch().click(); // Action 2: flip switch
    expect(app.getScenario().annotation_mode).toBe('annotated');

    // Keyboard Home/End/Shift+Arrow on slider
    const benignSlider = host.querySelector<HTMLElement>(
      '[role="slider"][aria-label="Benign errors"]',
    )!;
    benignSlider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true }),
    );
    expect(app.getScenario().noise.benign_errors).toBe(0.035);
    benignSlider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(app.getScenario().noise.benign_errors).toBe(0);

    // Keyboard ArrowRight on Fault type radiogroup
    const selectedFaultRadio = host.querySelector<HTMLButtonElement>(
      '[role="radio"][aria-checked="true"]',
    )!;
    selectedFaultRadio.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(app.getScenario().fault.type).toBe('stale_cache');

    // Run axe-core WCAG 2.1 Level A audit against the main panel (AC #7, RP-NFR-002)
    const axeResults = await axe.run(host, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag21a'],
      },
      rules: {
        // Color contrast is a WCAG Level AA criterion (1.4.3), and jsdom lacks canvas layout rendering
        'color-contrast': { enabled: false },
      },
    });

    expect(axeResults.violations).toEqual([]);
  });

  it('AC #11 (RP-UX-043) & RP-ARC-005: defaults to List View at 390 px mobile viewport with all parameters operable, and mounts as <rootplant-panel>', () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    app = mountRootplant(host, {
      forceInProcessWorker: true,
      viewportWidthOverride: 390,
    });

    const chassis = host.querySelector<HTMLElement>('.rp-chassis')!;
    expect(chassis.dataset.layoutMode).toBe('list');
    expect(chassis.classList.contains('is-list-view')).toBe(true);

    // All 16 sections are present and parameters are operable in 390px List View
    expect(host.querySelectorAll('section.rp-module').length).toBe(ALL_SECTIONS.length);

    const decoysSwitch = host.querySelector<HTMLElement>(
      '[role="slider"][aria-label="Active decoys"]',
    )!;
    decoysSwitch.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(app.getScenario().noise.decoys).toBe(4);

    const ordinanceSwitch = host.querySelector<HTMLButtonElement>(
      '[role="switch"][data-focus-key="Ordinance profile"]',
    )!;
    ordinanceSwitch.click();
    expect(app.getScenario().ordinance_profile).toBe(true);

    const seedInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="Scenario PRNG seed"]',
    )!;
    seedInput.value = '7777';
    seedInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(app.getScenario().seed).toBe(7777);

    // Verify <rootplant-panel> custom element mounts cleanly (RP-ARC-005)
    app.dispose();
    app = null;
    registerRootplantElement();
    const customEl = document.createElement('rootplant-panel');
    host.appendChild(customEl);
    expect(customEl.querySelector('h1.rp-wordmark')?.textContent).toBe('ROOTPLANT');
    customEl.remove();
  });
});

describe('Simple view and Advanced switch (RP-UX-072)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  const sections = (): string[] =>
    Array.from(host.querySelectorAll<HTMLElement>('section.rp-module'), (s) => s.dataset.section ?? '');
  const buttonTexts = (): string[] => Array.from(host.querySelectorAll('button'), (b) => b.textContent ?? '');
  const advancedSwitch = (): HTMLButtonElement =>
    host.querySelector<HTMLButtonElement>('[role="switch"][data-focus-key="Advanced"]')!;

  it('opens in Advanced view by default and can switch to the simple view', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('advanced');
    expect(advancedSwitch().getAttribute('aria-checked')).toBe('true');
    expect(sections()).toContain('noise');

    advancedSwitch().click();
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('simple');
    expect(advancedSwitch().getAttribute('aria-checked')).toBe('false');

    expect(sections().sort()).toEqual(['fault', 'patch', 'plant_eject', 'scope', 'seed', 'validation_lights']);
    expect(host.querySelector('select[aria-label="Select industry"]')).not.toBeNull();
    expect(host.querySelector('select[aria-label="Built-in scenario preset"]')).not.toBeNull();
    const faultGroup = host.querySelector('[data-section="fault"] [role="radiogroup"]')!;
    expect(document.getElementById(faultGroup.getAttribute('aria-labelledby')!)?.textContent).toBe('Fault type');
    expect(host.querySelector('[aria-label="Blast radius"]')).toBeNull();
    expect(host.querySelector('[aria-label="Fault onset"]')).toBeNull();
    expect(host.querySelector('input[aria-label="Scenario PRNG seed"]')).not.toBeNull();
    expect(host.querySelector('#rp-scenario-name')).toBeNull();
    expect(host.querySelector('option[value="custom"]')).toBeNull();

    const texts = buttonTexts();
    for (const kept of ['Generate dataset', 'Download dataset', 'Preview Summary', 'Send to Gateway', 'GENERATE RANDOM SEED']) {
      expect(texts).toContain(kept);
    }
    for (const hidden of ['Export YAML', 'Import YAML', 'New Scenario', 'Preview as graphs', 'Generate Tests', 'Update files for validation']) {
      expect(texts).not.toContain(hidden);
    }
    expect(host.querySelector('[data-focus-key="Counterfactual twin"]')).toBeNull();
  });

  it('switching views changes no scenario value, and the choice survives a remount', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    const before = serializeScenarioYaml(app.getScenario());

    advancedSwitch().click();
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('simple');
    expect(sections()).not.toContain('noise');
    expect(serializeScenarioYaml(app.getScenario())).toBe(before);
    expect(window.localStorage.getItem(ADVANCED_VIEW_STORAGE_KEY)).toBe('false');

    app.dispose();
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('simple');

    advancedSwitch().click();
    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('advanced');
    expect(serializeScenarioYaml(app.getScenario())).toBe(before);
  });

  it('a finding about a hidden control offers "Show in Advanced", which opens that section', () => {
    const scenario = createDefaultScenario('credit', 4217);
    scenario.models = scenario.models.map((m, i) => (i === 0 ? { ...m, id: 'gpt-4o' } : m));
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, initialScenario: scenario, advanced: false });

    const findingsBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.startsWith('Findings ('),
    )!;
    expect(findingsBtn.textContent).not.toBe('Findings (0)');
    findingsBtn.click();

    const show = host.querySelector<HTMLButtonElement>('.rp-finding-show-btn')!;
    expect(show).not.toBeNull();
    expect(show.textContent).toBe('Show in Advanced');
    show.click();

    expect(host.querySelector('.rp-chassis')!.getAttribute('data-view')).toBe('advanced');
    expect(document.activeElement).toBe(host.querySelector('[data-section="models"]'));
    expect(host.querySelector('.rp-finding-show-btn')).toBeNull();
  });

  it('the simple view has no WCAG 2.1 Level A violations', async () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, advanced: false });
    const results = await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a'] } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

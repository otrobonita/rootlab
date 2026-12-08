import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractBundleZip } from '../src/core/bundle.ts';
import { validateBundleFiles } from '../src/core/validator.ts';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';
import { mountRootplant, type EjectEventPayload, type RootplantAppInstance } from '../src/ui/app.ts';

describe('Download with a trace format (RP-OUT-008, RP-UX-074)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;
  let ejected: EjectEventPayload[];

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    window.sessionStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    ejected = [];
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  const button = (text: string): HTMLButtonElement =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

  async function generate(): Promise<void> {
    button('Generate dataset').click();
    await vi.waitFor(() => expect(button('Download dataset').disabled).toBe(false), { timeout: 20000, interval: 100 });
  }

  it('has a labelled native select, set to OTLP only, with the three formats and All formats', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    const select = host.querySelector<HTMLSelectElement>('.rp-format-select')!;
    expect(select.tagName).toBe('SELECT');
    expect(select.closest('label')?.textContent).toContain('Trace format');
    expect([...select.options].map((o) => o.textContent)).toEqual(['OTLP only', 'Zipkin v2', 'Jaeger', 'Chrome Trace Event', 'All formats']);
    expect(select.value).toBe('otlp');
  });

  it('a default download is the bundle as generated, and a chosen format adds its files to the same zip', async () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, onEject: (p) => ejected.push(p) });
    await generate();

    button('Download dataset').click();
    expect(ejected).toHaveLength(1);
    const plain = ejected[0];
    expect(plain.zipBytes).toBe(app.getLastPlanted()!.zipBytes);
    expect(Object.keys(extractBundleZip(plain.zipBytes)).some((n) => n.startsWith('exports/'))).toBe(false);

    const select = host.querySelector<HTMLSelectElement>('.rp-format-select')!;
    select.value = 'zipkin';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    button('Download dataset').click();
    expect(ejected).toHaveLength(2);
    expect(ejected[1].filename).toBe(plain.filename); // RP-OUT-001: the same name
    const files = extractBundleZip(ejected[1].zipBytes);
    expect(Object.keys(files).filter((n) => n.startsWith('exports/'))).toEqual(['exports/traces.zipkin.json']);
    expect(files['traces.otlp.json']).toBe(extractBundleZip(plain.zipBytes)['traces.otlp.json']);
    expect(validateBundleFiles(files).findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(host.textContent).toContain('with Zipkin v2 traces');

    const again = host.querySelector<HTMLSelectElement>('.rp-format-select')!;
    expect(again.value).toBe('zipkin'); // the choice stays through a new render
    again.value = 'all';
    again.dispatchEvent(new Event('change', { bubbles: true }));
    button('Download dataset').click();
    expect(Object.keys(extractBundleZip(ejected[2].zipBytes)).filter((n) => n.startsWith('exports/')).sort()).toEqual([
      'exports/traces.chrome.json',
      'exports/traces.jaeger.json',
      'exports/traces.zipkin.json',
    ]);
  }, 40000);

  it('does not remember the choice', async () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    const select = host.querySelector<HTMLSelectElement>('.rp-format-select')!;
    select.value = 'jaeger';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(Object.keys(window.localStorage).filter((k) => /format|export/i.test(k))).toEqual([]);
    app.dispose();
    host.replaceChildren();
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(host.querySelector<HTMLSelectElement>('.rp-format-select')!.value).toBe('otlp');
  });
});

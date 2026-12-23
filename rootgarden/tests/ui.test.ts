import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { ArchiveLimits } from '../../rootproof/src/core/archive.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import {
  FLOW_1_READ_SPAN,
  FLOW_1_TRACE_ID,
  lieAboutSize,
  makeLargeBundle,
  makeSampleAnswer,
  makeSampleBundle,
  makeZip,
  SAMPLE_BUNDLE_ID,
  SHARED_SPAN_ID,
  SHARED_TRACE_ID,
} from './fixtures.ts';

const CANARIES = [
  'secret_canary_scenario_stale_cache',
  'stale_cache',
  'policy_agent.credit.decision=deny',
  'SECRET_CANARY_CAUSE',
  'SECRET_CANARY_HOP',
  'SECRET_CANARY_SYMPTOM',
  'SECRET_CANARY_DECOY',
];

function freshHost(): HTMLElement {
  document.body.replaceChildren();
  const host = document.createElement('div');
  document.body.append(host);
  return host;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('Rootgarden UI acceptance, safety & accessibility (RG-004, RG-011, RG-014..015, RG-019..021, RG-ACC-001..004)', () => {
  it('RG-ACC-001 & RG-014: opens with key hidden (zero ground-truth strings in DOM), reveals on toggle, and hides again', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const sample = makeSampleBundle();

    await app.loadBundleBytes('bundle.zip', sample.bytes);

    const htmlHidden = host.outerHTML;
    for (const canary of CANARIES) {
      expect(htmlHidden).not.toContain(canary);
    }

    const keySwitch = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(keySwitch.getAttribute('aria-checked')).toBe('false');

    // Reveal the answer key via the switch
    keySwitch.click();
    await new Promise((r) => setTimeout(r, 10));

    expect(keySwitch.getAttribute('aria-checked')).toBe('true');
    const htmlShown = host.outerHTML;
    for (const canary of CANARIES) {
      expect(htmlShown).toContain(canary);
    }

    // Hide the answer key again: every ground-truth string leaves the DOM
    keySwitch.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(keySwitch.getAttribute('aria-checked')).toBe('false');
    for (const canary of CANARIES) {
      expect(host.outerHTML).not.toContain(canary);
    }
  });

  it('RG-014: lists a decoy once, with how many spans show it', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const one = makeSampleBundle();
    const decoy = JSON.parse(new TextDecoder().decode(one.files['ground-truth.json']!)).decoys[0];
    const sample = makeSampleBundle({ groundTruthOverride: { decoys: [decoy, decoy, { ...decoy, decoy_id: 'other_decoy' }] } });
    await app.loadBundleBytes('bundle.zip', sample.bytes);
    host.querySelector<HTMLButtonElement>('[role="switch"]')!.click();
    await new Promise((r) => setTimeout(r, 10));
    const text = host.textContent ?? '';
    expect(text).toContain('False leads (2)');
    expect(text).toContain('2 spans');
    expect(text.split('Why it is not the cause:').length - 1).toBe(2);
  });

  it('RG-010 & RG-014: keeps the waterfall beside the key: a jump selects the span, keeps the tab and keeps the focus', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);

    // one tab shows at a time, and the waterfall is not inside any of them
    const waterfall = host.querySelector<HTMLElement>('[data-section="waterfall"]')!;
    const keyPanel = host.querySelector<HTMLElement>('[data-section="answer-key"]')!;
    expect(keyPanel.hidden).toBe(true);
    expect(host.querySelector('[role="tabpanel"] [data-section="waterfall"]')).toBeNull();
    expect(host.querySelectorAll('[role="tabpanel"]:not([hidden])').length).toBe(1);

    // turning the key on opens its tab
    host.querySelector<HTMLButtonElement>('[role="switch"]')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(keyPanel.hidden).toBe(false);
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Answer key');

    const jump = [...keyPanel.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.closest('details')?.textContent?.startsWith('False leads'))!;
    jump.focus();
    jump.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(keyPanel.hidden).toBe(false);
    expect(document.activeElement).toBe(jump);
    const pressed = waterfall.querySelector('button[data-span-id][aria-pressed="true"]');
    expect(pressed).not.toBeNull();
    expect(pressed!.querySelector('.rg-badge-decoy')).not.toBeNull();

    // a span picked in the waterfall opens its details, and the waterfall is not drawn again
    const other = [...waterfall.querySelectorAll<HTMLButtonElement>('button[data-span-id]')].find((b) => b !== pressed) ?? (pressed as HTMLButtonElement);
    other.click();
    expect(other.isConnected).toBe(true);
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Span');
    expect(keyPanel.hidden).toBe(true);

    // the tabs answer to the arrow keys
    const tabs = host.querySelector<HTMLElement>('[role="tablist"]')!;
    tabs.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Answer key');
  });

  it('RG-011: follows a span link from a flow span to shared state, and follows back-links to the reader flow', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const sample = makeSampleBundle();
    await app.loadBundleBytes('bundle.zip', sample.bytes);

    // Select flow 1 in the trace list
    const flowRow = host.querySelector<HTMLButtonElement>(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)!;
    flowRow.click();
    await new Promise((r) => setTimeout(r, 10));

    // Select the span that linked to shared state
    const readSpanRow = host.querySelector<HTMLButtonElement>(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!;
    readSpanRow.click();

    const followBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Follow link to span'),
    )!;
    expect(followBtn).toBeTruthy();
    followBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    // Waterfall now displays the shared-state run trace with SHARED_SPAN_ID active
    expect(host.querySelector('[data-section="waterfall"]')?.textContent).toContain(SHARED_TRACE_ID);
    expect(host.querySelector(`[data-span-id="${SHARED_SPAN_ID}"]`)?.getAttribute('aria-pressed')).toBe('true');

    // Follow the reverse back-link back to flow 1's reader span
    const backToReader = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Follow back to reader'),
    )!;
    expect(backToReader).toBeTruthy();
    backToReader.click();
    await new Promise((r) => setTimeout(r, 10));

    expect(host.querySelector('[data-section="waterfall"]')?.textContent).toContain(FLOW_1_TRACE_ID);
    expect(host.querySelector(`[data-span-id="${FLOW_1_READ_SPAN}"]`)?.getAttribute('aria-pressed')).toBe('true');
  });

  it('scrolls the target span row into the viewport on a jump from the answer key', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    await app.setKeyVisible(true);

    let scrolledTarget: string | null = null;
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTarget = this.getAttribute('data-span-id');
    };
    try {
      const keyPanel = host.querySelector<HTMLElement>('[data-section="answer-key"]')!;
      const jump = [...keyPanel.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.closest('details')?.textContent?.startsWith('False leads'),
      )!;
      expect(jump).toBeTruthy();
      jump.click();
      await new Promise((r) => setTimeout(r, 10));
      expect(scrolledTarget).toBeTruthy();
      expect(host.querySelector(`[data-span-id="${scrolledTarget}"]`)?.getAttribute('aria-pressed')).toBe('true');
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('RG-015, RG-019 & RG-ACC-004: renders hostile HTML/Markdown strings as inert text, clamps >2,000 chars, and checks bundle_id', async () => {
    const host = freshHost();
    const beforeHref = window.location.href;
    const app = mountRootgarden(host, { backend: new SessionBackend() });

    const hostileAttr = '<script>window.__pwned = true;</script><img src=x onerror="alert(1)"> [evil](https://evil.example)';
    const sample = makeSampleBundle({ extraAttributeValue: hostileAttr });
    await app.loadBundleBytes('bundle.zip', sample.bytes);

    // Inspect flow 1 read span where hostileAttr sits
    host.querySelector<HTMLButtonElement>(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)!.click();
    await new Promise((r) => setTimeout(r, 10));
    host.querySelector<HTMLButtonElement>(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!.click();

    // Refuses an answer for another bundle_id
    await app.loadAnswerBytes('wrong.answer.json', makeSampleAnswer('deadbeef0000'));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('bundle_id mismatch');

    // Loads a valid answer with XSS + Markdown + >2,000 char reason? Note: answer.schema.json caps `reason` at 2,000 chars,
    // while span attributes have no schema length cap — test both!
    const hostileReason = '<img onerror=alert(1) src=x> <script>alert(2)</script> [link](https://evil.example)';
    await app.loadAnswerBytes(
      'good.answer.json',
      makeSampleAnswer(SAMPLE_BUNDLE_ID, {
        suspects: [
          {
            component: 'tool:bureau_feed_sync',
            span: { traceId: SHARED_TRACE_ID, spanId: SHARED_SPAN_ID },
            reason: hostileReason,
          },
        ],
      }),
    );

    const answerSec = host.querySelector('[data-section="tool-answer"]')!;
    expect(answerSec.querySelector('.rg-verdict-title')!.textContent).toContain('The tool blames the');
    expect(answerSec.textContent).toContain('Is that right? Press Show answer key');
    expect(answerSec.textContent).toContain(hostileReason);

    // RG-015: no class of a suspect while the key is hidden; with it on, the class Rootproof's scoring gives
    expect(answerSec.querySelector('[data-suspect-class]')).toBeNull();
    expect(answerSec.querySelector('[data-reading]')).toBeNull();
    await app.setKeyVisible(true);
    expect(answerSec.querySelector('[data-suspect-class]')?.getAttribute('data-suspect-class')).toBe('cause');
    expect(answerSec.querySelector('[data-reading]')?.textContent).toBe('RightThe tool named the root cause first.');
    expect(answerSec.textContent).toContain('Rank of the cause: 1');
    // an answer about another outcome: an error with the key on, and not a word of it while the key is hidden (RG-014)
    await app.loadAnswerBytes('other.answer.json', makeSampleAnswer(SAMPLE_BUNDLE_ID, { target_outcome: 'another.outcome=yes' }));
    expect(answerSec.querySelector('[data-reading]')?.textContent).toContain('counts as an error');
    expect(answerSec.textContent).not.toContain('Rank of the cause');
    expect(answerSec.querySelector('[data-suspect-class]')).toBeNull();
    await app.setKeyVisible(false);
    expect(answerSec.textContent).not.toMatch(/counts as an error|policy_agent\.credit\.decision=deny/);
    await app.setKeyVisible(true);
    await app.loadAnswerBytes('good.answer.json', makeSampleAnswer(SAMPLE_BUNDLE_ID));
    expect(answerSec.querySelector('[data-suspect-class]')).not.toBeNull();

    await app.setKeyVisible(false);
    expect(answerSec.querySelector('[data-suspect-class]')).toBeNull();
    expect(answerSec.querySelector('[data-reading]')).toBeNull();

    // Zero injected <script>, <img> or <a> elements anywhere inside the mounted app!
    expect(host.querySelectorAll('script').length).toBe(0);
    expect(host.querySelectorAll('img').length).toBe(0);
    expect(host.querySelectorAll('.rg-workspace a').length).toBe(0);

    // Now load a bundle with a 2,400-character attribute value to test RG-019 2,000-character clamping & expansion
    const longText = 'A'.repeat(2400);
    const longBundle = makeSampleBundle({ extraAttributeValue: longText });
    await app.loadBundleBytes('long.zip', longBundle.bytes);
    host.querySelector<HTMLButtonElement>(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)!.click();
    await new Promise((r) => setTimeout(r, 10));
    host.querySelector<HTMLButtonElement>(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!.click();

    const expandBtn = [...host.querySelectorAll<HTMLButtonElement>('.rg-expand-btn')][0]!;
    expect(expandBtn.textContent).toBe('Show whole text (2400 chars)');
    expect(host.textContent).not.toContain(longText);

    expandBtn.click();
    expect(expandBtn.textContent).toBe('Show less');
    expect(host.textContent).toContain(longText);

    // RG-020: address never changed
    expect(window.location.href).toBe(beforeHref);
  });

  it('RG-ACC-003: refuses an archive inflating past the limit and stays responsive for a valid bundle', async () => {
    const tightLimits: ArchiveLimits = { maxArchiveBytes: 5_000_000, maxEntries: 2000, maxInflatedBytes: 200_000 };
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend(tightLimits) });

    const bomb = lieAboutSize(makeZip({ 'traces.otlp.json': new Uint8Array(600_000) }), 16);
    await app.loadBundleBytes('g7-bomb.zip', bomb);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('inflates to more than');

    // Still responsive: opens a valid bundle immediately afterwards
    const valid = makeSampleBundle();
    await app.loadBundleBytes('valid.zip', valid.bytes);
    expect(host.querySelector('[role="status"]')?.textContent).toContain(`Verified bundle ${valid.bundleId}`);
  });

  it('opens a ZIP at once and everything else from a menu, with the keys of a menu', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const picked: string[] = [];
    host.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach((input) => (input.click = () => picked.push(input.hasAttribute('webkitdirectory') ? 'folder' : input.accept)));
    const arrow = host.querySelector<HTMLButtonElement>('.rg-split-arrow')!;
    const menu = host.querySelector<HTMLElement>('[role="menu"]')!;
    const label = () => document.activeElement!.querySelector('.rg-split-label')?.textContent;
    const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

    host.querySelector<HTMLButtonElement>('.rg-split-main')!.click();
    expect(picked).toEqual(['.zip,application/zip']);
    arrow.click();
    expect([menu.hidden, arrow.getAttribute('aria-expanded'), label()]).toEqual([false, 'true', 'OTel file (.json)']);
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    // an answer belongs to a test case, so it is passed over while none is open
    press('ArrowDown');
    press('ArrowDown');
    expect(label()).toBe('Scorecard (.json)');
    press('ArrowDown');
    expect(label()).toBe('The example');
    press('Home');
    press('ArrowDown');
    expect(label()).toBe('Folder');
    (document.activeElement as HTMLButtonElement).click();
    expect(picked.at(-1)).toBe('folder');
    expect([menu.hidden, document.activeElement]).toEqual([true, arrow]);
    press('ArrowDown');
    expect(menu.hidden).toBe(false);
    press('Escape');
    expect([menu.hidden, document.activeElement]).toEqual([true, arrow]);
    arrow.click();
    document.body.click();
    expect(menu.hidden).toBe(true);

    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    arrow.click();
    press('End');
    expect(label()).toBe('Start page');
    press('ArrowUp');
    press('ArrowUp');
    expect(label()).toBe('Answer (.json)');
    app.dispose();
  });

  it('leads from the name to the start page, where what was open waits', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const start = host.querySelector<HTMLElement>('.rg-empty-drop')!;
    const home = host.querySelector<HTMLButtonElement>('h1 button')!;
    const back = host.querySelector<HTMLButtonElement>('.rg-return')!;
    const keySwitch = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    home.click();
    expect([start.hidden, back.hidden]).toEqual([false, true]);

    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    await app.setKeyVisible(true);
    const before = host.querySelector('.rg-workspace')!.innerHTML;
    home.click();
    expect([start.hidden, back.hidden, keySwitch.disabled, document.activeElement]).toEqual([false, false, true, back]);
    expect(host.querySelector('.rg-banner')!.getAttribute('hidden')).toBe('');
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    back.click();
    expect([start.hidden, keySwitch.disabled, keySwitch.getAttribute('aria-checked')]).toEqual([true, false, 'true']);
    expect(host.querySelector('.rg-workspace')!.innerHTML).toBe(before);

    // something else is opened from there
    home.click();
    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    expect([start.hidden, keySwitch.getAttribute('aria-checked')]).toEqual([true, 'false']);
    app.dispose();
  });

  it('puts a side pane away and brings it back, also when something is asked for that shows in it', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    const away = () => [...host.querySelectorAll('.is-away')].map((p) => (p as HTMLElement).dataset.pane);
    button('Hide details').click();
    button('Hide traces').click();
    expect(away()).toEqual(['traces', 'inspect']);
    expect(document.activeElement).toBe(button('Show traces'));
    button('Show traces').click();
    expect(away()).toEqual(['inspect']);
    expect(document.activeElement).toBe(button('Hide traces'));

    // a trace does not need the details, a span does
    host.querySelector<HTMLButtonElement>('.rg-trace-row')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(away()).toEqual(['inspect']);
    host.querySelector<HTMLButtonElement>('button[data-span-id]')!.click();
    expect(away()).toEqual([]);
    button('Hide details').click();
    await app.setKeyVisible(true);
    expect(away()).toEqual([]);
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    app.dispose();
  });

  it('RG-004 & RG-021: virtualizes large trace lists, supports keyboard navigation, and passes axe-core WCAG 2.1 checks', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });

    // Empty state accessibility
    const emptyAxe = await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    expect(emptyAxe.violations).toEqual([]);

    // Virtualization on 300 traces: renders only a small window of rows in the DOM
    await app.loadBundleBytes('large-300.zip', makeLargeBundle(300));
    const renderedRows = host.querySelectorAll('.rg-trace-row');
    expect(renderedRows.length).toBeLessThan(35);
    expect(renderedRows.length).toBeGreaterThan(5);

    // Keyboard navigation on the trace viewport
    const viewport = host.querySelector<HTMLElement>('.rg-trace-viewport')!;
    const firstTraceId = renderedRows[0]!.getAttribute('data-trace-id');
    const secondTraceId = renderedRows[1]!.getAttribute('data-trace-id');
    expect(renderedRows[0]!.getAttribute('aria-pressed')).toBe('true');

    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(host.querySelector(`[data-trace-id="${firstTraceId}"]`)?.getAttribute('aria-pressed')).toBe('false');
    expect(host.querySelector(`[data-trace-id="${secondTraceId}"]`)?.getAttribute('aria-pressed')).toBe('true');

    // Loaded state + revealed answer key + tool answer accessibility
    const sample = makeSampleBundle();
    await app.loadBundleBytes('sample.zip', sample.bytes);
    await app.setKeyVisible(true);
    await app.loadAnswerBytes('sample.answer.json', makeSampleAnswer(SAMPLE_BUNDLE_ID));

    const loadedAxe = await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    expect(loadedAxe.violations).toEqual([]);
  });
});

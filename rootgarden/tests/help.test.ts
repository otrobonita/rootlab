import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUIDE, SECTION_HELP } from '../src/content/help.ts';
import { BundleSession } from '../src/core/bundle-session.ts';
import { ANY_TRACE } from '../src/core/query.ts';
import { aboutIsDue } from '../src/ui/about.ts';
import { mountRootgarden, type RootgardenController } from '../src/ui/app.ts';
import { ERROR_TRACE, EXAMPLE_STEPS, EXAMPLE_TRACE } from '../src/ui/example.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;
const press = (key: string, shiftKey = false): void => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
};
const ours = (file: string): Uint8Array => new Uint8Array(readFileSync(`public/${file}`));
const settle = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));
const violations = async () =>
  (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, rules: { 'document-title': { enabled: false }, 'html-has-lang': { enabled: false } } })).violations;

let app: RootgardenController;
const button = (label: string): HTMLButtonElement =>
  [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent) === label).at(-1)!;
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  vi.stubGlobal('fetch', (file: string) => Promise.resolve(new Response(ours(file) as Uint8Array<ArrayBuffer>)));
  app = mountRootgarden(host, { backend: new SessionBackend() });
});
afterEach(() => {
  app.dispose();
  vi.unstubAllGlobals();
});

describe('help (RG-007, RG-009)', () => {
  it('keeps every text at 60 words or fewer, and names no section twice', () => {
    for (const { title, body } of Object.values(SECTION_HELP)) expect(words(body), title).toBeLessThanOrEqual(60);
    const sections = GUIDE.flatMap((part) => part.sections);
    for (const { title, paragraphs } of sections) expect(words(paragraphs.join(' ')), title).toBeLessThanOrEqual(60);
    expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length);
  });

  it('means one thing by each word: a test case is a bundle, and never a trace', () => {
    const texts = [
      ...Object.values(SECTION_HELP).flatMap(({ title, body }) => [title, body]),
      ...GUIDE.flatMap((part) => part.sections).flatMap(({ title, paragraphs, commands = [] }) => [title, ...paragraphs, ...commands]),
      ...['manifest', 'ground-truth', 'scenario'].flatMap((name) => [...readFileSync(`../schema/${name}.schema.json`, 'utf8').matchAll(/"description": "(.*)"/g)].map((m) => m[1]!)),
    ];
    expect(texts.length).toBeGreaterThan(200);
    expect(texts.filter((text) => /(?<!\btest )\bcases?\b/i.test(text))).toEqual([]);
  });

  it('explains the arrows of the waterfall, in the help and on themselves', async () => {
    for (const arrow of ['↗', '↙']) expect(SECTION_HELP.waterfall.body).toContain(arrow);
    await app.loadBundleBytes('example.zip', ours('example/medicine-orders.zip'));
    const badges = [...document.querySelectorAll<HTMLElement>('.rg-wf-row .rg-badge')].filter((b) => /[↗↙]/.test(b.textContent!));
    expect(badges.length).toBeGreaterThan(0);
    for (const badge of badges) expect(badge.title).toMatch(/in (?:other traces|another trace)/);
  });

  it('RG-ACC-006: every section has an info icon that opens its text', async () => {
    await app.loadBundleBytes('example.zip', ours('example/medicine-orders.zip'));
    for (const { title, body } of Object.values(SECTION_HELP)) {
      const icon = button(`Help: ${title}`);
      expect(icon, title).toBeDefined();
      icon.click();
      expect([...document.querySelectorAll('.rp-help-popover')].map((p) => p.textContent)).toEqual([title + body]);
      icon.click();
      expect(document.querySelector('.rp-help-popover')).toBeNull();
    }
  });

  it('opens one info text at a time, and closes it by Escape or a click beside it', async () => {
    await app.loadBundleBytes('example.zip', ours('example/medicine-orders.zip'));
    const open = () => [...document.querySelectorAll('.rp-help-popover')];
    const traces = button('Help: Traces');
    traces.click();
    button('Help: Waterfall').click();
    expect(open()).toHaveLength(1);
    expect(traces.getAttribute('aria-expanded')).toBe('false');
    traces.click();
    press('Escape');
    expect(open()).toHaveLength(0);
    expect(document.activeElement).toBe(traces);
    traces.click();
    document.body.click();
    expect(open()).toHaveLength(0);
  });

  it('holds the guide and every info text in the Help window, keeps Tab inside and gives the focus back', async () => {
    button('Help').click();
    const text = dialog()!.textContent!;
    for (const { title, paragraphs, commands = [] } of GUIDE.flatMap((part) => part.sections)) for (const one of [title, ...paragraphs, ...commands]) expect(text).toContain(one);
    for (const { body } of Object.values(SECTION_HELP)) expect(text).toContain(body);
    expect(await violations()).toEqual([]);

    expect(document.activeElement!.textContent).toBe('Close');
    press('Tab');
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    expect(document.activeElement!.textContent).not.toBe('Close');
    press('Tab', true);
    expect(document.activeElement!.textContent).toBe('Close');
    press('Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button('Help'));
  });

  it('shows About once for a session, and not at all when the reader says so', async () => {
    expect(aboutIsDue()).toBe(true);
    expect(aboutIsDue()).toBe(false);
    app.showAbout();
    expect(await violations()).toEqual([]);
    document.querySelector<HTMLInputElement>('[role="dialog"] input')!.click();
    button('Start').click();
    expect(document.querySelector('main')!.hasAttribute('aria-hidden')).toBe(false);
    sessionStorage.clear();
    expect(aboutIsDue()).toBe(false);
  });
});

describe('what can be opened', () => {
  it('names the open standard first, and leads to Rootplant where it is named', () => {
    const banner = document.querySelector('.rg-banner')!;
    expect(banner.textContent!.indexOf('OpenTelemetry')).toBeLessThan(banner.textContent!.indexOf('Rootplant'));
    const link = banner.querySelector('a')!;
    expect([link.textContent, link.href, link.target, link.rel]).toEqual(['Rootplant', 'https://rootplant.vercel.app/', '_blank', 'noopener noreferrer']);
    expect(document.querySelector('.rg-subtitle')!.textContent).toBe('Trace & Bundle Viewer');
    button('Help').click();
    expect(dialog()!.querySelectorAll('a[href="https://rootplant.vercel.app"]').length).toBeGreaterThanOrEqual(2);
  });
});

describe('the example (RG-008)', () => {
  const step = (id: string): string => GUIDE[0]!.sections.find((s) => s.id === id)!.paragraphs.join(' ');

  it('says nothing in the guide that is not so in the file', () => {
    const session = new BundleSession();
    const { index } = session.readBundle('example.zip', ours('example/medicine-orders.zip'));
    index.build();
    const trace = session.trace(EXAMPLE_TRACE);
    const value = (component: string, key: string) => trace.spans.find((s) => s.component === component)!.attributes.find((a) => a.key === key)?.value;
    expect(trace.spans.every((s) => s.statusCode === 1)).toBe(true);
    // seven agents beside the one that runs the order through them
    expect(new Set(trace.spans.map((s) => s.component).filter((c) => c.startsWith('agent:') && c !== 'agent:order_orchestrator')).size).toBe(7);
    expect(step('all_green')).toContain('Seven AI agents');
    expect(value('agent:dispensing_policy_agent', 'clinical.decision')).toBe('deny');
    expect(step('follow_one')).toContain('"deny"');
    expect(step('not_to_blame')).toContain(`${value('agent:order_intake_agent', 'clinical.dose_given_today_mg')} mg`);
    expect(step('not_to_blame')).toContain(`${value('agent:dose_verification_agent', 'clinical.verified_daily_limit_mg')} mg`);
    expect(step('not_to_blame')).toContain(`formulary_fetch had read ${Number(value('tool:formulary_fetch', 'clinical.formulary_daily_limit_mg')).toLocaleString('en-US')} mg`);

    const filter = EXAMPLE_STEPS.how_many!.filter!;
    expect(step('how_many')).toContain(`${filter.key}, at most ${filter.value}`);
    const hit = [...session.query({ ...ANY_TRACE, attributes: [filter] })].map((at) => index.rows(at, at + 1)[0]!);
    expect(step('how_many')).toContain(`${hit.length} orders, all of them stopped`);
    const minutes = Math.floor(Math.min(...hit.map((t) => t.startMs)) / 60_000);
    expect(step('how_many')).toContain(`after ${Math.floor(minutes / 60)} hours and ${minutes % 60} minutes`);

    const { key } = session.setKeyVisible(true);
    expect(session.query({ ...ANY_TRACE, attributes: [filter], outcome: true })).toHaveLength(hit.length);
    const wrongly = new Set(key!.affectedTraceIds);
    expect(hit.filter((t) => wrongly.has(t.traceId))).toHaveLength(wrongly.size);
    expect(step('how_many')).toContain(`For ${wrongly.size} of them`);
    expect(step('all_green')).toContain(`${wrongly.size - 1} more patients`);
    expect(wrongly.has(EXAMPLE_TRACE)).toBe(true);
    expect(key!.root_cause!.origin).toBe('agent:dose_verification_agent');

    session.openAnswer(ours('example/simple-tool.answer.json'));
    expect(session.readAnswer()).toMatchObject({ rank: 3, first_suspect: 'path' });
    expect(step('simple_tool')).toContain('The root cause is number 3');

    // the order with the red error was approved, and is none of those that the fault stopped
    const red = session.trace(ERROR_TRACE);
    expect(red.spans.filter((s) => s.statusCode === 2).map((s) => s.component)).toEqual(['tool:notify_ward']);
    expect(red.spans.flatMap((s) => s.attributes).find((a) => a.key === 'clinical.decision')!.value).toBe('approve');
    expect(wrongly.has(ERROR_TRACE)).toBe(false);
    expect(step('not_the_error')).toContain(`stopped ${wrongly.size} patients`);
    expect(key!.causeSilent).toBe(true);
  });

  it('leads through the case, leaves the key to the reader, and ends with their own tools', async () => {
    app.showAbout();
    button('Open the example').click();
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.rg-tour')!.hidden).toBe(false), { timeout: 10_000 });
    await settle(80);
    const tour = document.querySelector<HTMLElement>('.rg-tour')!;
    const steps = GUIDE[0]!.sections;
    const banner = document.querySelector<HTMLElement>('.rg-banner')!;
    const shown = () => document.querySelector('[data-section="span"] .rg-panel-title')!.textContent;
    expect(Object.keys(EXAMPLE_STEPS)).toEqual(steps.map((s) => s.id));
    for (const [at, { id, title }] of steps.entries()) {
      expect(tour.textContent).toContain(`Step ${at + 1} of ${steps.length}${title}`);
      const { component, filter } = EXAMPLE_STEPS[id]!;
      if (component) expect(shown()).toContain(component);
      expect(document.querySelectorAll('[data-clause]')).toHaveLength(filter ? 1 : 0);
      expect(document.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
      expect(button('Back').hidden, title).toBe(at === 0);
      // nothing technical stands over the example
      expect(banner.hidden).toBe(true);
      if (at === 0) expect(await violations()).toEqual([]);
      if (at < steps.length - 1) tour.querySelector<HTMLButtonElement>('.rp-btn-primary')!.click();
      await settle(80);
    }
    expect(document.querySelector('[data-section="tool-answer"]')!.textContent).toContain('agent:dose_capacity_agent');
    button('Test your own tools').click();
    expect(tour.hidden).toBe(true);
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).not.toMatch(/manifest|bundle|rootproof/i);
    expect(document.activeElement!.textContent).toBe(GUIDE[1]!.sections[0]!.title);
  });

  it('goes back to the first step, and keeps the focus when Back goes away', async () => {
    button('Open the example').click();
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.rg-tour')!.hidden).toBe(false), { timeout: 10_000 });
    const next = document.querySelector<HTMLButtonElement>('.rg-tour .rp-btn-primary')!;
    next.click();
    button('Back').focus();
    button('Back').click();
    expect(document.querySelector('.rg-tour')!.textContent).toContain('Step 1 of');
    expect(document.activeElement).toBe(next);
  });

  it('stops when another file is opened', async () => {
    button('Open the example').click();
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.rg-tour')!.hidden).toBe(false), { timeout: 10_000 });
    await settle(80);
    expect(document.querySelector<HTMLElement>('.rg-tour')!.hidden).toBe(false);
    await app.loadBundleBytes('example.zip', ours('example/medicine-orders.zip'));
    expect(document.querySelector<HTMLElement>('.rg-tour')!.hidden).toBe(true);
  });
});

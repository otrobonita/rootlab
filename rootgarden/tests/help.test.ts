import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GUIDE, SECTION_HELP } from '../src/content/help.ts';
import { aboutIsDue } from '../src/ui/about.ts';
import { mountRootgarden, type RootgardenController } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { makeSampleBundle } from './fixtures.ts';

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;
const press = (key: string, shiftKey = false): void => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
};

let host: HTMLElement;
let app: RootgardenController;
const button = (label: string): HTMLButtonElement =>
  [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  host = document.createElement('div');
  document.body.replaceChildren(host);
  app = mountRootgarden(host, { backend: new SessionBackend() });
});
afterEach(() => app.dispose());

describe('help (RG-007, RG-009)', () => {
  it('keeps every text at 60 words or fewer', () => {
    for (const { title, body } of Object.values(SECTION_HELP)) expect(words(body), title).toBeLessThanOrEqual(60);
    for (const { title, paragraphs } of GUIDE) expect(words(paragraphs.join(' ')), title).toBeLessThanOrEqual(60);
  });

  it('opens one info text at a time, and closes it by the icon, Escape or a click beside it', async () => {
    await app.loadBundleBytes('bundle.zip', makeSampleBundle().bytes);
    const open = () => [...document.querySelectorAll('.rp-help-popover')];
    const traces = button('Help: Traces');
    const waterfall = button('Help: Waterfall');

    traces.click();
    expect(open().map((p) => p.textContent)).toEqual([SECTION_HELP.traces.title + SECTION_HELP.traces.body]);
    expect(traces.getAttribute('aria-expanded')).toBe('true');
    waterfall.click();
    expect(open()).toHaveLength(1);
    expect(open()[0]!.textContent).toContain(SECTION_HELP.waterfall.body);
    expect(traces.getAttribute('aria-expanded')).toBe('false');

    waterfall.click();
    expect(open()).toHaveLength(0);
    traces.click();
    press('Escape');
    expect(open()).toHaveLength(0);
    expect(document.activeElement).toBe(traces);
    traces.click();
    document.body.click();
    expect(open()).toHaveLength(0);
  });

  it('holds the guide and every info text in the Help window, keeps Tab inside and gives the focus back', () => {
    button('Help').click();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    for (const { title, paragraphs } of GUIDE) for (const text of [title, ...paragraphs]) expect(dialog.textContent).toContain(text);
    for (const { body } of Object.values(SECTION_HELP)) expect(dialog.textContent).toContain(body);

    expect(document.activeElement!.textContent).toBe('Close');
    press('Tab');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement!.textContent).not.toBe('Close');
    press('Tab', true);
    expect(document.activeElement!.textContent).toBe('Close');
    press('Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(button('Help'));
  });

  it('shows About once for a session, and not at all when the reader says so', () => {
    expect(aboutIsDue()).toBe(true);
    expect(aboutIsDue()).toBe(false);

    app.showAbout();
    document.querySelector<HTMLInputElement>('[role="dialog"] input')!.click();
    button('Start').click();
    sessionStorage.clear();
    expect(aboutIsDue()).toBe(false);
  });

  it('goes from About to the guide, and both pass axe', async () => {
    const violations = async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, rules: { 'document-title': { enabled: false }, 'html-has-lang': { enabled: false } } })).violations;
    app.showAbout();
    expect(await violations()).toEqual([]);
    button('Show me how').click();
    const dialogs = document.querySelectorAll('[role="dialog"]');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]!.textContent).toContain(GUIDE[0]!.title);
    expect(await violations()).toEqual([]);
    press('Escape');
    expect(document.querySelector('main')!.hasAttribute('aria-hidden')).toBe(false);
  });
});

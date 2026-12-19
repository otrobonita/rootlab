import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { BundleSession } from '../src/core/bundle-session.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { FLOW_1_TRACE_ID, makeSampleBundle, SHARED_SPAN_ID, SHARED_TRACE_ID, textBytes } from './fixtures.ts';

const traces = new TextDecoder().decode(makeSampleBundle().files['traces.otlp.json']!);
/** The same run without the fault: the feed is fresh, and one step of a flow was quicker. */
const TWIN = traces.replace('"intValue":"86400"', '"intValue":"60"');
const withTwin = (twin: string = TWIN) => makeSampleBundle({ extraFiles: { 'twin/traces.otlp.json': textBytes(twin) } }).bytes;
const CHANGE = { field: 'cache age s', was: '86,400', without: '60' };

describe('a bundle beside its twin (RG-024)', () => {
  it('tells only what differs, and only while the key shows', () => {
    expect(TWIN).not.toBe(traces);
    const session = new BundleSession();
    session.openBundle('b.zip', withTwin());
    session.getReady();
    expect(session.marks(SHARED_TRACE_ID)).toBeNull();
    expect(session.setKeyVisible(false).key).toBeNull();

    const { key, marks } = session.setKeyVisible(true, SHARED_TRACE_ID);
    expect(key!.compare).toMatchObject({ traces: 1, of: 3, more: 0 });
    expect(key!.compare!.steps.map(({ spanId, changes }) => ({ spanId, changes }))).toEqual([{ spanId: SHARED_SPAN_ID, changes: [CHANGE] }]);
    expect(marks!.get(SHARED_SPAN_ID)!.changes).toEqual([CHANGE]);
    expect([...session.marks(FLOW_1_TRACE_ID)!.values()].flatMap((mark) => mark.changes)).toEqual([]);
    session.setKeyVisible(false);
    expect(session.marks(SHARED_TRACE_ID)).toBeNull();
  });

  it('says nothing of a comparison without a twin, and opens a bundle whose twin cannot be read', () => {
    const without = new BundleSession();
    without.openBundle('b.zip', makeSampleBundle().bytes);
    expect(without.setKeyVisible(true).key!.compare).toBeNull();

    const broken = new BundleSession();
    broken.openBundle('b.zip', withTwin('not json\n'));
    broken.getReady();
    expect(broken.setKeyVisible(true, SHARED_TRACE_ID).key!.compare!.problem).toBeTruthy();
  });

  it('stands grey until the key shows, and then under Answer key and with the step', async () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const settle = () => new Promise((r) => setTimeout(r, 20));
    const button = (label: string) => [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label);
    const key = () => host.querySelector<HTMLElement>('[data-section="answer-key"]')!;

    await app.loadBundleBytes('b.zip', makeSampleBundle().bytes);
    await settle();
    expect(button('Compare with no fault')).toBeUndefined();

    await app.loadBundleBytes('b.zip', withTwin());
    await settle();
    expect(button('Compare with no fault')!.disabled).toBe(true);
    expect(host.textContent).not.toContain('Without the fault');

    await app.setKeyVisible(true);
    await settle();
    expect(key().textContent).toContain('Compared with no fault');
    expect(key().textContent).toContain('Something differs in 1 of 3 traces.');
    expect(key().textContent).toContain('Without the fault');
    [...key().querySelectorAll('button')].find((b) => b.textContent === 'bureau feed sync')!.click();
    await settle();
    [...host.querySelectorAll<HTMLButtonElement>('.rg-wf-row')][0]!.click();
    await settle();
    const span = host.querySelector('[data-section="span"]')!;
    expect(span.textContent).toContain('Compared with no fault');
    // one table says it, not two
    expect(span.textContent).not.toContain('It should have been');
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);

    button('More… all the fields of ground-truth.json')!.click();
    await settle();
    expect(host.querySelector('[data-section="overview"] .rg-field-name')).not.toBeNull();

    await app.setKeyVisible(false);
    await settle();
    expect(host.textContent).not.toContain('Without the fault');
    app.dispose();
  });

  it("offers to open a tool's answer where it says that there is none", async () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('b.zip', makeSampleBundle().bytes);
    await new Promise((r) => setTimeout(r, 20));
    const panel = host.querySelector<HTMLElement>('[data-section="tool-answer"]')!;
    const open = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Open an answer…')!;
    expect(open.disabled).toBe(false);
    let asked = 0;
    host.querySelector<HTMLInputElement>('input[accept=".json,application/json"]')!.click = () => void (asked += 1);
    open.click();
    expect(asked).toBe(1);
    app.dispose();
  });
});

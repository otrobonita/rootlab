import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { share } from '../../rootproof/src/core/wilson.ts';
import { CaseSet, type SetFile } from '../src/core/case-set.ts';
import { sha256Hex } from '../../rootproof/src/core/sha256.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { FLOW_1_TRACE_ID, makeSampleAnswer, makeSampleBundle, textBytes } from './fixtures.ts';

const IDS = { hit: 'cccccccccccc', miss: 'aaaaaaaaaaaa', control: 'bbbbbbbbbbbb', gone: 'dddddddddddd', silent: 'eeeeeeeeeeee' };
const nameOf = (id: string, fault = 'stale_cache') => `rootplant-credit-${fault}-400-31-${id}.zip`;
const json = (value: unknown) => textBytes(JSON.stringify(value));

type Verdict = { rank: number | null; service_rank: number | null; first_suspect: string; kind?: string };
const HIT: Verdict = { rank: 1, service_rank: 1, first_suspect: 'cause' };
const MISS: Verdict = { rank: null, service_rank: null, first_suspect: 'path' };
const FALSE_ALARM: Verdict = { rank: null, service_rank: null, first_suspect: 'other', kind: 'negative_control' };
const ERROR: Verdict = { rank: null, service_rank: null, first_suspect: 'error' };

/** A scorecard as `rootlab score` writes it, with these rows. */
function scorecard(rows: Record<string, Verdict>, tool = { name: 'dowhy', version: '0.14.0' }, kind = 'public') {
  const n = Object.values(rows).filter((r) => r.kind !== 'negative_control').length;
  const m = Object.keys(rows).length - n;
  const some = share(1, n);
  const negative = { n: m, false_alarms: share(m, m), error: share(0, m) };
  const totals = {
    with_cause: { n, ac_at_1: some, ac_at_3: some, mrr: 0.5, service_ac_at_1: some, service_ac_at_3: some, service_mrr: 0.5, on_the_path: some, misled: some, other: some, nothing_found: some, error: some },
    negative_controls: { all: negative, by_arm: m ? { inert: negative } : {} },
  };
  const card = {
    scorecard_version: '0.1', scoring_version: '0.3', answer_version: '0.1', tool, adapter: { name: 'rootproof-python-adapter', version: '0.1.0' },
    scorer: { name: 'rootproof', version: 'test' },
    bundles_provenance: { bundle_count: n + m, bundles_sha256: 'a'.repeat(64), generator_versions: ['test'], index_version: null, index_args: null },
    dataset: { name: kind === 'held-out' ? 'set-h' : 'my set', kind, fair_test_assumed: true },
    totals,
  };
  if (kind === 'held-out') {
    const { index_args: _, ...provenance } = card.bundles_provenance;
    return { ...card, bundles_provenance: provenance };
  }
  return {
    ...card, unseen_faults: null, splits: { by_template: {}, by_fault_type: {}, by_path_length: {}, by_size: {}, by_noise: {} },
    issues: { missing_answers: [], invalid_answers: [], ignored_extra_answers: [] },
    rows: Object.entries(rows).map(([id, r]) => ({ file: nameOf(id), bundle_id: id, kind: 'with_cause', negative_arm: r.kind ? 'inert' : null, ...r })),
  };
}

/** A working folder as a person has it: the bundles, the answers of two tools, and a scorecard. */
function workFolder(): SetFile[] {
  const control = { inert: true };
  return [
    { path: `work/set/${nameOf(IDS.hit)}`, file: makeSampleBundle({ bundleId: IDS.hit }).bytes },
    { path: `work/set/${nameOf(IDS.miss, 'hot_swap')}`, file: makeSampleBundle({ bundleId: IDS.miss }).bytes },
    { path: `work/set/${nameOf(IDS.control, 'negative-inert')}`, file: makeSampleBundle({ bundleId: IDS.control, groundTruthOverride: control }).bytes },
    { path: `work/set/${nameOf(IDS.silent)}`, file: makeSampleBundle({ bundleId: IDS.silent }).bytes },
    { path: `work/answers/${IDS.hit}.answer.json`, file: makeSampleAnswer(IDS.hit) },
    { path: `work/answers/${IDS.miss}.answer.json`, file: makeSampleAnswer(IDS.miss, { suspects: [{ component: 'agent:kyc_agent' }] }) },
    { path: 'work/answers/any name.json', file: makeSampleAnswer(IDS.control) },
    { path: `work/other/${IDS.hit}.json`, file: makeSampleAnswer(IDS.hit, { tool: { name: 'other-tool', version: '2' }, suspects: [{ component: 'nobody' }] }) },
    { path: 'work/card/scorecard.json', file: json(scorecard({ [IDS.hit]: HIT, [IDS.miss]: MISS, [IDS.control]: FALSE_ALARM, [IDS.gone]: HIT, [IDS.silent]: ERROR })) },
    { path: 'work/card/scorecard.md', file: textBytes('# not read') },
  ];
}

/** A blind folder as `rootlab prepare` writes it, with the answer key put beside a case. */
function blindFolder(heldOut: boolean, extra: SetFile[] = []): SetFile[] {
  const sample = makeSampleBundle();
  const cases = [IDS.hit, IDS.miss].map((bundle_id) => ({ bundle_id, target_outcome: 'policy_agent.credit.decision=deny', flow_traces: 2, has_logs: false, has_metrics: false }));
  return [
    { path: 'blind/blind-index.json', file: json({ blind_version: '0.1', projection: 'both', annotated: false, held_out: heldOut, cases }) },
    ...cases.flatMap(({ bundle_id }) => [
      { path: `blind/cases/${bundle_id}/traces.otlp.json`, file: sample.files['traces.otlp.json']! },
      { path: `blind/cases/${bundle_id}/query.json`, file: json({ bundle_id }) },
      { path: `blind/cases/${bundle_id}/ground-truth.json`, file: sample.files['ground-truth.json']! },
    ]),
    ...extra,
  ];
}

const open = (files: SetFile[]) => CaseSet.open('work', files);

describe('CaseSet: what a folder holds (RG-002, RG-016)', () => {
  it('finds the bundles, the answers of each tool and the scorecard, whatever their folders are called', async () => {
    const view = (await open(workFolder())).view(0);
    expect(view).toMatchObject({ kind: 'bundles', heldOut: false, card: 0 });
    expect(view.cards).toHaveLength(1);
    expect(view.cards[0]).toMatchObject({ tool: 'dowhy 0.14.0', heldOut: false, rows: 5 });
    expect(view.tools.map((t) => t.label).sort()).toEqual(['dowhy 0.14.0', 'other-tool 2']);
    // in the order of the bundle ids: the order of the file names would group the faults
    expect(view.cases.map((c) => c.bundleId)).toEqual([IDS.miss, IDS.control, IDS.hit, IDS.gone, IDS.silent]);
    expect(view.cases.map((c) => c.hasBundle)).toEqual([true, true, true, false, true]);
    const dowhy = view.tools.findIndex((t) => t.label.startsWith('dowhy'));
    expect(view.cardTool).toBe(dowhy);
    expect(view.cases.map((c) => c.answers.includes(dowhy))).toEqual([true, true, true, false, false]);
    expect(view.cases[0]!.verdict).toEqual({ kind: 'with_cause', rank: null, serviceRank: null, firstSuspect: 'path' });
  });

  it('tells nothing of the faults: no file name, no index and no arm goes to the page (RG-014)', async () => {
    const index = { index_version: '1.0', tool: 'rootplant', version: 't', args: ['--faults', 'hot_swap'], skipped: [], bundles: [] };
    const set = await open([...workFolder(), { path: 'work/set/index.json', file: json(index) }]);
    for (const view of [set.view(0), set.view(null)]) expect(JSON.stringify(view)).not.toMatch(/stale_cache|hot_swap|negative-|inert|\.zip/);
  });

  it('lists every bundle when there is no scorecard, and says when there is nothing to open', async () => {
    const set = await open(workFolder().filter((f) => !f.path.includes('card')));
    expect(set.view(null).cases.map((c) => [c.bundleId, c.verdict])).toEqual([IDS.miss, IDS.control, IDS.hit, IDS.silent].map((id) => [id, null]));
    await expect(open([{ path: 'x/readme.txt', file: textBytes('hi') }])).rejects.toThrow(/no bundle/);
    await expect(open([])).rejects.toThrow(/no bundle/);
  });

  it('refuses a bundle that index.json says has other bytes, and one that is another bundle than its name says', async () => {
    const bytes = makeSampleBundle({ bundleId: IDS.hit }).bytes;
    const entry = { file: nameOf(IDS.hit), sha256: sha256Hex(bytes), bytes: bytes.length, flow_traces: 2, sync_traces: 1, spans: 6, origin: 'x', path_length: 2, affected_traces: 1, inert: false, target_outcome: 'a.b=c', fault: 'stale_cache', negative: false, seed: 31, template: 'credit', traces: 400 };
    const index = (change: object) => ({ path: 's/index.json', file: json({ index_version: '1.0', tool: 'rootplant', version: 't', args: [], skipped: [], bundles: [{ ...entry, ...change }] }) });
    const zip = { path: `s/${nameOf(IDS.hit)}`, file: bytes };
    const verify = async (files: SetFile[]) => (await open(files)).bundleOf(0);
    await expect(verify([zip, index({})])).resolves.toMatchObject({ expected: IDS.hit });
    await expect(verify([zip, index({ sha256: 'b'.repeat(64) })])).rejects.toThrow(/index\.json/);
    await expect(verify([zip, index({ bytes: 5 })])).rejects.toThrow(/index\.json/);
  });

  it('passes over what is not an answer or a scorecard, and says when a scorecard does not hold to its schema', async () => {
    const set = await open([
      ...workFolder(),
      { path: 'work/package.json', file: json({ name: 'x' }) },
      { path: 'work/broken.json', file: textBytes('{') },
      { path: 'work/old/scorecard.json', file: json({ scorecard_version: '0.1', tool: 5 }) },
    ]);
    expect(set.view(0).cards).toHaveLength(1);
    expect(set.view(0).notes.join(' ')).toMatch(/old\/scorecard\.json/);
  });
});

describe('Held-out (RG-017)', () => {
  it('RG-ACC-016: never reads a ground-truth.json of a blind folder, nor a bundle beside it, and keeps no row', async () => {
    const reads: string[] = [];
    const watched = (files: SetFile[]) =>
      files.map(({ path, file }) => {
        const bytes = file as Uint8Array;
        const read = () => {
          reads.push(path);
          return Promise.resolve(bytes.slice().buffer);
        };
        return { path, file: { size: bytes.length, arrayBuffer: read } as unknown as Blob };
      });
    const bundle = { path: `blind/${nameOf(IDS.hit)}`, file: makeSampleBundle({ bundleId: IDS.hit }).bytes };
    const card = { path: 'blind/scorecard.json', file: json(scorecard({ [IDS.hit]: HIT })) };
    const set = await CaseSet.open('blind', watched(blindFolder(true, [bundle, card])));
    const view = set.view(0);
    expect(view).toMatchObject({ kind: 'blind', heldOut: true });
    expect(view.cases.map((c) => [c.bundleId, c.verdict])).toEqual([[IDS.miss, null], [IDS.hit, null]]);
    await set.blindOf(0);
    expect(reads.filter((p) => /ground-truth|\.zip/.test(p))).toEqual([]);
  });

  it('shows the totals of a held-out scorecard and has no rows to open (RG-ACC-011)', async () => {
    const set = await open([{ path: 'c/scorecard.json', file: json(scorecard({ [IDS.hit]: HIT }, undefined, 'held-out')) }]);
    const view = set.view(0);
    expect(view.heldOut).toBe(true);
    expect(view.cards[0]).toMatchObject({ heldOut: true, rows: 0 });
    expect(view.cards[0]!.totals.with_cause.n).toBe(1);
    expect(view.cases).toEqual([]);
  });
});

describe('Cases in the page (RG-016, RG-017, RG-ACC-002, RG-ACC-010, RG-ACC-011)', () => {
  afterEach(() => document.body.replaceChildren());
  const settle = () => new Promise((r) => setTimeout(r, 25));
  const mount = async (files: SetFile[]) => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadFolder('work', files);
    const shown = (el: Element | null): boolean => el !== null && el.closest('[hidden]') === null;
    const button = (name: RegExp) => [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '') && shown(b));
    return {
      host, app, shown, button,
      press: async (name: RegExp) => {
        button(name)!.click();
        await settle();
      },
      row: (id: string) => host.querySelector<HTMLButtonElement>(`[data-case="${id}"]`)!,
      openRow: async (id: string) => {
        host.querySelector<HTMLButtonElement>(`[data-case="${id}"]`)!.click();
        await settle();
      },
      status: () => host.querySelector('.rg-banner')!.textContent!,
      answer: () => host.querySelector('[data-section="tool-answer"]')!.textContent!,
    };
  };

  it('opens the bundle and the answer of a row, with the key hidden, and goes back and on', async () => {
    const p = await mount(workFolder());
    expect(p.host.querySelectorAll('[data-case]')).toHaveLength(5);
    expect(p.host.textContent).toContain('AC@1');
    expect(p.host.outerHTML).not.toMatch(/stale_cache|hot_swap|negative-inert/);

    await p.openRow(IDS.miss);
    expect(p.status()).toContain(IDS.miss);
    expect(p.answer()).toContain('agent:kyc_agent');
    expect(p.host.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
    expect(p.host.outerHTML).not.toMatch(/SECRET_CANARY|hot_swap/);
    await p.app.setKeyVisible(true);
    expect(p.answer()).toContain('harmed');
    expect(p.answer()).not.toContain('Differs from the scorecard');

    // the next case opens with its key hidden again
    await p.press(/^Next/);
    expect(p.status()).toContain(IDS.control);
    expect(p.host.outerHTML).not.toContain('SECRET_CANARY');
    await p.press(/All test cases/);
    expect(p.shown(p.row(IDS.hit))).toBe(true);
    expect(p.row(IDS.control).closest('[aria-current="true"]')).not.toBeNull();
  });

  it('RG-ACC-011: says which file is missing, and opens nothing else', async () => {
    const p = await mount(workFolder());
    await p.openRow(IDS.gone);
    expect(p.status()).toContain(nameOf(IDS.gone));
    expect(p.status()).toMatch(/not in the folder/);
    expect(p.shown(p.row(IDS.gone))).toBe(true);
    // the bundle is there and the answer is not: the bundle opens, and no other answer does
    await p.openRow(IDS.silent);
    expect(p.status()).toMatch(/no answer of dowhy 0\.14\.0/);
    expect(p.answer()).toContain("No tool's answer yet");
  });

  it('finds the misses: the filters count the rows, and Next goes through what is left', async () => {
    const p = await mount(workFolder());
    expect(p.button(/^All/)!.textContent).toBe('All (5)');
    await p.press(/^Missed \(1\)$/);
    expect([...p.host.querySelectorAll('[data-case]')].map((r) => r.getAttribute('data-case'))).toEqual([IDS.miss]);
    await p.openRow(IDS.miss);
    expect((p.button(/^Next/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says when the answer in the folder is not the one that was scored', async () => {
    const files = workFolder().map((f) => (f.path.endsWith(`answers/${IDS.miss}.answer.json`) ? { ...f, file: makeSampleAnswer(IDS.miss) } : f));
    const p = await mount(files);
    await p.openRow(IDS.miss);
    expect(p.answer()).not.toContain('Differs');
    await p.app.setKeyVisible(true);
    expect(p.answer()).toContain('Differs from the scorecard');
  });

  it('shows another tool beside the bundles, and a scorecard added from another place', async () => {
    const p = await mount(workFolder().filter((f) => !f.path.includes('card')));
    const tools = p.host.querySelector<HTMLSelectElement>('[aria-label="Answers of"]')!;
    tools.value = [...tools.options].find((o) => o.textContent!.startsWith('other-tool'))!.value;
    tools.dispatchEvent(new Event('change', { bubbles: true }));
    await p.openRow(IDS.hit);
    expect(p.answer()).toContain('other-tool 2');
    await p.app.loadScorecard('scorecard.json', json(scorecard({ [IDS.hit]: HIT })));
    expect(p.host.querySelectorAll('[data-case]')).toHaveLength(1);
    expect(p.host.textContent).toContain('AC@1');
  });

  it('RG-ACC-002: a held-out folder shows no key and no class, and every view says held-out', async () => {
    const answer = { path: 'blind/answers/a.json', file: makeSampleAnswer(IDS.hit) };
    const p = await mount(blindFolder(true, [answer]));
    const heldOut = () => [...p.host.querySelectorAll('[data-held-out]')].some((el) => p.shown(el) && /held-out/i.test(el.textContent!));
    expect(heldOut()).toBe(true);
    await p.openRow(IDS.hit);
    expect(heldOut()).toBe(true);
    expect(p.host.querySelector(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)).not.toBeNull();
    expect(p.answer()).toContain('tool:bureau_feed_sync');
    expect(p.shown(p.host.querySelector('[role="switch"]'))).toBe(false);
    await p.app.setKeyVisible(true);
    expect(p.host.querySelector('[data-suspect-class], [data-reading]')).toBeNull();
    expect(p.host.outerHTML).not.toContain('SECRET_CANARY');
    // another file ends it
    await p.app.loadBundleBytes('b.zip', makeSampleBundle().bytes);
    expect(heldOut()).toBe(false);
    expect(p.shown(p.host.querySelector('[role="switch"]'))).toBe(true);
  });

  it('draws a long list a part at a time, and whole, and goes back to a case far down in it', async () => {
    const idAt = (i: number) => i.toString(16).padStart(12, '0');
    const rows = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [idAt(i), i % 3 ? MISS : HIT]));
    const p = await mount([{ path: 'w/scorecard.json', file: json(scorecard(rows)) }, { path: `w/${nameOf(idAt(450))}`, file: makeSampleBundle({ bundleId: idAt(450) }).bytes }]);
    const lines = () => [...p.host.querySelectorAll('[data-case]')].map((r) => r.getAttribute('data-case'));
    const whole = async () => {
      for (let i = 0; i < 60 && p.host.querySelectorAll('[data-case]').length < 500; i++) await settle();
    };
    await whole();
    expect(lines()).toEqual(Array.from({ length: 500 }, (_, i) => idAt(i)));
    p.button(/^Missed/)!.click();
    expect(lines()).toHaveLength(40);
    p.button(/^All/)!.click();
    await whole();
    expect(new Set(lines()).size).toBe(500);
    await p.openRow(idAt(450));
    p.button(/All test cases/)!.click();
    expect(document.activeElement).toBe(p.row(idAt(450)));
    await whole();
    expect(lines()).toHaveLength(500);
  });

  it('RG-021: the cases pass axe, and a blind folder that is not held out opens without a key', async () => {
    const p = await mount(workFolder());
    expect((await axe.run(p.host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    await p.openRow(IDS.hit);
    expect((await axe.run(p.host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    const blind = await mount(blindFolder(false));
    await blind.openRow(IDS.hit);
    expect(blind.shown(blind.host.querySelector('[role="switch"]'))).toBe(false);
    expect(blind.host.querySelector('[data-held-out]:not([hidden])')).toBeNull();
  });
});

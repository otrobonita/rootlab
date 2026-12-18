/**
 * The cases of an opened folder (RG-016): the totals of a scorecard, a line for each case, and filters on how the tool did.
 * It draws what the worker gives and asks the app for the rest. A line names its bundle by id only (RG-014).
 */

import type { CardView, CaseRow, SetView } from '../core/types.ts';
import { el } from './dom.ts';

export interface CasesHooks {
  /** The info icon of a section. */
  icon(section: 'cases' | 'scorecard'): HTMLElement;
  /** A line was chosen. */
  open(at: number): void;
  /** Another scorecard was chosen, or none. */
  card(card: number | null): void;
  addCard(): void;
}

export interface CasesView {
  section: HTMLElement;
  show(view: SetView): void;
  /** Marks the case that is open, or none. */
  mark(at: number | null): void;
  /** The case before or after one, among the lines that show. */
  beside(at: number, step: 1 | -1): number | null;
  /** "Case 3 of 30" among the lines that show. */
  place(at: number): string;
  /** The tool whose answers open with a case. */
  tool(): number | null;
  focus(at: number | null): void;
}

type Verdict = NonNullable<CaseRow['verdict']>;
const withCause = (test: (v: Verdict) => boolean) => (v: Verdict) => v.kind === 'with_cause' && test(v);

/** How a tool did on a case, in the order a reader looks for trouble. A case can be in more than one. */
const FILTERS: Array<{ id: string; label: string; keeps: (v: Verdict) => boolean }> = [
  { id: 'found', label: 'Found first', keeps: withCause((v) => v.rank === 1) },
  { id: 'later', label: 'Found later', keeps: withCause((v) => v.rank !== null && v.rank > 1) },
  { id: 'missed', label: 'Missed', keeps: withCause((v) => v.rank === null && v.firstSuspect !== 'error') },
  { id: 'misled', label: 'Misled', keeps: withCause((v) => v.firstSuspect === 'decoy') },
  { id: 'alarm', label: 'False alarms', keeps: (v) => v.kind === 'negative_control' && v.firstSuspect === 'other' },
  { id: 'error', label: 'Errors', keeps: (v) => v.firstSuspect === 'error' },
];

const FIRST: Record<Verdict['firstSuspect'], string> = {
  cause: 'the root cause',
  cause_service: 'the right service',
  path: 'a harmed step',
  decoy: 'a false lead',
  other: 'not involved',
  nothing_found: 'nothing found',
  error: 'error',
};

function outcome(v: Verdict): { text: string; badge: string } {
  if (v.firstSuspect === 'error') return { text: 'error', badge: 'rg-badge rg-badge-error' };
  if (v.kind === 'negative_control') {
    return v.firstSuspect === 'other' ? { text: 'false alarm', badge: 'rg-badge rg-badge-error' } : { text: 'right: nothing to find', badge: 'rg-badge rg-badge-flow' };
  }
  if (v.rank === 1) return { text: 'found first', badge: 'rg-badge rg-badge-flow' };
  if (v.rank !== null) return { text: `found at rank ${v.rank}`, badge: 'rg-badge' };
  return { text: v.firstSuspect === 'decoy' ? 'misled' : 'missed', badge: 'rg-badge rg-badge-decoy' };
}

/** The name of a case on the page: its bundle id, or its place when the file name holds none. */
export const caseName = (row: CaseRow, at: number): string => row.bundleId ?? `no id, number ${at + 1}`;

/** Lines drawn at once: more than a screen holds. The rest follow a part at a time, so that a long list never holds the page up. */
const AT_ONCE = 40;

let mounted = 0;

export function createCasesView(hooks: CasesHooks): CasesView {
  const uid = `rg-cases-${++mounted}`;
  const section = el('section', 'rp-module rg-cases');
  section.dataset.section = 'cases';
  section.hidden = true;
  const title = el('h2', 'rp-section-title');
  title.id = `${uid}-title`;
  section.setAttribute('aria-labelledby', title.id);
  const about = el('p', 'rg-muted');
  const notes = el('ul', 'rg-case-notes');

  const labelled = (text: string, field: HTMLSelectElement): HTMLLabelElement => {
    const label = el('label', 'rg-case-field');
    field.setAttribute('aria-label', text);
    label.append(el('span', '', text), field);
    return label;
  };
  const cardSelect = el('select', 'rg-field');
  const toolSelect = el('select', 'rg-field');
  const cardField = labelled('Scorecard', cardSelect);
  const toolField = labelled('Answers of', toolSelect);
  const addCardBtn = el('button', 'rp-btn', 'Add scorecard (.json)');
  addCardBtn.type = 'button';
  addCardBtn.addEventListener('click', () => hooks.addCard());
  const controls = el('div', 'rg-case-controls');
  controls.append(cardField, toolField, addCardBtn);

  const totals = el('dl', 'rg-totals');
  const filterBar = el('div', 'rg-filter-bar');
  filterBar.setAttribute('role', 'group');
  filterBar.setAttribute('aria-label', 'Show test cases');
  const scroller = el('div', 'rg-table-wrap rg-case-list');
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', 'Test cases');
  const header = el('div', 'rp-section-header');
  header.append(title, hooks.icon('cases'));
  const cardHead = el('div', 'rg-card-head');
  cardHead.append(el('h3', 'rg-panel-sub', 'Scorecard'), hooks.icon('scorecard'));
  section.append(header, about, notes, controls, cardHead, totals, filterBar, scroller);

  let view: SetView | null = null;
  let filter = 'all';
  let shown: number[] = [];
  let open: number | null = null;
  let tool: number | null = null;
  /** Draws the next lines of the list, and says whether there are more; null when all are drawn. */
  let drawMore: (() => boolean) | null = null;

  cardSelect.addEventListener('change', () => hooks.card(cardSelect.value === '' ? null : Number(cardSelect.value)));
  toolSelect.addEventListener('change', () => {
    tool = toolSelect.value === '' ? null : Number(toolSelect.value);
    renderRows();
  });

  const option = (value: string, text: string): HTMLOptionElement => {
    const o = el('option', '', text.length > 120 ? `${text.slice(0, 119)}…` : text);
    o.value = value;
    return o;
  };

  function renderTotals(card: CardView | null): void {
    totals.hidden = card === null;
    cardHead.hidden = card === null;
    if (!card) return;
    const { with_cause: w, negative_controls: n } = card.totals;
    const pc = (x: number) => `${(x * 100).toFixed(1)} %`;
    type Share = typeof w.ac_at_1;
    // a share always with its count and its interval (RF-010)
    const share = (s: Share): string => (s === null ? 'no test case' : `${pc(s.share)} · ${s.count}/${s.total} · ${pc(s.wilson_95[0])} to ${pc(s.wilson_95[1])}`);
    const figures: Array<[string, string]> = [
      ['AC@1', share(w.ac_at_1)],
      ['AC@3', share(w.ac_at_3)],
      ['MRR', w.mrr === null ? 'no test case' : w.mrr.toFixed(3)],
      ['Misled', share(w.misled)],
      ['On the path', share(w.on_the_path)],
      ['Nothing found', share(w.nothing_found)],
      ['Error', share(w.error)],
      ['False alarms', share(n.false_alarms)],
    ];
    totals.replaceChildren(
      ...figures.map(([name, value]) => {
        const box = el('div');
        box.append(el('dt', '', name), el('dd', 'rg-mono', value));
        return box;
      }),
    );
  }

  function renderFilters(): void {
    const verdicts = view?.cases.map((c) => c.verdict).filter((v): v is Verdict => v !== null) ?? [];
    filterBar.hidden = verdicts.length === 0;
    if (verdicts.length === 0) filter = 'all';
    const counts = [{ id: 'all', label: 'All', n: view?.cases.length ?? 0 }, ...FILTERS.map((f) => ({ id: f.id, label: f.label, n: verdicts.filter(f.keeps).length }))];
    filterBar.replaceChildren(
      ...counts
        .filter((f) => f.id === 'all' || f.n > 0 || f.id === filter)
        .map((f) => {
          const btn = el('button', 'rp-btn', `${f.label} (${f.n})`);
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(filter === f.id));
          btn.addEventListener('click', () => {
            filter = f.id;
            renderFilters();
            renderRows();
            filterBar.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
          });
          return btn;
        }),
    );
  }

  function renderRows(): void {
    drawMore = null;
    scroller.replaceChildren();
    const current = view;
    if (!current) return;
    const keeps = FILTERS.find((f) => f.id === filter)?.keeps;
    shown = current.cases.flatMap((c, at) => (!keeps || (c.verdict && keeps(c.verdict)) ? [at] : []));
    if (shown.length === 0) {
      const card = current.card === null ? null : current.cards[current.card]!;
      scroller.append(el('p', 'rg-muted', card?.heldOut ? 'A held-out scorecard holds totals only: there is no test case to open.' : 'There is no test case to show.'));
      return;
    }
    const hasVerdict = current.cases.some((c) => c.verdict);
    const table = el('table', 'rg-table');
    const head = el('tr');
    for (const name of ['Test case', ...(hasVerdict ? ['Result', 'First suspect', 'Rank', 'Service rank'] : []), 'Files']) {
      const th = el('th', '', name);
      th.scope = 'col';
      head.append(th);
    }
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    const line = (at: number): HTMLTableRowElement => {
      const c = current.cases[at]!;
      const tr = el('tr');
      if (at === open) tr.setAttribute('aria-current', 'true');
      const name = el('td');
      const btn = el('button', 'rp-btn rg-mono', caseName(c, at));
      btn.type = 'button';
      btn.dataset.case = c.bundleId ?? String(at);
      btn.addEventListener('click', () => hooks.open(at));
      name.append(btn);
      tr.append(name);
      if (hasVerdict) {
        const v = c.verdict;
        const result = el('td');
        if (v) {
          const { text, badge } = outcome(v);
          result.append(el('span', badge, text));
        }
        const rank = (r: number | null | undefined) => el('td', 'rg-mono', r === null || r === undefined ? '–' : String(r));
        tr.append(result, el('td', '', v ? FIRST[v.firstSuspect] : '–'), rank(v?.rank), rank(v?.serviceRank));
      }
      const missing = [...(c.hasBundle ? [] : [current.kind === 'blind' ? 'no traces' : 'no bundle']), ...(tool !== null && !c.answers.includes(tool) ? ['no answer'] : [])];
      tr.append(el('td', missing.length ? '' : 'rg-muted', missing.length ? missing.join(', ') : 'all there'));
      return tr;
    };
    const lines = shown;
    let drawn = 0;
    const more = (): boolean => {
      body.append(...lines.slice(drawn, drawn + AT_ONCE).map(line));
      drawn += AT_ONCE;
      return drawn < lines.length;
    };
    table.append(thead, body);
    scroller.append(table);
    if (!more()) return;
    drawMore = more;
    const follow = () => {
      if (drawMore !== more) return;
      if (more()) requestAnimationFrame(follow);
      else drawMore = null;
    };
    requestAnimationFrame(follow);
  }

  return {
    section,
    show(next) {
      const sameSet = view !== null && view.name === next.name && view.tools.length === next.tools.length;
      view = next;
      open = null;
      const card = next.card === null ? null : next.cards[next.card]!;
      tool = next.cardTool ?? (card ? null : sameSet && tool !== null ? tool : next.tools.length > 0 ? 0 : null);
      title.textContent = next.name.length > 120 ? `${next.name.slice(0, 119)}…` : next.name;
      about.textContent = card
        ? `${card.tool}${card.adapter ? ` through ${card.adapter}` : ''}, scored by ${card.scorer}, rules ${card.scoringVersion}${card.set ? `, on the set ${card.set}` : ''}.`
        : `${next.cases.length} ${next.kind === 'blind' ? 'blind test cases: the telemetry a tool was given, with no answer key' : 'bundles, each with its answer key hidden'}.`;
      notes.replaceChildren(...next.notes.map((n) => el('li', '', n)));
      notes.hidden = next.notes.length === 0;
      cardSelect.replaceChildren(option('', 'none: every test case of the folder'), ...next.cards.map((c, i) => option(String(i), `${c.tool} · ${c.label}`)));
      cardSelect.value = next.card === null ? '' : String(next.card);
      cardField.hidden = next.cards.length === 0;
      toolSelect.replaceChildren(option('', 'no tool'), ...next.tools.map((t, i) => option(String(i), t.label)));
      toolSelect.value = tool === null ? '' : String(tool);
      // the answers beside a scorecard are those of its tool
      toolSelect.disabled = card !== null;
      toolField.hidden = next.tools.length === 0;
      renderTotals(card);
      renderFilters();
      renderRows();
      scroller.scrollTop = 0;
    },
    mark(at) {
      open = at;
      renderRows();
    },
    beside: (at, step) => shown[shown.indexOf(at) + step] ?? null,
    place: (at) => `Test case ${shown.indexOf(at) + 1} of ${shown.length}`,
    tool: () => tool,
    focus(at) {
      const line = at === null ? -1 : shown.indexOf(at);
      const drawnLines = () => [...scroller.querySelectorAll<HTMLButtonElement>('[data-case]')];
      while (drawMore && drawnLines().length <= line) if (!drawMore()) drawMore = null;
      const target = line < 0 ? null : drawnLines()[line];
      target?.scrollIntoView?.({ block: 'center' });
      (target ?? scroller).focus();
    },
  };
}

/**
 * Inspector (RP-UX-073): the panel's screen area. One window with two views, picked by tabs:
 *
 * - **Timeline**: the causal timeline of the scenario, before anything is generated (scope.ts).
 * - **Traces**: up to four traces from the generated dataset, one at a time, each drawn as a fabric with numbered agent
 *   nodes, arcs and a barrier (RP-UX-071). Clicking an agent's name draws that agent's own steps, with a button back to
 *   the whole trace. Dragging the graph only turns it. A legend under the graph explains every graphic element.
 *
 * The Inspector owns one element that lives across panel re-renders: the app moves it into the rebuilt section instead of
 * building it again, so a graph keeps its WebGL drawing while knobs, menus and status lines re-render around it.
 * Designer view only: it reads the scenario and the generated dataset, writes nothing, and is never part of the download.
 * The drawing module is loaded on first use. Without WebGL, the graph shows a short note and the texts stay.
 */

import type { Bundle, Scenario } from '../core/types.ts';
import { renderScopePreview } from './scope.ts';
import {
  buildAgentView,
  buildGraphSet,
  GRAPH_LEGEND,
  plainDescription,
  type GraphKind,
  type GraphSet,
  type GraphTrace,
} from './trace-graph-data.ts';
import type { GraphStage, GraphStageOptions } from './trace-graph-scene.ts';

export type GraphStageLoader = (
  items: Array<{ el: HTMLElement; trace: GraphTrace }>,
  options: GraphStageOptions,
) => Promise<GraphStage>;

const loadDefaultStage: GraphStageLoader = async (items, options) => {
  const { mountGraphStage } = await import('./trace-graph-scene.ts');
  return mountGraphStage(items, options);
};

export const GRAPHS_UNAVAILABLE_TEXT =
  'This graph needs WebGL, which is not available here. The text below describes what it shows.';

export const GRAPHS_NO_DATASET_TEXT =
  'Generate a dataset first. The graphs are drawn from the traces in the dataset you generate.';
export const GRAPHS_NO_TRACES_TEXT =
  'This dataset has no trace of the agent flow to draw. Generate a dataset with at least one flow trace.';

/** Short names for the trace picker. */
export const GRAPH_KIND_LABEL: Record<GraphKind, string> = {
  baseline: 'Baseline',
  llm: 'Model call',
  denial: 'Denial',
  error: 'Tool error',
};

export type InspectorView = 'timeline' | 'traces';

interface CardActions {
  /** Draw the agent with this number from the whole trace on its own. */
  pick: (agentNumber: number) => void;
  /** Go back to the whole trace. */
  back: () => void;
}

export class InspectorController {
  /** The Inspector's body: tabs and the two views. The app appends this same element on every render. */
  readonly element: HTMLElement;

  private view: InspectorView = 'timeline';
  private readonly tabs: Record<InspectorView, HTMLButtonElement>;
  private readonly panels: Record<InspectorView, HTMLElement>;

  private bundle: Bundle | null = null;
  private set: GraphSet | null = null;
  private selected = 0;
  /** What the traces view shows now: the selected whole trace, or one agent of it. */
  private shown: GraphTrace | null = null;
  private screen: HTMLElement | null = null;

  private stage: GraphStage | null = null;
  /** Changes whenever the drawing is replaced or stopped, so a stage that finishes loading after that is thrown away. */
  private session = 0;

  constructor(private loadStage: GraphStageLoader = loadDefaultStage) {
    this.element = document.createElement('div');
    this.element.className = 'rp-inspector';

    const tablist = document.createElement('div');
    tablist.className = 'rp-inspector-tabs';
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Inspector view');

    const makeTab = (view: InspectorView, label: string): HTMLButtonElement => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'rp-inspector-tab';
      tab.id = `rp-inspector-tab-${view}`;
      tab.dataset.focusKey = `inspector-tab-${view}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `rp-inspector-panel-${view}`);
      tab.textContent = label;
      tab.addEventListener('click', () => this.setView(view));
      return tab;
    };
    this.tabs = { timeline: makeTab('timeline', 'Timeline'), traces: makeTab('traces', 'Traces') };
    tablist.append(this.tabs.timeline, this.tabs.traces);

    // Arrow keys move between the tabs and show the tab they land on (WAI-ARIA tabs, automatic activation)
    tablist.addEventListener('keydown', (ev) => {
      const order: InspectorView[] = ['timeline', 'traces'];
      const at = order.indexOf(this.view);
      let next: InspectorView | null = null;
      if (ev.key === 'ArrowRight') next = order[(at + 1) % order.length];
      else if (ev.key === 'ArrowLeft') next = order[(at - 1 + order.length) % order.length];
      else if (ev.key === 'Home') next = order[0];
      else if (ev.key === 'End') next = order[order.length - 1];
      if (!next) return;
      ev.preventDefault();
      this.setView(next);
      this.tabs[next].focus();
    });

    const makePanel = (view: InspectorView): HTMLElement => {
      const panel = document.createElement('div');
      panel.className = `rp-inspector-panel rp-inspector-${view}`;
      panel.id = `rp-inspector-panel-${view}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', `rp-inspector-tab-${view}`);
      return panel;
    };
    this.panels = { timeline: makePanel('timeline'), traces: makePanel('traces') };

    this.element.append(tablist, this.panels.timeline, this.panels.traces);
    this.applyView();
    this.renderTraces();
  }

  getView(): InspectorView {
    return this.view;
  }

  /** Called on every panel render: redraws the timeline, and the traces only when the dataset changed. */
  update(scenario: Scenario, bundle: Bundle | null): void {
    this.panels.timeline.replaceChildren(renderScopePreview(scenario));
    if (bundle === this.bundle) return;
    this.bundle = bundle;
    this.set = bundle ? buildGraphSet(bundle) : null;
    const count = this.set?.traces.length ?? 0;
    this.selected = Math.min(this.selected, Math.max(0, count - 1));
    this.shown = this.set?.traces[this.selected] ?? null;
    this.tabs.traces.textContent = count > 0 ? `Traces (${count})` : 'Traces';
    this.renderTraces();
  }

  setView(view: InspectorView): void {
    if (view === this.view) return;
    this.view = view;
    this.applyView();
    if (view === 'traces') this.startStage();
    else this.stopStage();
  }

  dispose(): void {
    this.stopStage();
  }

  private applyView(): void {
    for (const view of ['timeline', 'traces'] as InspectorView[]) {
      const on = view === this.view;
      this.tabs[view].setAttribute('aria-selected', String(on));
      this.tabs[view].tabIndex = on ? 0 : -1;
      this.panels[view].hidden = !on;
    }
  }

  private selectTrace(index: number): void {
    const trace = this.set?.traces[index];
    if (!trace) return;
    this.selected = index;
    this.shown = trace;
    this.renderTraces();
    this.panels.traces.querySelector<HTMLElement>(`[data-trace-index="${index}"]`)?.focus();
  }

  /** Shows the selected whole trace (`agentNumber` null) or one agent of it. */
  private showAgent(agentNumber: number | null): void {
    const whole = this.set?.traces[this.selected];
    if (!whole || !this.bundle) return;
    const shown = agentNumber === null ? whole : buildAgentView(this.bundle, whole, agentNumber);
    if (!shown) return;
    const previous = this.shown?.agent?.number ?? null;
    this.shown = shown;
    this.renderTraces();
    // Keep focus where the user can use it: the way back, or the agent they came from
    const panel = this.panels.traces;
    const target =
      agentNumber === null
        ? panel.querySelector<HTMLElement>(`[data-agent-number="${previous}"]`) ??
          panel.querySelector<HTMLElement>('.rp-graph-agent-pick')
        : panel.querySelector<HTMLElement>('.rp-graph-back');
    target?.focus();
  }

  private renderTraces(): void {
    const panel = this.panels.traces;
    this.screen = null;
    panel.replaceChildren();

    const note = (text: string): void => {
      const p = document.createElement('p');
      p.className = 'rp-inspector-note';
      p.textContent = text;
      panel.appendChild(p);
    };

    if (!this.set) {
      note(GRAPHS_NO_DATASET_TEXT);
    } else if (this.set.traces.length === 0 || !this.shown) {
      note(GRAPHS_NO_TRACES_TEXT);
    } else {
      const bar = document.createElement('div');
      bar.className = 'rp-inspector-bar';

      // One button per trace, like the station keys of a radio: the pressed one is shown
      const picker = document.createElement('div');
      picker.className = 'rp-inspector-picker';
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', 'Trace to show');
      this.set.traces.forEach((trace, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rp-inspector-pick';
        btn.dataset.traceIndex = String(index);
        btn.dataset.focusKey = `inspector-trace-${index}`;
        btn.setAttribute('aria-pressed', String(index === this.selected));
        btn.textContent = GRAPH_KIND_LABEL[trace.kind];
        btn.title = trace.title;
        btn.addEventListener('click', () => this.selectTrace(index));
        picker.appendChild(btn);
      });

      const count = document.createElement('p');
      count.className = 'rp-inspector-count';
      const shownCount = this.set.traces.length === 1 ? '1 trace' : `${this.set.traces.length} traces`;
      count.textContent = `${shownCount} of ${this.set.flowTraceCount} runs · preview only, not in the zip`;

      bar.append(picker, count);
      const { card, screen } = buildGraphCard(this.shown, {
        pick: (n) => this.showAgent(n),
        back: () => this.showAgent(null),
      });
      this.screen = screen;
      panel.append(bar, card);
    }

    if (this.view === 'traces') this.startStage();
  }

  /** Draws the graph that is shown now. A stage still loading or drawn before is thrown away first. */
  private startStage(): void {
    this.stopStage();
    const session = this.session;
    const el = this.screen;
    const trace = this.shown;
    if (!el || !trace) return;
    const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.loadStage([{ el, trace }], { animate }).then(
      (stage) => {
        if (session !== this.session) {
          stage.dispose();
          return;
        }
        this.stage = stage;
      },
      () => {
        if (session !== this.session) return;
        const p = document.createElement('p');
        p.className = 'rp-graph-unavailable';
        p.textContent = GRAPHS_UNAVAILABLE_TEXT;
        el.prepend(p);
      },
    );
  }

  private stopStage(): void {
    this.session++;
    this.stage?.dispose();
    this.stage = null;
  }
}

/** Whether the legend is unfolded; kept for the page, so a new trace keeps the reader's choice. */
let legendOpen = false;

/** One trace: title, the graph with its numbers and agent list beside it, the text, and the legend. */
export function buildGraphCard(trace: GraphTrace, actions: CardActions): { card: HTMLElement; screen: HTMLElement } {
  const card = document.createElement('section');
  card.className = 'rp-graph-card';
  card.dataset.traceId = trace.id;
  card.setAttribute('aria-label', `Trace ${trace.id}`);

  const head = document.createElement('div');
  head.className = 'rp-graph-head';
  const id = document.createElement('span');
  id.className = 'rp-graph-id';
  id.textContent = `Trace ${trace.id}`;
  const name = document.createElement('h3');
  name.textContent = trace.title;
  head.append(id, name);
  if (trace.agent) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'rp-btn rp-graph-back';
    back.textContent = 'Show the whole trace';
    back.addEventListener('click', () => actions.back());
    head.appendChild(back);
  }

  const metrics = document.createElement('dl');
  metrics.className = 'rp-graph-metrics';
  for (const metric of trace.metrics) {
    const pair = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = metric.label;
    const dd = document.createElement('dd');
    dd.textContent = metric.value;
    pair.append(dt, dd);
    metrics.appendChild(pair);
  }

  // The graph is a picture with a text alternative. It takes focus so the arrow keys can turn it.
  const screen = document.createElement('div');
  screen.className = 'rp-graph-screen';
  screen.tabIndex = 0;
  screen.setAttribute('role', 'img');
  screen.setAttribute('aria-label', `Graph of trace ${trace.id}, ${trace.title}. ${plainDescription(trace)}`);
  const hud = document.createElement('div');
  hud.className = 'rp-graph-hud';
  hud.setAttribute('aria-hidden', 'true');
  const focus = document.createElement('span');
  focus.textContent = trace.focus;
  const hint = document.createElement('span');
  hint.textContent = 'Drag to turn';
  hud.append(focus, hint);
  screen.appendChild(hud);

  const desc = document.createElement('p');
  desc.className = 'rp-graph-desc';
  trace.description.split('`').forEach((part, index) => {
    if (index % 2 === 1) {
      const code = document.createElement('code');
      code.textContent = part;
      desc.appendChild(code);
    } else if (part) {
      desc.appendChild(document.createTextNode(part));
    }
  });

  // The legend: what each graphic element means. The same for every trace, so it folds away to keep the window short.
  const legend = document.createElement('details');
  legend.className = 'rp-graph-legend';
  legend.open = legendOpen;
  legend.addEventListener('toggle', () => {
    legendOpen = legend.open;
  });
  const legendTitle = document.createElement('summary');
  legendTitle.className = 'rp-graph-legend-title';
  legendTitle.textContent = 'Legend';
  const legendList = document.createElement('dl');
  legendList.className = 'rp-graph-legend-list';
  for (const item of GRAPH_LEGEND) {
    const dt = document.createElement('dt');
    const mark = document.createElement('span');
    mark.className = `rp-graph-mark rp-graph-mark-${item.mark}`;
    mark.setAttribute('aria-hidden', 'true');
    dt.append(mark, document.createTextNode(item.term));
    const dd = document.createElement('dd');
    dd.textContent = item.meaning;
    legendList.append(dt, dd);
  }
  legend.append(legendTitle, legendList);

  // Every node by number and name, so no value rests on colour or position alone. In a whole trace the name
  // is a button that shows that agent on its own; the number and the detail are plain text.
  const agents = document.createElement('ul');
  agents.className = 'rp-graph-agents';
  agents.setAttribute(
    'aria-label',
    trace.agent ? `Steps of ${trace.agent.name} in trace ${trace.id}` : `Agents in trace ${trace.id}`,
  );
  for (const entry of trace.legend) {
    const li = document.createElement('li');
    const num = document.createElement('span');
    num.className = 'rp-graph-agent-num';
    num.textContent = String(entry.number);
    const detail = document.createElement('span');
    detail.className = 'rp-graph-agent-detail';
    detail.textContent = entry.detail;
    if (trace.agent) {
      const who = document.createElement('span');
      who.className = 'rp-graph-agent-name';
      who.textContent = entry.name;
      li.append(num, who, detail);
    } else {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'rp-graph-agent-pick';
      pick.dataset.agentNumber = String(entry.number);
      const who = document.createElement('span');
      who.className = 'rp-graph-agent-name';
      who.textContent = entry.name;
      pick.append(who);
      pick.addEventListener('click', () => actions.pick(entry.number));
      li.append(num, pick, detail);
    }
    agents.appendChild(li);
  }

  // The graph and its agent list side by side, so the numbers in the picture sit next to their names
  const body = document.createElement('div');
  body.className = 'rp-graph-body';
  const side = document.createElement('div');
  side.className = 'rp-graph-side';
  side.append(metrics, agents);
  body.append(screen, side);

  card.append(head, body, desc, legend);
  return { card, screen };
}

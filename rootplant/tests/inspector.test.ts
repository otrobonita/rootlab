// @vitest-environment jsdom
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateBundle } from '../src/core/generator';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { Bundle } from '../src/core/types.ts';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';
import {
  GRAPH_KIND_LABEL,
  GRAPHS_NO_DATASET_TEXT,
  GRAPHS_NO_TRACES_TEXT,
  GRAPHS_UNAVAILABLE_TEXT,
  InspectorController,
  type GraphStageLoader,
} from '../src/ui/inspector.ts';
import {
  buildAgentView,
  buildGraphSet,
  GRAPH_LEGEND,
  MAX_GRAPH_AGENTS,
  plainDescription,
  type GraphSet,
} from '../src/ui/trace-graph-data.ts';

const TRACES_FILE = 'traces.otlp.json';

interface TestSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  startTimeUnixNano: string;
  attributes: Array<{ key: string; value: { stringValue?: string } }>;
}

/** The spans of one trace, read straight from the file, without the code under test. */
function spansOf(bundle: Bundle, traceId: string): TestSpan[] {
  const line = bundle.files[TRACES_FILE].split('\n').find((l) => l.includes(`"traceId":"${traceId}"`))!;
  const parsed = JSON.parse(line) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: TestSpan[] }> }> };
  return parsed.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
}

function attr(span: TestSpan, key: string): string | undefined {
  return span.attributes.find((a) => a.key === key)?.value.stringValue;
}

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('Inspector: Timeline and Traces (RP-UX-071, RP-UX-073)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;
  let credit: Bundle;
  let logistics: Bundle;
  let creditSet: GraphSet;
  const scenario = createDefaultScenario('credit');

  beforeAll(() => {
    credit = generateBundle(createDefaultScenario('credit'));
    logistics = generateBundle(createDefaultScenario('logistics'));
    creditSet = buildGraphSet(credit);
  });

  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  /** An Inspector in the page, given a dataset, with its Traces tab open. */
  function inspectorWith(bundle: Bundle | null, loader: GraphStageLoader): InspectorController {
    const inspector = new InspectorController(loader);
    host.appendChild(inspector.element);
    inspector.update(scenario, bundle);
    host.querySelector<HTMLButtonElement>('#rp-inspector-tab-traces')!.click();
    return inspector;
  }

  describe('reading the dataset', () => {
    it.each(['credit', 'logistics', 'healthcare'] as const)('picks four different traces by behaviour from the %s dataset', (id) => {
      const bundle = id === 'credit' ? credit : logistics;
      const set = buildGraphSet(bundle);

      expect(set.traces.map((t) => t.kind)).toEqual(['baseline', 'llm', 'denial', 'error']);
      expect(new Set(set.traces.map((t) => t.traceId)).size).toBe(4);
      expect(set.flowTraceCount).toBeGreaterThan(4);

      const [baseline, llm, denial, error] = set.traces;
      expect(baseline.nodes.every((n) => n.llm === 0 && n.fault === 0 && n.lift === 0)).toBe(true);
      expect(baseline.denyFrom).toBeNull();
      expect(llm.nodes.some((n) => n.llm > 0 && n.tokensIn + n.tokensOut > 0)).toBe(true);
      expect(denial.denyFrom).not.toBeNull();
      expect(denial.metrics.at(-1)!.value).toContain('DENY');
      expect(error.nodes.some((n) => n.fault > 0 && n.errors.length > 0)).toBe(true);

      for (const trace of set.traces) {
        expect(trace.id).toBe(trace.traceId.slice(0, 8));
        expect(plainDescription(trace)).not.toContain('`');
        expect(trace.metrics.at(-1)!.label).toBe('Decision');
        expect(trace.legend.map((l) => l.number)).toEqual(trace.nodes.map((n) => n.number));
      }
    });

    it.each(['credit', 'logistics', 'healthcare'] as const)('draws the agents of the %s trace itself, in the order they ran', (id) => {
      const bundle = id === 'credit' ? credit : logistics;
      for (const trace of buildGraphSet(bundle).traces) {
        const spans = spansOf(bundle, trace.traceId);
        const root = spans.find((s) => !s.parentSpanId)!;
        const agents = spans
          .filter((s) => s.parentSpanId === root.spanId && attr(s, 'gen_ai.operation.name') === 'invoke_agent')
          .sort((a, b) => Number(a.startTimeUnixNano) - Number(b.startTimeUnixNano));

        expect(trace.nodes.map((n) => n.name)).toEqual([root, ...agents].map((s) => attr(s, 'gen_ai.agent.name')));
        expect(trace.nodes.map((n) => n.number)).toEqual(trace.nodes.map((_, i) => i));
        expect(trace.nodes.length).toBeLessThanOrEqual(MAX_GRAPH_AGENTS + 1);
        expect(trace.nodes[0]).toMatchObject({ x: 0, z: 0, well: 0 });
        // No two nodes stand in the same place
        expect(new Set(trace.nodes.map((n) => `${n.x}/${n.z}`)).size).toBe(trace.nodes.length);
      }
    });

    it('takes the barrier from the measured ratio and the limit in the dataset', () => {
      for (const trace of [...creditSet.traces, ...buildGraphSet(logistics).traces]) {
        const barrier = trace.barrier!;
        expect(barrier.limitKey).toMatch(/\.max_/);
        expect(barrier.breached).toBe(barrier.ratio > barrier.limit);
        expect(trace.nodes[barrier.node].lift > 0).toBe(barrier.breached);
        const text = trace.legend[barrier.node].detail;
        expect(text).toContain(barrier.breached ? 'above limit' : 'within limit');
      }
      const denial = creditSet.traces[2];
      expect(denial.barrier).toMatchObject({ key: 'credit.dti_ratio', limitKey: 'credit.max_dti_ratio', breached: true });
      expect(denial.denyFrom).toBe(denial.barrier!.node);
      expect(credit.groundTruth.affected_trace_ids).toContain(denial.traceId);
    });

    it('gives a slower agent a deeper well, and more tokens a deeper vortex', () => {
      const agents = creditSet.traces.flatMap((t) => t.nodes.filter((n) => n.number > 0));
      const fast = agents.reduce((a, b) => (a.durationMs <= b.durationMs ? a : b));
      const slow = agents.reduce((a, b) => (a.durationMs >= b.durationMs ? a : b));
      expect(slow.durationMs).toBeGreaterThan(fast.durationMs);
      expect(slow.well).toBeGreaterThan(fast.well);
      for (const node of agents) {
        expect(node.well).toBeGreaterThanOrEqual(0.3);
        expect(node.well).toBeLessThanOrEqual(1.4);
        expect(node.llm > 0).toBe(node.tokensIn + node.tokensOut > 0);
      }
    });

    it('leaves out a kind the dataset has no trace of', () => {
      const baseline = creditSet.traces[0];
      const line = credit.files[TRACES_FILE].split('\n').find((l) => l.includes(`"traceId":"${baseline.traceId}"`))!;
      const set = buildGraphSet({ ...credit, files: { ...credit.files, [TRACES_FILE]: line } });

      expect(set.flowTraceCount).toBe(1);
      expect(set.traces.map((t) => t.kind)).toEqual(['baseline']);
      // The limit sits on another trace, which this dataset does not have
      expect(set.traces[0].barrier).toBeNull();
      expect(buildGraphSet({ ...credit, files: { ...credit.files, [TRACES_FILE]: '' } }).traces).toEqual([]);
    });
  });

  describe('the tabs', () => {
    it('starts on Timeline, and switches with a click or the arrow keys', () => {
      const inspector = new InspectorController(async () => ({ dispose() {} }));
      host.appendChild(inspector.element);
      inspector.update(scenario, credit);

      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      expect(host.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Inspector view');
      expect(tabs.map((t) => t.textContent)).toEqual(['Timeline', 'Traces (4)']);
      expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
      expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1]);
      expect(host.querySelector<HTMLElement>('#rp-inspector-panel-timeline')!.hidden).toBe(false);
      expect(host.querySelector('#rp-inspector-panel-timeline .rp-scope-svg')).not.toBeNull();
      expect(host.querySelector<HTMLElement>('#rp-inspector-panel-traces')!.hidden).toBe(true);

      tabs[0].focus();
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(inspector.getView()).toBe('traces');
      expect(document.activeElement).toBe(tabs[1]);
      expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      expect(host.querySelector<HTMLElement>('#rp-inspector-panel-timeline')!.hidden).toBe(true);

      tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      expect(inspector.getView()).toBe('timeline');
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      expect(inspector.getView()).toBe('traces');
      tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      expect(inspector.getView()).toBe('timeline');

      tabs[1].click();
      expect(inspector.getView()).toBe('traces');
      inspector.dispose();
    });
  });

  describe('the Traces view', () => {
    it('shows one trace at a time, with a key per trace, numbers, agents, a text alternative and a text', async () => {
      const dispose = vi.fn();
      const loader = vi.fn<GraphStageLoader>(async () => ({ dispose }));
      const inspector = inspectorWith(credit, loader);

      const picks = Array.from(host.querySelectorAll<HTMLButtonElement>('.rp-inspector-pick'));
      expect(picks.map((b) => b.textContent)).toEqual(creditSet.traces.map((t) => GRAPH_KIND_LABEL[t.kind]));
      expect(picks.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
      expect(host.querySelector('.rp-inspector-count')!.textContent).toBe(
        `4 traces of ${creditSet.flowTraceCount} runs · preview only, not in the zip`,
      );

      for (const [i, trace] of creditSet.traces.entries()) {
        host.querySelectorAll<HTMLButtonElement>('.rp-inspector-pick')[i].click();
        expect(document.activeElement).toBe(host.querySelectorAll('.rp-inspector-pick')[i]);
        const cards = host.querySelectorAll<HTMLElement>('.rp-graph-card');
        expect(cards).toHaveLength(1);
        const card = cards[0];
        expect(card.querySelector('h3')!.textContent).toBe(trace.title);
        expect(card.querySelector('.rp-graph-id')!.textContent).toBe(`Trace ${trace.id}`);
        const screen = card.querySelector<HTMLElement>('.rp-graph-screen')!;
        expect(screen.getAttribute('role')).toBe('img');
        expect(screen.getAttribute('aria-label')).toContain(trace.title);
        expect(screen.tabIndex).toBe(0);
        expect(card.querySelectorAll('.rp-graph-metrics dt')).toHaveLength(trace.metrics.length);
        const rows = Array.from(card.querySelectorAll('.rp-graph-agents li'));
        expect(rows.map((li) => li.querySelector('.rp-graph-agent-name')!.textContent)).toEqual(
          trace.nodes.map((n) => n.name),
        );
        expect(rows.map((li) => li.querySelector('.rp-graph-agent-num')!.textContent)).toEqual(
          trace.nodes.map((n) => String(n.number)),
        );
        expect(card.querySelector('.rp-graph-desc')!.textContent).toBe(plainDescription(trace));
        expect(card.querySelector('.rp-graph-desc code')).not.toBeNull();
        // The legend explains every graphic element. It folds away, but it is always in the card.
        expect(card.querySelector('.rp-graph-legend summary')!.textContent).toBe('Legend');
        const legendTerms = Array.from(card.querySelectorAll('.rp-graph-legend dt'), (dt) => dt.textContent);
        expect(legendTerms).toEqual(GRAPH_LEGEND.map((item) => item.term));
        expect(card.querySelectorAll('.rp-graph-legend dd')).toHaveLength(GRAPH_LEGEND.length);
        // Only the agent's name is a button; the number and the detail stay plain text
        const names = Array.from(card.querySelectorAll('.rp-graph-agent-pick'), (b) => b.textContent);
        expect(names).toEqual(trace.nodes.map((n) => n.name));
        expect(card.querySelector('.rp-graph-agents li .rp-graph-agent-detail')!.closest('button')).toBeNull();
      }

      // One drawing at a time: each trace shown replaces the drawing before
      expect(loader).toHaveBeenCalledTimes(1 + creditSet.traces.length);
      expect(loader.mock.calls.every(([items]) => items.length === 1)).toBe(true);
      expect(loader.mock.calls.at(-1)![0][0].trace.traceId).toBe(creditSet.traces.at(-1)!.traceId);

      const results = await axe.run(inspector.element, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag21a'] } });
      expect(results.violations).toEqual([]);

      // Back to Timeline stops the drawing
      await tick();
      host.querySelector<HTMLButtonElement>('#rp-inspector-tab-timeline')!.click();
      expect(dispose).toHaveBeenCalled();
      inspector.dispose();
    });

    it('draws nothing until the Traces tab is open, and follows a new dataset', () => {
      const loader = vi.fn<GraphStageLoader>(async () => ({ dispose() {} }));
      const inspector = new InspectorController(loader);
      host.appendChild(inspector.element);
      inspector.update(scenario, credit);
      expect(loader).not.toHaveBeenCalled();

      host.querySelector<HTMLButtonElement>('#rp-inspector-tab-traces')!.click();
      expect(loader).toHaveBeenCalledTimes(1);
      // The same dataset on the next panel render keeps the drawing
      inspector.update(scenario, credit);
      expect(loader).toHaveBeenCalledTimes(1);

      inspector.update(createDefaultScenario('logistics'), logistics);
      expect(loader).toHaveBeenCalledTimes(2);
      expect(host.querySelector('.rp-graph-id')!.textContent).toBe(`Trace ${buildGraphSet(logistics).traces[0].id}`);
      expect(host.querySelector('.rp-graph-agents')!.textContent).toContain('dispatch_orchestrator');
      inspector.dispose();
    });

    it('says so, and draws nothing, without a dataset or without a flow trace', () => {
      const loader = vi.fn<GraphStageLoader>(async () => ({ dispose() {} }));
      const inspector = inspectorWith(null, loader);
      expect(host.querySelector('#rp-inspector-tab-traces')!.textContent).toBe('Traces');
      expect(host.querySelector('.rp-inspector-note')!.textContent).toBe(GRAPHS_NO_DATASET_TEXT);
      expect(host.querySelector('.rp-graph-card')).toBeNull();

      inspector.update(scenario, { ...credit, files: { ...credit.files, [TRACES_FILE]: '' } });
      expect(host.querySelector('.rp-inspector-note')!.textContent).toBe(GRAPHS_NO_TRACES_TEXT);
      expect(loader).not.toHaveBeenCalled();
      inspector.dispose();
    });

    it('throws away a drawing that finishes loading after the view moved on', async () => {
      const dispose = vi.fn();
      let finish!: () => void;
      const loader: GraphStageLoader = () => new Promise((resolve) => (finish = () => resolve({ dispose })));
      const inspector = inspectorWith(credit, loader);
      host.querySelector<HTMLButtonElement>('#rp-inspector-tab-timeline')!.click();
      finish();
      await tick();
      expect(dispose).toHaveBeenCalledTimes(1);
      inspector.dispose();
    });

    it('shows a note in the graph when the drawing cannot start, and keeps the texts', async () => {
      const inspector = inspectorWith(credit, async () => {
        throw new Error('no WebGL');
      });
      await tick();
      expect(host.querySelector('.rp-graph-unavailable')!.textContent).toBe(GRAPHS_UNAVAILABLE_TEXT);
      expect(host.querySelector('.rp-graph-desc')).not.toBeNull();
      expect(host.querySelector('.rp-graph-agents')).not.toBeNull();
      inspector.dispose();
    });
  });

  describe('one agent of a trace', () => {
    /** The agent spans of a trace, in the order they ran, read straight from the file. */
    function agentSpansOf(bundle: Bundle, traceId: string): TestSpan[] {
      const spans = spansOf(bundle, traceId);
      const root = spans.find((s) => !s.parentSpanId)!;
      return spans
        .filter((s) => s.parentSpanId === root.spanId && attr(s, 'gen_ai.operation.name') === 'invoke_agent')
        .sort((a, b) => Number(a.startTimeUnixNano) - Number(b.startTimeUnixNano));
    }

    it('draws an agent with its own steps as nodes, numbered in the order they ran', () => {
      const trace = creditSet.traces[1];
      const view = buildAgentView(credit, trace, 1)!;
      const agent = agentSpansOf(credit, trace.traceId)[0];
      const steps = spansOf(credit, trace.traceId).filter((s) => s.parentSpanId === agent.spanId);

      expect(view.agent).toEqual({ number: 1, name: trace.legend[1].name });
      expect(view.nodes[0].name).toBe(trace.legend[1].name);
      expect(view.nodes).toHaveLength(steps.length + 1);
      expect(view.nodes.map((n) => n.number)).toEqual(view.nodes.map((_, i) => i));
      expect(view.nodes[0]).toMatchObject({ x: 0, z: 0, well: 0 });
      expect(view.legend.map((l) => l.number)).toEqual(view.nodes.map((n) => n.number));
      expect(view.id).toBe(trace.id);
    });

    it('shows the model call and the failed tool call of the agent that made them', () => {
      const trace = creditSet.traces[1];
      const llmAgent = trace.nodes.findIndex((n) => n.llm > 0);
      const view = buildAgentView(credit, trace, llmAgent)!;
      expect(view.nodes.some((n) => n.llm > 0 && n.name.startsWith('chat '))).toBe(true);

      const errorTrace = creditSet.traces[3];
      const errorAgent = errorTrace.nodes.findIndex((n) => n.errors.length > 0);
      const errorView = buildAgentView(credit, errorTrace, errorAgent)!;
      expect(errorView.nodes.some((n) => n.fault > 0)).toBe(true);
      expect(errorView.metrics.find((m) => m.label === 'Tool errors')!.value).not.toBe('none');
    });

    it('keeps the barrier with its agent, at the centre', () => {
      const denial = creditSet.traces[2];
      const view = buildAgentView(credit, denial, denial.barrier!.node)!;
      expect(view.barrier).toMatchObject({ node: 0, breached: true });
      expect(view.nodes[0].lift).toBeGreaterThan(0);
      expect(view.denyFrom).toBe(0);
      expect(buildAgentView(credit, denial, 0)!.barrier).toBeNull();
    });

    it('is not made for a number the trace does not have', () => {
      expect(buildAgentView(credit, creditSet.traces[0], 99)).toBeNull();
      expect(creditSet.traces[0].agent).toBeNull();
    });

    it('draws one agent in the Inspector and goes back to the whole trace', () => {
      const loader = vi.fn<GraphStageLoader>(async () => ({ dispose() {} }));
      const inspector = inspectorWith(credit, loader);
      const card = (): HTMLElement => host.querySelector<HTMLElement>('.rp-graph-card')!;
      const whole = creditSet.traces[0];

      card().querySelector<HTMLButtonElement>('.rp-graph-agent-pick[data-agent-number="1"]')!.click();
      expect(card().querySelector('h3')!.textContent).toBe(`${whole.legend[1].name}, step by step`);
      expect(card().querySelectorAll('.rp-graph-agent-pick')).toHaveLength(0);
      expect(document.activeElement).toBe(card().querySelector('.rp-graph-back'));
      expect(loader).toHaveBeenCalledTimes(2);
      expect(loader.mock.calls[1][0][0].trace.agent?.number).toBe(1);

      card().querySelector<HTMLButtonElement>('.rp-graph-back')!.click();
      expect(card().querySelector('h3')!.textContent).toBe(whole.title);
      expect(card().querySelector('.rp-graph-back')).toBeNull();
      expect(document.activeElement).toBe(card().querySelector('[data-agent-number="1"]'));
      expect(loader).toHaveBeenCalledTimes(3);

      // Picking another trace leaves the agent view
      card().querySelector<HTMLButtonElement>('.rp-graph-agent-pick')!.click();
      host.querySelectorAll<HTMLButtonElement>('.rp-inspector-pick')[2].click();
      expect(card().querySelector('h3')!.textContent).toBe(creditSet.traces[2].title);
      inspector.dispose();
    });
  });

  it('replaces the timeline screen in the panel, keeps its drawing through re-renders, and has no graphs button', async () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    const loader = vi.fn<GraphStageLoader>(async () => ({ dispose() {} }));
    app = mountRootplant(host, {
      forceInProcessWorker: true,
      viewportWidthOverride: 1360,
      advanced: true,
      loadGraphStage: loader,
    });
    const section = host.querySelector<HTMLElement>('[data-section="scope"]')!;
    expect(section.querySelector('.rp-section-header')!.textContent!.toUpperCase()).toContain('INSPECTOR');
    expect(section.querySelector('.rp-inspector [role="tablist"]')).not.toBeNull();
    expect(Array.from(host.querySelectorAll('button'), (b) => b.textContent)).not.toContain('Preview as graphs');

    Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Generate dataset')!
      .click();
    const tracesTab = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('#rp-inspector-tab-traces')!;
    // The panel shows the dataset on the render after generation, so wait for the tab to count the traces
    for (let tries = 0; tries < 120 && tracesTab().textContent === 'Traces'; tries++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(app.getLastPlanted()).not.toBeNull();
    expect(tracesTab().textContent).toMatch(/^Traces \(\d\)$/);
    tracesTab().click();
    const screen = host.querySelector('.rp-graph-screen');
    expect(screen).not.toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);

    // A panel re-render (here the Advanced switch) moves the same Inspector into the rebuilt panel
    host.querySelector<HTMLButtonElement>('[role="switch"][data-focus-key="Advanced"]')!.click();
    expect(host.querySelector('.rp-graph-screen')).toBe(screen);
    expect(tracesTab().getAttribute('aria-selected')).toBe('true');
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

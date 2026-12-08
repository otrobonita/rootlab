/**
 * Trace graphs (Inspector, Traces tab): picks up to four traces from the generated dataset and computes what each graph shows (RP-UX-071).
 *
 * Everything here is read from `traces.otlp.json` in the bundle: which agents ran and in what order, how long each
 * took, LLM calls and their tokens, tool errors, the measured ratio and its limit, and the decision. Nothing is tied
 * to one template. Keys are found by their shape (`*.final_decision`, `*.reason_code`, `*.max_<name>`), so the same
 * code reads the credit flow and the logistics flow. This module has no DOM and no drawing code.
 */

import { getTemplate } from '../core/templates.ts';
import type { Bundle, OtlpAnyValue } from '../core/types.ts';

const TRACES_FILE = 'traces.otlp.json';

/** The graph has room for the orchestrator and this many agents. More agents than this are not drawn. */
export const MAX_GRAPH_AGENTS = 11;

/** The agents stand on an ellipse around the orchestrator, from back left, clockwise seen from above. */
const LAYOUT_RADIUS_X = 2.5;
const LAYOUT_RADIUS_Z = 1.75;
const LAYOUT_START_DEG = -150;
const LAYOUT_SWEEP_DEG = 300;

export type GraphKind = 'baseline' | 'llm' | 'denial' | 'error';

export interface GraphToolError {
  tool: string;
  /** `error.type` of the tool span, or an empty string when the span has none. */
  type: string;
}

/** One node in the graph. Number 0 is the orchestrator, in the centre. The agents follow in the order they ran. */
export interface GraphNode {
  number: number;
  name: string;
  durationMs: number;
  /** Position on the fabric. */
  x: number;
  z: number;
  /** Depth of the well under the node, from its duration. The orchestrator has none of its own (see `centerWell`). */
  well: number;
  /** Depth and pulse of the vortex, from the tokens of the LLM calls. 0 without an LLM call. */
  llm: number;
  /** How far the well is lifted into a ridge, from how far the ratio is above its limit. 0 at or under the limit. */
  lift: number;
  /** Height of the spike, from the number of failed tool calls. 0 without one. */
  fault: number;
  tokensIn: number;
  tokensOut: number;
  model: string;
  errors: GraphToolError[];
}

export interface GraphBarrier {
  /** Number of the node that measures the ratio. */
  node: number;
  /** For example `credit.dti_ratio`. */
  key: string;
  /** For example `credit.max_dti_ratio`. */
  limitKey: string;
  ratio: number;
  limit: number;
  breached: boolean;
}

/** The agent a view is of: its number in the whole trace, and its name. */
export interface GraphAgentRef {
  number: number;
  name: string;
}

export interface GraphTrace {
  /** The first eight characters of the trace id, as shown above the graph. */
  id: string;
  traceId: string;
  kind: GraphKind;
  /** Set on the view of one agent (`buildAgentView`), null on the whole trace. */
  agent: GraphAgentRef | null;
  title: string;
  /** What to look at, shown in the corner of the graph. */
  focus: string;
  metrics: Array<{ label: string; value: string }>;
  /** Depth of the well in the centre, from the total time of the trace. */
  centerWell: number;
  /** Height of the rings that spread from the centre, from the number of spans. */
  ripple: number;
  /** The orchestrator first, then the agents in the order they ran. */
  nodes: GraphNode[];
  barrier: GraphBarrier | null;
  /** Number of the node where a denial starts. The arcs from this node onward are red. Null when not denied. */
  denyFrom: number | null;
  /** One line per node, for the list next to the graph. */
  legend: Array<{ number: number; name: string; detail: string }>;
  /** Explanatory text. Text between backticks is set as code. */
  description: string;
}

export interface GraphSet {
  /** Up to four traces, in the order shown. A kind the dataset has no trace of is left out. */
  traces: GraphTrace[];
  /** How many traces in the dataset are runs of the agent flow. */
  flowTraceCount: number;
}

/** The description without its code marks, for a text alternative. */
export function plainDescription(trace: GraphTrace): string {
  return trace.description.replaceAll('`', '');
}

/** One graphic element of the graphs, and what it means. `mark` picks the swatch colour in the legend. */
export interface GraphLegendItem {
  mark: 'root' | 'agent' | 'limit' | 'breach' | 'llm' | 'error' | 'denial' | 'rings';
  term: string;
  meaning: string;
}

/** The legend under every graph. Same on every card, so a reader can look up any element of any graph. */
export const GRAPH_LEGEND: readonly GraphLegendItem[] = [
  {
    mark: 'root',
    term: 'Orchestrator (0)',
    meaning: 'The agent in the centre, which starts the others. Its well is the total time of the trace.',
  },
  {
    mark: 'agent',
    term: 'Agent (1 to 11)',
    meaning: 'A well under each agent. A longer agent has a deeper well. The number is the order it ran in.',
  },
  {
    mark: 'limit',
    term: 'Limit ring',
    meaning: 'A green ring at the agent that measured a ratio. It is the policy limit; the well stays a well while the ratio is within it.',
  },
  {
    mark: 'breach',
    term: 'Ridge in a red cylinder',
    meaning: 'The well turns into an amber ridge inside a red cylinder when the measured ratio is above its limit.',
  },
  {
    mark: 'llm',
    term: 'Vortex (LLM call)',
    meaning: 'A magenta node in a violet vortex under an agent that called a model. A deeper vortex means more tokens.',
  },
  {
    mark: 'error',
    term: 'Spike (failed tool)',
    meaning: 'A red cone with a spike at an agent that had a failed tool call. A taller spike means more failed calls.',
  },
  {
    mark: 'denial',
    term: 'Red arcs',
    meaning: 'The arcs between the agents turn red from the agent where a denial starts.',
  },
  {
    mark: 'rings',
    term: 'Rings from the centre',
    meaning: 'How many spans the trace has. More spans give wider rings.',
  },
];

// --- Reading the traces ---

interface RawSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name?: string;
  startTimeUnixNano?: string;
  endTimeUnixNano?: string;
  attributes?: Array<{ key: string; value: OtlpAnyValue }>;
  links?: Array<{ traceId: string; spanId: string }>;
  status?: { code?: number };
}

type AttrValue = string | number | boolean;

function attrValue(value: OtlpAnyValue | undefined): AttrValue | undefined {
  if (!value) return undefined;
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.intValue !== undefined) return Number(value.intValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.boolValue !== undefined) return value.boolValue;
  return undefined;
}

function attrsOf(span: RawSpan): Map<string, AttrValue> {
  const map = new Map<string, AttrValue>();
  for (const attr of span.attributes ?? []) {
    const value = attrValue(attr.value);
    if (value !== undefined) map.set(attr.key, value);
  }
  return map;
}

function lastSegment(key: string): string {
  return key.slice(key.lastIndexOf('.') + 1);
}

function findBySuffix(attrs: Map<string, AttrValue>, suffix: string): [string, AttrValue] | undefined {
  for (const entry of attrs) {
    if (entry[0].endsWith(suffix)) return entry;
  }
  return undefined;
}

function durationMs(span: RawSpan): number {
  const ms = (Number(span.endTimeUnixNano ?? 0) - Number(span.startTimeUnixNano ?? 0)) / 1e6;
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
}

function parseTraces(tracesJsonl: string): RawSpan[][] {
  const traces: RawSpan[][] = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    let parsed: { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: RawSpan[] }> }> };
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const spans: RawSpan[] = [];
    for (const resource of parsed.resourceSpans ?? []) {
      for (const scope of resource.scopeSpans ?? []) spans.push(...(scope.spans ?? []));
    }
    if (spans.length > 0) traces.push(spans);
  }
  return traces;
}

/** A policy limit found on a span somewhere in the dataset: an attribute named `<prefix>.max_<name>`. */
interface LimitSource {
  limitKey: string;
  measuredKey: string;
  limit: number;
}

function indexLimits(traces: RawSpan[][]): Map<string, LimitSource> {
  const index = new Map<string, LimitSource>();
  for (const spans of traces) {
    for (const span of spans) {
      for (const attr of span.attributes ?? []) {
        const segment = lastSegment(attr.key);
        if (!segment.startsWith('max_')) continue;
        const value = attrValue(attr.value);
        if (typeof value !== 'number') continue;
        const prefix = attr.key.slice(0, attr.key.length - segment.length);
        index.set(span.spanId, { limitKey: attr.key, measuredKey: prefix + segment.slice(4), limit: value });
        break;
      }
    }
  }
  return index;
}

interface FlowNode {
  name: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  model: string;
  errors: GraphToolError[];
  attrs: Map<string, AttrValue>;
}

/** One run of the agent flow, as read from its spans. `nodes[0]` is the orchestrator. */
interface FlowTrace {
  traceId: string;
  startNano: number;
  totalMs: number;
  spanCount: number;
  nodes: FlowNode[];
  finalDecision: string;
  /** Index in `nodes` of the agent that sets the decision, or -1. */
  decidingNode: number;
  reasonCode: string;
  grade: string;
  score: number | null;
  tokens: number;
  errorCount: number;
  barrier: GraphBarrier | null;
  affected: boolean;
}

function operationOf(attrs: Map<string, AttrValue>): string {
  return String(attrs.get('gen_ai.operation.name') ?? '');
}

function readFlowTrace(spans: RawSpan[], limits: Map<string, LimitSource>, affected: Set<string>): FlowTrace | null {
  const root = spans.find((s) => !s.parentSpanId);
  if (!root) return null;
  const attrsById = new Map(spans.map((s) => [s.spanId, attrsOf(s)]));
  const agentSpans = spans
    .filter((s) => s.parentSpanId === root.spanId && operationOf(attrsById.get(s.spanId)!) === 'invoke_agent')
    .sort((a, b) => Number(a.startTimeUnixNano ?? 0) - Number(b.startTimeUnixNano ?? 0))
    .slice(0, MAX_GRAPH_AGENTS);
  if (agentSpans.length < 2) return null;

  const nodeSpans = [root, ...agentSpans];
  const nodeIndexBySpan = new Map(nodeSpans.map((s, i) => [s.spanId, i]));
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const nodes: FlowNode[] = nodeSpans.map((s) => {
    const attrs = attrsById.get(s.spanId)!;
    const name = String(attrs.get('gen_ai.agent.name') ?? attrs.get('gen_ai.agent.id') ?? s.name ?? s.spanId);
    return { name, durationMs: durationMs(s), tokensIn: 0, tokensOut: 0, model: '', errors: [], attrs };
  });

  /** The node a span belongs to: the nearest ancestor that is the orchestrator or one of its agents. */
  const ownerOf = (span: RawSpan): number => {
    let current: RawSpan | undefined = span;
    for (let depth = 0; current && depth < 32; depth++) {
      const index = nodeIndexBySpan.get(current.spanId);
      if (index !== undefined) return index;
      current = current.parentSpanId ? byId.get(current.parentSpanId) : undefined;
    }
    return -1;
  };

  let barrier: GraphBarrier | null = null;
  let limit: LimitSource | undefined;
  for (const span of spans) {
    limit = (span.links ?? []).map((l) => limits.get(l.spanId)).find((l) => l !== undefined);
    if (limit) break;
  }

  for (const span of spans) {
    const owner = ownerOf(span);
    if (owner < 0) continue;
    const node = nodes[owner];
    const attrs = attrsById.get(span.spanId)!;
    const isNodeSpan = nodeIndexBySpan.has(span.spanId);
    const operation = operationOf(attrs);

    if (!isNodeSpan && operation === 'chat') {
      node.tokensIn += Number(attrs.get('gen_ai.usage.input_tokens') ?? 0);
      node.tokensOut += Number(attrs.get('gen_ai.usage.output_tokens') ?? 0);
      node.model ||= String(attrs.get('gen_ai.request.model') ?? '');
    }
    if (!isNodeSpan && operation === 'execute_tool' && span.status?.code === 2) {
      node.errors.push({
        tool: String(attrs.get('gen_ai.tool.name') ?? span.name ?? 'tool'),
        type: String(attrs.get('error.type') ?? ''),
      });
    }
    if (limit && !barrier && owner > 0) {
      const ratio = attrs.get(limit.measuredKey);
      if (typeof ratio === 'number') {
        barrier = {
          node: owner,
          key: limit.measuredKey,
          limitKey: limit.limitKey,
          ratio,
          limit: limit.limit,
          breached: ratio > limit.limit,
        };
      }
    }
  }

  let decidingNode = -1;
  let reasonCode = '';
  let grade = '';
  let score: number | null = null;
  nodes.forEach((node, index) => {
    if (index === 0) return;
    if (decidingNode < 0 && findBySuffix(node.attrs, '.decision')) {
      decidingNode = index;
      reasonCode = String(findBySuffix(node.attrs, '.reason_code')?.[1] ?? '');
    }
    const gradeEntry = findBySuffix(node.attrs, '_grade');
    if (!grade && gradeEntry) {
      grade = String(gradeEntry[1]);
      const scoreEntry = findBySuffix(node.attrs, '_score');
      if (scoreEntry && typeof scoreEntry[1] === 'number') score = scoreEntry[1];
    }
  });
  if (reasonCode === 'none') reasonCode = '';

  const finalDecision = String(
    findBySuffix(nodes[0].attrs, '.final_decision')?.[1] ??
      (decidingNode > 0 ? findBySuffix(nodes[decidingNode].attrs, '.decision')?.[1] : undefined) ??
      '',
  );

  return {
    traceId: root.traceId,
    startNano: Number(root.startTimeUnixNano ?? 0),
    totalMs: durationMs(root),
    spanCount: spans.length,
    nodes,
    finalDecision,
    decidingNode,
    reasonCode,
    grade,
    score,
    tokens: nodes.reduce((sum, n) => sum + n.tokensIn + n.tokensOut, 0),
    errorCount: nodes.reduce((sum, n) => sum + n.errors.length, 0),
    barrier,
    affected: affected.has(root.traceId),
  };
}

// --- Choosing the traces ---

/** The first trace that passes the first test any trace passes. */
function pick(pool: FlowTrace[], ...tests: Array<(t: FlowTrace) => boolean>): FlowTrace | undefined {
  for (const test of tests) {
    const found = pool.find(test);
    if (found) return found;
  }
  return undefined;
}

function chooseTraces(flows: FlowTrace[]): Array<{ kind: GraphKind; flow: FlowTrace }> {
  const chosen: Array<{ kind: GraphKind; flow: FlowTrace }> = [];
  const free = (): FlowTrace[] => flows.filter((f) => !chosen.some((c) => c.flow === f));
  const add = (kind: GraphKind, flow: FlowTrace | undefined): void => {
    if (flow) chosen.push({ kind, flow });
  };
  const approved = (t: FlowTrace): boolean => t.finalDecision === 'approve';
  const denied = (t: FlowTrace): boolean => t.finalDecision === 'deny';
  const breached = (t: FlowTrace): boolean => t.barrier?.breached === true;

  add(
    'baseline',
    pick(
      free(),
      (t) => approved(t) && t.tokens === 0 && t.errorCount === 0 && !t.affected && !breached(t) && t.reasonCode === '',
      (t) => approved(t) && t.tokens === 0 && t.errorCount === 0,
    ),
  );

  const byTokens = free()
    .filter((t) => t.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  add('llm', pick(byTokens, (t) => approved(t) && t.errorCount === 0, () => true));

  add(
    'denial',
    pick(
      free(),
      (t) => denied(t) && t.affected && breached(t),
      (t) => denied(t) && t.affected,
      (t) => denied(t) && breached(t),
      denied,
    ),
  );

  add(
    'error',
    pick(
      free(),
      (t) => t.errorCount > 0 && !denied(t) && !t.affected,
      (t) => t.errorCount > 0 && !denied(t),
      (t) => t.errorCount > 0,
    ),
  );
  return chosen;
}

// --- From a trace to a graph ---

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatInt(value: number): string {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatRatio(value: number): string {
  return value.toFixed(4);
}

function position(index: number, agentCount: number): { x: number; z: number } {
  if (index === 0) return { x: 0, z: 0 };
  const step = agentCount > 1 ? LAYOUT_SWEEP_DEG / (agentCount - 1) : 0;
  const angle = ((LAYOUT_START_DEG + (index - 1) * step) * Math.PI) / 180;
  return {
    x: Number((LAYOUT_RADIUS_X * Math.cos(angle)).toFixed(3)),
    z: Number((LAYOUT_RADIUS_Z * Math.sin(angle)).toFixed(3)),
  };
}

function errorText(error: GraphToolError): string {
  return error.type ? `\`${error.tool}\` (\`${error.type}\`)` : `\`${error.tool}\``;
}

/** The shape values of each node: a well for its time, a vortex for its tokens, a ridge over a breached limit, a spike for errors. */
function shapeNodes(flowNodes: FlowNode[], barrier: GraphBarrier | null): GraphNode[] {
  const agentCount = flowNodes.length - 1;
  return flowNodes.map((node, index) => {
    const tokens = node.tokensIn + node.tokensOut;
    const over = barrier && barrier.node === index && barrier.breached ? barrier.ratio / barrier.limit - 1 : -1;
    return {
      number: index,
      name: node.name,
      durationMs: node.durationMs,
      ...position(index, agentCount),
      well: index === 0 ? 0 : Number(clamp(0.3 + (0.5 * node.durationMs) / 600, 0.3, 1.4).toFixed(3)),
      llm: Number(clamp(tokens / 550, 0, 2).toFixed(3)),
      lift: over < 0 ? 0 : Number(clamp(0.5 + over * 1.5, 0.5, 1.6).toFixed(3)),
      fault: node.errors.length === 0 ? 0 : Number(clamp(1.2 + 0.3 * (node.errors.length - 1), 1.2, 1.8).toFixed(3)),
      tokensIn: node.tokensIn,
      tokensOut: node.tokensOut,
      model: node.model,
      errors: node.errors,
    };
  });
}

function buildGraphTrace(
  kind: GraphKind,
  order: number,
  flow: FlowTrace,
  reasonTexts: Record<string, string>,
  affectedCount: number,
): GraphTrace {
  const agentCount = flow.nodes.length - 1;
  const barrier = flow.barrier;

  const nodes = shapeNodes(flow.nodes, barrier);

  const isDenied = flow.finalDecision === 'deny';
  const denyFrom = !isDenied ? null : barrier?.breached ? barrier.node : flow.decidingNode > 0 ? flow.decidingNode : null;
  const llmNode = nodes.find((n) => n.llm > 0);
  const errorNodes = nodes.filter((n) => n.errors.length > 0);
  const reason = flow.reasonCode;
  const decisionText = flow.finalDecision ? flow.finalDecision.toUpperCase() : 'UNKNOWN';
  const ratioLabel = barrier ? lastSegment(barrier.key) : '';

  // Title and corner text
  let title: string;
  let focus: string;
  if (kind === 'baseline') {
    title = `${order}. Baseline (${flow.finalDecision})`;
    focus = `${nodes[0].name} · ${agentCount} agents`;
  } else if (kind === 'llm') {
    title = `${order}. LLM call${flow.grade ? ` (grade ${flow.grade})` : ''}`;
    focus = `${llmNode!.name} → chat (${formatInt(llmNode!.tokensIn + llmNode!.tokensOut)} tokens)`;
  } else if (kind === 'denial') {
    const code = reason ? ` ${reason}` : '';
    title = barrier?.breached ? `${order}. Barrier breach (deny${code})` : `${order}. Denial (deny${code})`;
    focus = barrier?.breached
      ? `${nodes[barrier.node].name} (${formatRatio(barrier.ratio)}) → deny${code}`
      : `${nodes[denyFrom ?? 0].name} → deny${code}`;
  } else {
    title = isDenied ? `${order}. Tool error (deny)` : `${order}. Tool error, absorbed (${flow.finalDecision})`;
    const first = errorNodes[0].errors[0];
    focus = first.type ? `${first.tool} (${first.type})` : first.tool;
  }

  // Numbers above the graph
  const metrics: Array<{ label: string; value: string }> = [{ label: 'Time', value: `${formatInt(flow.totalMs)} ms` }];
  metrics.push({ label: 'Spans', value: String(flow.spanCount) });
  if (barrier) {
    metrics.push({
      label: ratioLabel,
      value: `${formatRatio(barrier.ratio)} (${barrier.breached ? 'above' : 'max'} ${barrier.limit})`,
    });
  }
  if (flow.grade) {
    metrics.push({ label: 'Grade', value: flow.score === null ? flow.grade : `${flow.grade} (${formatInt(flow.score)})` });
  }
  metrics.push({
    label: 'LLM',
    value: flow.tokens > 0 ? `${formatInt(flow.tokens)} tokens${llmNode?.model ? ` (${llmNode.model})` : ''}` : '0 tokens',
  });
  metrics.push({
    label: 'Tool errors',
    value: flow.errorCount === 0 ? 'none' : errorNodes.flatMap((n) => n.errors.map((e) => e.tool)).join(', '),
  });
  metrics.push({ label: 'Decision', value: isDenied && reason ? `${decisionText} (${reason})` : decisionText });

  // The list next to the graph: every node with its number, so nothing rests on colour or position alone
  const legend = nodes.map((node) => {
    const parts = [`${formatInt(node.durationMs)} ms`];
    if (node.number === 0) parts.push('orchestrator');
    if (node.llm > 0) parts.push(`LLM call, ${formatInt(node.tokensIn + node.tokensOut)} tokens`);
    if (barrier?.node === node.number) {
      parts.push(`${ratioLabel} ${formatRatio(barrier.ratio)}, ${barrier.breached ? 'above' : 'within'} limit ${barrier.limit}`);
    }
    for (const error of node.errors) parts.push(`tool error in ${error.tool}`);
    if (denyFrom === node.number) parts.push('denial starts here');
    return { number: node.number, name: node.name, detail: parts.join(' · ') };
  });

  // Explanatory text, one sentence per thing the graph shows
  const sentences: string[] = [
    `\`${nodes[0].name}\` (0, in the centre) ran ${agentCount} agents in ${formatInt(flow.totalMs)} ms and ${flow.spanCount} spans. ` +
      `They stand in the order they ran, from 1 at the back left and clockwise. A longer agent has a deeper well.`,
  ];
  if (barrier) {
    const who = `\`${nodes[barrier.node].name}\` (${barrier.node})`;
    sentences.push(
      barrier.breached
        ? `At ${who} the well has turned into a ridge inside a red cylinder: \`${barrier.key}\` is \`${formatRatio(barrier.ratio)}\`, above the limit \`${barrier.limitKey}\` of \`${barrier.limit}\`.`
        : `The green ring at ${who} is the limit \`${barrier.limitKey}\` of \`${barrier.limit}\`. The measured \`${barrier.key}\` is \`${formatRatio(barrier.ratio)}\`, so the well stays a well.`,
    );
  } else {
    sentences.push('This trace links to no policy limit, so no barrier is drawn.');
  }
  for (const node of nodes) {
    if (node.llm <= 0) continue;
    sentences.push(
      `Below \`${node.name}\` (${node.number}) a link drops to a magenta node in a vortex: an LLM call` +
        `${node.model ? ` to \`${node.model}\`` : ''} with ${formatInt(node.tokensIn)} tokens in and ${formatInt(node.tokensOut)} out. More tokens make the vortex deeper.`,
    );
  }
  for (const node of errorNodes) {
    const list = node.errors.map(errorText).join(' and ');
    sentences.push(
      `The red cone and spike at \`${node.name}\` (${node.number}) mark a failed tool call: ${list}.` +
        (isDenied ? '' : ` The arcs after it keep their colour: the flow absorbed the error and still ended in \`${flow.finalDecision}\`.`),
    );
  }
  if (isDenied) {
    const text = reason && reasonTexts[reason] ? ` (${reasonTexts[reason]})` : '';
    const from = denyFrom !== null ? ` The arcs are red from \`${nodes[denyFrom].name}\` (${denyFrom}) onward.` : '';
    sentences.push(`The decision is \`deny\`${reason ? ` with reason code \`${reason}\`` : ''}${text}.${from}`);
  } else if (flow.finalDecision) {
    sentences.push(`The decision is \`${flow.finalDecision}\`.`);
  }
  if (flow.affected) {
    sentences.push(`This is one of the ${formatInt(affectedCount)} traces the planted fault reaches.`);
  }

  return {
    id: flow.traceId.slice(0, 8),
    traceId: flow.traceId,
    kind,
    agent: null,
    title,
    focus,
    metrics,
    centerWell: Number(clamp(0.6 + flow.totalMs / 6000, 0.6, 1.6).toFixed(3)),
    ripple: Number(clamp((flow.spanCount - 8) * 0.2, 0.3, 1.2).toFixed(3)),
    nodes,
    barrier,
    denyFrom,
    legend,
    description: sentences.join(' '),
  };
}

/** Reads the traces of a generated dataset and returns the graphs to show. */
export function buildGraphSet(bundle: Bundle): GraphSet {
  const traces = parseTraces(bundle.files[TRACES_FILE] ?? '');
  const limits = indexLimits(traces);
  const affectedIds = bundle.groundTruth?.affected_trace_ids ?? [];
  const affected = new Set(affectedIds);
  const flows = traces
    .map((spans) => readFlowTrace(spans, limits, affected))
    .filter((flow): flow is FlowTrace => flow !== null)
    .sort((a, b) => a.startNano - b.startNano);
  const reasonTexts = getTemplate(bundle.scenario.template)?.reason_codes ?? {};

  return {
    traces: chooseTraces(flows).map(({ kind, flow }, index) =>
      buildGraphTrace(kind, index + 1, flow, reasonTexts, affectedIds.length),
    ),
    flowTraceCount: flows.length,
  };
}

/** Every span below the span `rootId`, at any depth. */
function descendantsOf(spans: RawSpan[], rootId: string): RawSpan[] {
  const childrenOf = new Map<string, RawSpan[]>();
  for (const span of spans) {
    if (!span.parentSpanId) continue;
    childrenOf.set(span.parentSpanId, [...(childrenOf.get(span.parentSpanId) ?? []), span]);
  }
  const found: RawSpan[] = [];
  const queue = [rootId];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const child of childrenOf.get(id) ?? []) {
      found.push(child);
      queue.push(child.spanId);
    }
  }
  return found;
}

/**
 * The view of one agent of a trace, for a click in the list. The agent stands in the centre (number 0), and the steps
 * it took (its LLM calls and tool calls) are its nodes, numbered from 1 in the order they ran. `agentNumber` is the
 * agent's number in the whole trace; 0 is the orchestrator.
 */
export function buildAgentView(bundle: Bundle, trace: GraphTrace, agentNumber: number): GraphTrace | null {
  const spans = parseTraces(bundle.files[TRACES_FILE] ?? '').find((s) => s.some((x) => x.traceId === trace.traceId));
  const root = spans?.find((s) => !s.parentSpanId);
  if (!spans || !root) return null;
  const attrsById = new Map(spans.map((s) => [s.spanId, attrsOf(s)]));
  const byStart = (a: RawSpan, b: RawSpan) => Number(a.startTimeUnixNano ?? 0) - Number(b.startTimeUnixNano ?? 0);
  const agentSpans = spans
    .filter((s) => s.parentSpanId === root.spanId && operationOf(attrsById.get(s.spanId)!) === 'invoke_agent')
    .sort(byStart)
    .slice(0, MAX_GRAPH_AGENTS);
  const self = agentNumber === 0 ? root : agentSpans[agentNumber - 1];
  if (!self) return null;

  const selfAttrs = attrsById.get(self.spanId)!;
  const name = String(selfAttrs.get('gen_ai.agent.name') ?? selfAttrs.get('gen_ai.agent.id') ?? self.name ?? self.spanId);
  // The steps are the LLM and tool calls below this agent, however deep they sit (the model call is one level down)
  const stepSpans = descendantsOf(spans, self.spanId)
    .filter((s) => ['chat', 'execute_tool'].includes(operationOf(attrsById.get(s.spanId)!)))
    .sort(byStart)
    .slice(0, MAX_GRAPH_AGENTS);
  const steps: FlowNode[] = stepSpans.map((s) => {
      const attrs = attrsById.get(s.spanId)!;
      const operation = operationOf(attrs);
      const model = String(attrs.get('gen_ai.request.model') ?? '');
      const tool = String(attrs.get('gen_ai.tool.name') ?? s.name ?? 'tool');
      const stepName =
        operation === 'chat'
          ? `chat ${model}`.trim()
          : operation === 'execute_tool'
            ? tool
            : String(attrs.get('gen_ai.agent.name') ?? s.name ?? operation);
      const failed = operation === 'execute_tool' && s.status?.code === 2;
      return {
        name: stepName,
        durationMs: durationMs(s),
        tokensIn: Number(attrs.get('gen_ai.usage.input_tokens') ?? 0),
        tokensOut: Number(attrs.get('gen_ai.usage.output_tokens') ?? 0),
        model,
        errors: failed ? [{ tool, type: String(attrs.get('error.type') ?? '') }] : [],
        attrs,
      };
    });
  const ms = durationMs(self);
  const flowNodes: FlowNode[] = [
    { name, durationMs: ms, tokensIn: 0, tokensOut: 0, model: '', errors: [], attrs: selfAttrs },
    ...steps,
  ];
  const barrier = trace.barrier && trace.barrier.node === agentNumber ? { ...trace.barrier, node: 0 } : null;
  const denyFrom = trace.denyFrom === agentNumber ? 0 : null;
  const nodes = shapeNodes(flowNodes, barrier);
  const stepCount = steps.length;
  const totalTokens = steps.reduce((sum, s) => sum + s.tokensIn + s.tokensOut, 0);
  const failedNodes = nodes.filter((n) => n.errors.length > 0);

  const metrics: Array<{ label: string; value: string }> = [
    { label: 'Time', value: `${formatInt(ms)} ms` },
    { label: 'Steps', value: String(stepCount) },
    { label: 'LLM', value: totalTokens > 0 ? `${formatInt(totalTokens)} tokens` : '0 tokens' },
    {
      label: 'Tool errors',
      value: failedNodes.length === 0 ? 'none' : failedNodes.flatMap((n) => n.errors.map((e) => e.tool)).join(', '),
    },
    { label: 'Trace', value: trace.id },
  ];

  const legend = nodes.map((node) => {
    const parts = [`${formatInt(node.durationMs)} ms`];
    if (node.number === 0) parts.push('this agent');
    if (node.llm > 0) parts.push(`LLM call, ${formatInt(node.tokensIn + node.tokensOut)} tokens`);
    if (barrier && barrier.node === node.number) {
      parts.push(
        `${lastSegment(barrier.key)} ${formatRatio(barrier.ratio)}, ${barrier.breached ? 'above' : 'within'} limit ${barrier.limit}`,
      );
    }
    for (const error of node.errors) parts.push(`tool error in ${error.tool}`);
    if (denyFrom === node.number) parts.push('denial starts here');
    return { number: node.number, name: node.name, detail: parts.join(' · ') };
  });

  const sentences: string[] = [
    stepCount === 0
      ? `\`${name}\` (0, in the centre) took no steps of its own in ${formatInt(ms)} ms.`
      : `\`${name}\` (0, in the centre) took ${stepCount} ${stepCount === 1 ? 'step' : 'steps'} in ${formatInt(ms)} ms. The steps stand in the order they ran, from 1 at the back left and clockwise. A longer step has a deeper well.`,
  ];
  if (barrier) {
    sentences.push(
      barrier.breached
        ? `The well at \`${name}\` (0) has turned into a ridge inside a red cylinder: \`${barrier.key}\` is \`${formatRatio(barrier.ratio)}\`, above the limit \`${barrier.limitKey}\` of \`${barrier.limit}\`.`
        : `The green ring at \`${name}\` (0) is the limit \`${barrier.limitKey}\` of \`${barrier.limit}\`. The measured \`${barrier.key}\` is \`${formatRatio(barrier.ratio)}\`, so the well stays a well.`,
    );
  }
  for (const node of nodes) {
    if (node.number === 0) continue;
    if (node.llm > 0) {
      sentences.push(
        `Below \`${node.name}\` (${node.number}) a link drops to a magenta node in a vortex: ${formatInt(node.tokensIn)} tokens in and ${formatInt(node.tokensOut)} out.`,
      );
    }
    for (const error of node.errors) {
      sentences.push(
        `The red cone and spike at \`${node.name}\` (${node.number}) mark a failed tool call: \`${error.tool}\`${error.type ? ` (\`${error.type}\`)` : ''}.`,
      );
    }
  }
  if (denyFrom === 0) sentences.push(`This agent sets the denial, so the arcs are red from \`${name}\` (0) onward.`);
  sentences.push(`This is one agent of trace \`${trace.id}\`. Show the whole trace to go back.`);

  return {
    id: trace.id,
    traceId: trace.traceId,
    kind: trace.kind,
    agent: { number: agentNumber, name },
    title: `${name}, step by step`,
    focus: `${name} · ${stepCount} ${stepCount === 1 ? 'step' : 'steps'}`,
    metrics,
    centerWell: Number(clamp(0.6 + ms / 6000, 0.6, 1.6).toFixed(3)),
    ripple: Number(clamp((stepCount + 1 - 8) * 0.2, 0.3, 1.2).toFixed(3)),
    nodes,
    barrier,
    denyFrom,
    legend,
    description: sentences.join(' '),
  };
}

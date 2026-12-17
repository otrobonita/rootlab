// The reference oracle of the filters (RG-012, RG-ACC-012, RG-ACC-013): which traces a query keeps, worked out the slow and
// plain way from the text of traces.otlp.json. It is written from schema/tabular.md sections 1, 2 and 5 and the table of
// filters in README.md, and imports nothing of Rootgarden or Rootproof, so that it cannot share a mistake with them.
// `src/core/trace-index.ts` has to give the same traces in the same order. Never make this file fast.

/** A value as the page shows it, or null when there is none. */
function shown(value) {
  if (!value) return null;
  if (value.stringValue !== undefined) return String(value.stringValue);
  if (value.boolValue !== undefined) return value.boolValue ? 'true' : 'false';
  if (value.intValue !== undefined) return String(value.intValue);
  if (value.doubleValue !== undefined) return Number.isFinite(value.doubleValue) ? String(value.doubleValue) : null;
  if (value.bytesValue !== undefined) return String(value.bytesValue);
  if (value.arrayValue !== undefined) return `[${(value.arrayValue.values ?? []).map((v) => shown(v) ?? 'null').join(', ')}]`;
  if (value.kvlistValue !== undefined) return `{${(value.kvlistValue.values ?? []).map((v) => `${v.key}: ${shown(v.value) ?? 'null'}`).join(', ')}}`;
  return null;
}

/** The number an attribute holds, or null when it is not a number. */
function numberOf(value) {
  if (value?.stringValue !== undefined || value?.boolValue !== undefined) return null;
  const n = value?.intValue ?? value?.doubleValue;
  return n === undefined || !Number.isFinite(Number(n)) ? null : Number(n);
}

const text = (attributes, key) => {
  const found = (attributes ?? []).find((a) => a.key === key && typeof a.value?.stringValue === 'string' && a.value.stringValue !== '');
  return found ? found.value.stringValue : null;
};

/** tabular.md section 1 */
function componentOf(span, service) {
  const tool = text(span.attributes, 'gen_ai.tool.name');
  if (tool) return `tool:${tool}`;
  const agent = text(span.attributes, 'gen_ai.agent.name');
  if (agent) return `agent:${agent}`;
  return service;
}

function readSpans(jsonLines) {
  const spans = [];
  for (const line of jsonLines.split('\n')) {
    if (line.trim() === '') continue;
    for (const rs of JSON.parse(line).resourceSpans ?? []) {
      const service = text(rs.resource?.attributes, 'service.name') ?? 'unknown';
      for (const scope of rs.scopeSpans ?? []) {
        for (const s of scope.spans ?? []) spans.push({ ...s, service, component: componentOf(s, service), attributes: s.attributes ?? [], links: s.links ?? [] });
      }
    }
  }
  return spans;
}

/** tabular.md section 2: the start of the root span; of several, the first to start counts. */
function rootStart(spans) {
  const roots = spans.filter((s) => !s.parentSpanId || s.parentSpanId === s.spanId || !spans.some((p) => p.spanId === s.parentSpanId));
  const of = roots.length > 0 ? roots : spans;
  return of.map((s) => BigInt(s.startTimeUnixNano)).reduce((a, b) => (b < a ? b : a));
}

/** Whole milliseconds after the first flow, rounded down, also below 0. */
function wholeMs(nanos) {
  const ms = nanos / 1_000_000n;
  return Number(nanos < 0n && ms * 1_000_000n !== nanos ? ms - 1n : ms);
}

/** Every trace of the file in the order of the list: by the start of its root, then by id. */
export function referenceTraces(jsonLines) {
  const spans = readSpans(jsonLines);
  const exists = (link) => spans.some((s) => s.traceId === link.traceId && s.spanId === link.spanId);
  const linked = spans.flatMap((s) => s.links.filter((l) => l.traceId !== s.traceId).map((l) => ({ from: s.traceId, to: l.traceId, link: l }))).filter((l) => exists(l.link));
  const runs = new Set(linked.map((l) => l.to));
  const traces = [...new Set(spans.map((s) => s.traceId))].map((id) => {
    const own = spans.filter((s) => s.traceId === id);
    return { id, spans: own, start: rootStart(own), run: runs.has(id), reads: new Set(linked.filter((l) => l.from === id).map((l) => l.to)) };
  });
  traces.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
  const first = (traces.find((t) => !t.run) ?? traces[0])?.start;
  for (const t of traces) t.startMs = wholeMs(t.start - first);
  return traces;
}

const normalise = (name) => name.trim().toLowerCase().replaceAll('-', '_');
const bare = (name) => normalise(name).replace(/^(tool|agent):/, '');

/** tabular.md section 5: the ids of the flows with `y = 1`. */
export function referenceOutcome(traces, target) {
  const at = target.indexOf('=');
  if (at < 1) return new Set();
  const left = target.slice(0, at);
  const wanted = target.slice(at + 1);
  const rows = traces.filter((t) => !t.run).map((t) => ({ id: t.id, spans: [...t.spans, ...traces.filter((r) => t.reads.has(r.id) && r.run).flatMap((r) => r.spans)] }));
  const scalar = (v) => v?.stringValue !== undefined || v?.boolValue !== undefined || numberOf(v) !== null;
  const candidates = new Map();
  for (const row of rows) {
    const here = new Set();
    for (const s of row.spans) {
      for (const a of s.attributes) {
        if (!scalar(a.value)) continue;
        const named = left.endsWith(`.${a.key}`) && bare(left.slice(0, -a.key.length - 1)) === bare(s.component);
        if (named || left === a.key) here.add(JSON.stringify([named, s.component, a.key]));
      }
    }
    for (const c of here) candidates.set(c, (candidates.get(c) ?? 0) + 1);
  }
  const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const [best] = [...candidates]
    .map(([c, count]) => [...JSON.parse(c), count])
    .sort((a, b) => Number(b[0]) - Number(a[0]) || b[3] - a[3] || text(a[1], b[1]) || text(a[2], b[2]));
  if (!best) return new Set();
  const [, component, key] = best;
  const hit = (row) => {
    const values = row.spans.filter((s) => s.component === component).flatMap((s) => s.attributes.filter((a) => a.key === key && scalar(a.value)).map((a) => a.value));
    const strings = values.filter((v) => v.stringValue !== undefined).map((v) => v.stringValue);
    if (strings.length > 0) return strings.includes(wanted);
    if (values.length === 0) return false;
    const sum = values.reduce((n, v) => n + (v.boolValue !== undefined ? Number(v.boolValue) : numberOf(v)), 0);
    return sum === (wanted === 'true' ? 1 : wanted === 'false' ? 0 : Number(wanted));
  };
  return new Set(rows.filter(hit).map((r) => r.id));
}

/** Every log record of logs.otlp.json, with the span it names or null, and every exemplar of metrics.otlp.json (RG-ACC-014, RG-ACC-015). */
export function referenceSignals(logLines, metricLines) {
  const requests = (text) => (text ?? '').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
  const named = (x) => (x.traceId && x.spanId ? `${x.traceId}:${x.spanId}` : null);
  const logs = requests(logLines).flatMap((r) => r.resourceLogs ?? []).flatMap((r) => r.scopeLogs ?? []).flatMap((s) => s.logRecords ?? []);
  const metrics = requests(metricLines).flatMap((r) => r.resourceMetrics ?? []).flatMap((r) => r.scopeMetrics ?? []).flatMap((s) => s.metrics ?? []);
  const points = metrics.flatMap((m) => ['gauge', 'sum', 'histogram', 'exponentialHistogram', 'summary'].flatMap((kind) => m[kind]?.dataPoints ?? []));
  return {
    logs: logs.map((log) => ({ span: named(log), body: shown(log.body) ?? '' })),
    exemplars: points.flatMap((p) => p.exemplars ?? []).map(named),
  };
}

/** Every attribute in the file with its different values as the page shows them: numbers by size, the rest by text. */
export function referenceAttributes(traces) {
  const all = new Map();
  for (const a of traces.flatMap((t) => t.spans).flatMap((s) => s.attributes)) {
    if (shown(a.value) !== null) all.set(a.key, (all.get(a.key) ?? new Set()).add(shown(a.value)));
  }
  const order = (a, b) => (a.trim() !== '' && b.trim() !== '' ? Number(a) - Number(b) : 0) || (a < b ? -1 : a > b ? 1 : 0);
  return [...all].map(([key, values]) => [key, [...values].sort(order)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The ids a query keeps, in the order of the list. `key` is what the answer key adds while it shows. */
export function referenceQuery(traces, query, key = { targetOutcome: null, affected: [] }) {
  const needle = query.text.trim().toLowerCase();
  const outcome = query.outcome ? referenceOutcome(traces, key.targetOutcome) : null;
  const holds = (value) => value.toLowerCase().includes(needle);
  const hasText = (t) =>
    holds(t.id) ||
    t.spans.some(
      (s) =>
        holds(s.spanId) || holds(s.name || s.spanId) || holds(s.component) || holds(s.service) ||
        s.attributes.some((a) => shown(a.value) !== null && (holds(a.key) || holds(shown(a.value)))),
    );
  const hasAttribute = (t, { key: name, op, value }) =>
    t.spans.some((s) =>
      s.attributes.some((a) => {
        if (a.key !== name || shown(a.value) === null) return false;
        const n = numberOf(a.value);
        const wanted = value.trim() === '' ? NaN : Number(value);
        if (op === '=') return shown(a.value) === value || (n !== null && n === wanted);
        return n !== null && (op === '>=' ? n >= wanted : n <= wanted);
      }),
    );
  return traces
    .filter((t) => query.kind === 'all' || (query.kind === 'affected' ? key.affected.includes(t.id) : query.kind === 'shared' ? t.run : !t.run))
    .filter((t) => query.fromMs === null || t.startMs >= query.fromMs)
    .filter((t) => query.toMs === null || t.startMs <= query.toMs)
    .filter((t) => query.attributes.every((clause) => hasAttribute(t, clause)))
    .filter((t) => outcome === null || outcome.has(t.id))
    .filter((t) => needle === '' || hasText(t))
    .map((t) => t.id);
}

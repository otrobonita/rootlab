/**
 * The logs and metrics of the open file (RG-013). The records of a span stand with the span; this is the rest: how many there
 * are, those under no span, and the metrics with the exemplars that lead to a span.
 */

import { formatCoarse } from '../core/clock.ts';
import type { LogRecord, MetricPoint, MetricView, SignalsSummary, SpanAttribute } from '../core/types.ts';
import { el, formatMs, renderSafeText, shortId, svgEl } from './dom.ts';

export interface SignalsHooks {
  goTo(traceId: string, spanId: string): void;
  logsApart(from: number, count: number): Promise<{ total: number; records: LogRecord[] }>;
}

/** Items shown at once of a list that can be long. */
const PART = 50;
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The word for a severity number of OpenTelemetry, when the record has no text for it. */
function severityWord(n: number): string {
  return n >= 21 ? 'FATAL' : n >= 17 ? 'ERROR' : n >= 13 ? 'WARN' : n >= 9 ? 'INFO' : n >= 5 ? 'DEBUG' : n >= 1 ? 'TRACE' : 'no severity';
}

function attributeLine(attributes: readonly SpanAttribute[]): HTMLElement | null {
  if (attributes.length === 0) return null;
  const p = el('p', 'rg-mono rg-muted');
  p.append(renderSafeText(attributes.map((a) => `${a.key} = ${a.value}`).join(' · ')));
  return p;
}

/** Log records as a list; `alone` when they do not stand with their span, and so say where and when they are from. */
export function renderLogs(logs: readonly LogRecord[], alone = false): HTMLElement {
  const list = el('ul', 'rg-list-plain');
  for (const log of logs) {
    const li = el('li');
    const head = el('p', 'rg-mono');
    const when = alone ? (log.ms === null ? 'no time' : formatCoarse(log.ms)) : log.offsetMs === null ? 'no time' : `${log.offsetMs < 0 ? '−' : '+'}${formatMs(Math.abs(log.offsetMs))}`;
    const badge = el('span', log.severity >= 17 ? 'rg-badge rg-badge-error' : log.severity >= 13 ? 'rg-badge rg-badge-decoy' : 'rg-badge');
    badge.append(renderSafeText(log.severityText || severityWord(log.severity)));
    head.append(document.createTextNode(`${when} `), badge, document.createTextNode(' '), renderSafeText(log.body || log.event || '(no text)'));
    li.append(head);
    if (alone) {
      const from = el('p', 'rg-muted');
      from.append(renderSafeText(`${log.service} · ${log.apart === 'span not there' ? `its span ${shortId(log.spanId ?? '', 16)} is not in the traces` : 'names no span'}`));
      li.append(from);
    }
    const attributes = attributeLine(log.attributes);
    if (attributes) li.append(attributes);
    list.append(li);
  }
  return list;
}

/** A unit as a person writes it: `{token}` is how OpenTelemetry writes a unit that is none. */
const unitText = (unit: string): string => unit.replace(/^\{(.*)\}$/, '$1');
const short = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(4))));

function rangeText({ from, to }: MetricPoint['buckets'][number], unit: string): string {
  const u = unit ? ` ${unit}` : '';
  if (from === null && to === null) return 'all values';
  if (from === null) return `up to ${short(to!)}${u}`;
  if (to === null) return `over ${short(from)}${u}`;
  return from === to ? `${short(from)}${u}` : `${short(from)} to ${short(to)}${u}`;
}

const BAR = 120;

/** The buckets as a table with a bar beside each number: all one measure, so all one colour. */
function renderBuckets(buckets: MetricPoint['buckets'], unit: string): HTMLElement {
  const first = buckets.findIndex((b) => b.count > 0);
  const last = buckets.length - 1 - [...buckets].reverse().findIndex((b) => b.count > 0);
  if (first < 0) return el('p', 'rg-muted', 'Every bucket is empty.');
  const most = buckets.reduce((top, b) => Math.max(top, b.count), 0);
  const wrap = el('div', 'rg-table-wrap');
  const table = el('table', 'rg-table rg-buckets');
  table.append(el('caption', '', 'How many values fell in each range'));
  const head = el('tr');
  for (const name of ['Range', 'Count']) {
    const th = el('th', '', name);
    th.scope = 'col';
    head.append(th);
  }
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  for (const b of buckets.slice(first, last + 1)) {
    const tr = el('tr');
    const range = el('th', 'rg-mono', rangeText(b, unit));
    range.scope = 'row';
    const cell = el('td', 'rg-mono');
    const svg = svgEl('svg', { class: 'rg-bucket', width: BAR, height: 12, 'aria-hidden': 'true' });
    const w = b.count === 0 ? 0 : Math.max(2, Math.round((b.count / most) * BAR));
    const round = Math.min(4, w);
    if (w > 0) svg.append(svgEl('path', { class: 'rg-bucket-bar', d: `M0 0H${w - round}q${round} 0 ${round} ${round}V${12 - round}q0 ${round} ${-round} ${round}H0Z` }));
    cell.append(svg, document.createTextNode(` ${b.count}`));
    tr.append(range, cell);
    body.append(tr);
  }
  table.append(thead, body);
  wrap.append(table);
  if (first > 0 || last < buckets.length - 1) wrap.append(el('p', 'rg-muted rg-buckets-note', 'The empty ranges before and after these are left out.'));
  return wrap;
}

/** A list that shows a part, and a button for the next one. */
function inParts<T>(items: readonly T[], draw: (item: T) => HTMLElement, what: string): HTMLElement {
  const box = el('div');
  const list = el('ul', 'rg-list-plain');
  const more = el('button', 'rp-btn');
  more.type = 'button';
  let shown = 0;
  const next = () => {
    list.append(
      ...items.slice(shown, shown + PART).map((item) => {
        const li = el('li');
        li.append(draw(item));
        return li;
      }),
    );
    shown = Math.min(items.length, shown + PART);
    more.hidden = shown >= items.length;
    more.textContent = `Show more ${what} (${items.length - shown} left)`;
  };
  more.addEventListener('click', next);
  next();
  box.append(list, more);
  return box;
}

function renderPoint(metric: MetricView, p: MetricPoint, hooks: SignalsHooks): HTMLElement {
  const unit = unitText(metric.unit);
  const withUnit = (text: string) => (unit ? `${text} ${unit}` : text);
  const box = el('div', 'rg-metric-point');
  const attributes = attributeLine(p.attributes);
  if (attributes) box.append(attributes);
  const facts = el('ul', 'rg-facts');
  const n = Number(p.count);
  const items: Array<[string, string | null]> = [
    ['Value', p.value === null ? null : withUnit(p.value)],
    ['Values counted', p.count],
    ['Mean', p.sum !== null && n > 0 ? withUnit(short(p.sum / n)) : null],
    ['Sum', p.sum === null ? null : withUnit(short(p.sum))],
    ['Smallest', p.min === null ? null : withUnit(short(p.min))],
    ['Largest', p.max === null ? null : withUnit(short(p.max))],
    ['Time', p.endMs === null ? null : p.startMs === null ? formatCoarse(p.endMs) : `${formatCoarse(p.startMs)} to ${formatCoarse(p.endMs)}`],
  ];
  for (const [name, value] of items) {
    if (value === null) continue;
    const li = el('li');
    li.append(el('strong', '', `${name}: `), renderSafeText(value));
    facts.append(li);
  }
  box.append(facts);
  if (p.buckets.length > 0) box.append(renderBuckets(p.buckets, unit));
  if (p.quantiles.length > 0) {
    box.append(inParts(p.quantiles, (q) => el('p', 'rg-mono', `${short(q.quantile * 100)} % are at most ${withUnit(short(q.value))}`), 'shares'));
  }
  if (p.exemplars.length > 0) {
    box.append(el('h5', 'rg-panel-sub', `Exemplars (${p.exemplars.length})`), el('p', 'rg-muted', 'Single values that were counted, each with the span it was measured on.'));
    box.append(
      inParts(
        p.exemplars,
        (e) => {
          const line = el('div', 'rg-exemplar');
          line.append(el('span', 'rg-mono', `${withUnit(e.value)}${e.ms === null ? '' : ` at ${formatCoarse(e.ms)}`}`));
          if (e.found) {
            const btn = el('button', 'rp-btn', `Go to span ${shortId(e.spanId!, 8)}`);
            btn.type = 'button';
            btn.addEventListener('click', () => hooks.goTo(e.traceId!, e.spanId!));
            line.append(btn);
          } else {
            line.append(el('span', 'rg-muted', e.spanId === null ? 'it names no span' : `its span is not in the traces (${shortId(e.spanId, 16)})`));
          }
          return line;
        },
        'exemplars',
      ),
    );
  }
  return box;
}

/** A button that opens and closes what stands under it; what is under it is drawn when it is first opened. */
function disclosure(label: Node[], draw: () => HTMLElement, open = false): HTMLElement {
  const box = el('div', 'rg-disclosure');
  const btn = el('button', 'rp-btn rg-disclosure-btn');
  btn.type = 'button';
  btn.append(...label);
  let body: HTMLElement | null = null;
  const set = (on: boolean) => {
    btn.setAttribute('aria-expanded', String(on));
    if (on && !body) box.append((body = draw()));
    if (body) body.hidden = !on;
  };
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  box.append(btn);
  set(open);
  return box;
}

function renderApart(hooks: SignalsHooks): HTMLElement {
  const box = el('div');
  const more = el('button', 'rp-btn', 'Show more records');
  more.type = 'button';
  more.hidden = true;
  let shown = 0;
  const next = async () => {
    const { total, records } = await hooks.logsApart(shown, PART);
    more.before(renderLogs(records, true));
    shown += records.length;
    more.hidden = shown >= total || records.length === 0;
    more.textContent = `Show more records (${total - shown} left)`;
  };
  more.addEventListener('click', () => void next());
  box.append(more);
  void next();
  return box;
}

/** Draws what the logs and metrics of the file hold, or that they are still being read. */
export function renderSignals(section: HTMLElement, signals: SignalsSummary | null, hooks: SignalsHooks): void {
  section.replaceChildren(el('h3', 'rg-panel-title', 'Logs and metrics'));
  if (!signals) {
    section.append(el('p', 'rg-muted', 'The logs and metrics are being read. The traces can be used in the meantime.'));
    return;
  }
  for (const problem of signals.problems) section.append(el('p', 'rg-banner is-error', `Not read: ${problem}`));
  const { logs, metrics } = signals;
  if (logs) {
    const apart = logs.records - logs.underSpans;
    section.append(el('h4', 'rg-panel-sub', 'Logs'));
    const parts = [
      apart === 0 ? 'each stands with its span, in the Span tab' : logs.underSpans > 0 ? `${logs.underSpans} stand with their span, in the Span tab` : '',
      logs.withoutSpan > 0 ? `${logs.withoutSpan} name no span` : '',
      logs.lost > 0 ? `${logs.lost} name a span that is not in the traces` : '',
      logs.errors > 0 ? `${logs.errors === 1 ? '1 is an error' : `${logs.errors} are errors`}` : '',
    ].filter(Boolean);
    section.append(el('p', '', `${count(logs.records, 'log record')}${parts.length ? `: ${parts.join('; ')}` : ''}.`));
    if (apart > 0) section.append(disclosure([document.createTextNode(`${count(apart, 'record')} under no span`)], () => renderApart(hooks), logs.underSpans === 0));
  }
  if (metrics) {
    section.append(el('h4', 'rg-panel-sub', `Metrics (${metrics.length})`));
    if (metrics.length === 0) section.append(el('p', 'rg-muted', 'The file holds no metric.'));
    section.append(
      inParts(
        metrics,
        (m) => {
          const name = el('span', 'rg-mono');
          name.append(renderSafeText(m.name));
          const about = el('span', 'rg-muted');
          about.append(renderSafeText(`${m.service} · ${m.kind}`));
          return disclosure([name, about], () => {
            const body = el('div', 'rg-metric');
            if (m.description) {
              const p = el('p');
              p.append(renderSafeText(m.description));
              body.append(p);
            }
            body.append(m.points.length === 1 ? renderPoint(m, m.points[0]!, hooks) : inParts(m.points, (p) => renderPoint(m, p, hooks), 'points'));
            return body;
          });
        },
        'metrics',
      ),
    );
  }
}

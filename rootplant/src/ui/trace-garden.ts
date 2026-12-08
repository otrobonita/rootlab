/**
 * Trace Garden (RP-UX-029): a read-only, preview-only waterfall of one planted trace.
 *
 * - Designer view only. The root cause is marked, and nothing here is written into the bundle.
 * - It reads the bundle the user has already planted. It does not generate or export anything.
 * - Opens from the Causal timeline and closes with Escape or "Close" (same rules as the Help window).
 */

import type { Bundle, ExportTraceServiceRequest } from '../core/types.ts';
import { closeIcon } from './dom.ts';

/** Circle with a cross: the Close icon for the bottom-sheet modals. Decorative, the button carries the name. */
export interface GardenRow {
  spanId: string;
  name: string;
  operation: string;
  service: string;
  depth: number;
  startMs: number;
  leftPct: number;
  widthPct: number;
  durationMs: number;
  isRootCause: boolean;
  isError: boolean;
}

interface CollectedSpan {
  spanId: string;
  parentSpanId?: string;
  name: string;
  service: string;
  start: number;
  end: number;
  isError: boolean;
}

/**
 * Builds the waterfall rows for one trace from OTLP JSON Lines.
 * Rows are ordered by start time; `depth` follows the parent chain.
 */
export function buildTraceGardenRows(
  tracesJsonl: string,
  traceId: string,
  rootCauseSpanId?: string,
): GardenRow[] {
  const spans: CollectedSpan[] = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const req = JSON.parse(line) as ExportTraceServiceRequest;
    for (const rs of req.resourceSpans) {
      const service =
        rs.resource.attributes.find((a) => a.key === 'service.name')?.value.stringValue ?? 'unknown';
      for (const ss of rs.scopeSpans) {
        for (const s of ss.spans) {
          if (s.traceId !== traceId) continue;
          spans.push({
            spanId: s.spanId,
            parentSpanId: s.parentSpanId,
            name: s.name,
            service,
            start: Number(s.startTimeUnixNano),
            end: Number(s.endTimeUnixNano),
            isError: s.status?.code === 2,
          });
        }
      }
    }
  }
  if (spans.length === 0) return [];

  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const depthOf = (span: CollectedSpan): number => {
    let depth = 0;
    let parentId = span.parentSpanId;
    while (parentId && byId.has(parentId) && depth < 50) {
      depth += 1;
      parentId = byId.get(parentId)?.parentSpanId;
    }
    return depth;
  };

  const windowStart = Math.min(...spans.map((s) => s.start));
  const windowEnd = Math.max(...spans.map((s) => s.end));
  const windowLength = Math.max(1, windowEnd - windowStart);

  return [...spans]
    .sort((a, b) => a.start - b.start || a.name.localeCompare(b.name))
    .map((s) => ({
      spanId: s.spanId,
      name: s.name,
      // Span names are "<step> <operation>" (RP-GEN-043), so the operation is the second word
      operation: s.name.split(/\s+/)[1] ?? '',
      service: s.service,
      depth: depthOf(s),
      startMs: (s.start - windowStart) / 1e6,
      leftPct: ((s.start - windowStart) / windowLength) * 100,
      widthPct: Math.max(0.5, ((s.end - s.start) / windowLength) * 100),
      durationMs: (s.end - s.start) / 1e6,
      isRootCause: s.spanId === rootCauseSpanId,
      isError: s.isError,
    }));
}

export class TraceGardenController {
  private backdrop: HTMLElement | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private boundKeyDown: ((ev: KeyboardEvent) => void) | null = null;

  constructor(private mountRoot: HTMLElement) {}

  isOpen(): boolean {
    return this.backdrop !== null;
  }

  open(bundle: Bundle | null, triggerEl?: HTMLElement | null): void {
    if (this.backdrop) return;
    this.returnFocusEl = triggerEl ?? null;

    const backdrop = document.createElement('div');
    backdrop.className = 'rp-modal-backdrop rp-garden-backdrop';
    backdrop.dataset.testid = 'trace-garden-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'rp-garden-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'rp-garden-title');

    const header = document.createElement('div');
    header.className = 'rp-garden-header';
    const title = document.createElement('h2');
    title.id = 'rp-garden-title';
    title.className = 'rp-help-title';
    title.textContent = 'Trace Garden';
    const tag = document.createElement('span');
    tag.className = 'rp-scope-private';
    tag.textContent = 'PREVIEW ONLY · DESIGNER VIEW · NOT IN ZIP';
    header.append(title, tag);

    const body = document.createElement('div');
    body.className = 'rp-garden-body';
    body.append(...TraceGardenController.buildBody(bundle));

    // Close is an icon in the top-right corner; its name is "Close" since it has no visible text
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'rp-garden-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.append(closeIcon());
    closeBtn.addEventListener('click', () => this.close());

    dialog.append(closeBtn, header, body);

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (ev.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            ev.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          ev.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', this.boundKeyDown);
    this.mountRoot.querySelector<HTMLElement>('.rp-chassis')?.setAttribute('aria-hidden', 'true');
    backdrop.appendChild(dialog);
    this.mountRoot.appendChild(backdrop);
    this.backdrop = backdrop;
    closeBtn.focus();
  }

  close(): void {
    if (!this.backdrop) return;
    if (this.boundKeyDown) {
      document.removeEventListener('keydown', this.boundKeyDown);
      this.boundKeyDown = null;
    }
    this.backdrop.remove();
    this.backdrop = null;
    this.mountRoot.querySelector<HTMLElement>('.rp-chassis')?.removeAttribute('aria-hidden');
    const target =
      this.returnFocusEl ?? this.mountRoot.querySelector<HTMLElement>('.rp-scope-garden-btn');
    this.returnFocusEl = null;
    target?.focus();
  }

  dispose(): void {
    if (this.boundKeyDown) {
      document.removeEventListener('keydown', this.boundKeyDown);
      this.boundKeyDown = null;
    }
    this.backdrop?.remove();
    this.backdrop = null;
  }

  /** The waterfall table and its intro. Static: it reads the bundle only, so the Preview Summary can reuse it. */
  static buildBody(bundle: Bundle | null): HTMLElement[] {
    const intro = document.createElement('p');
    intro.className = 'rp-help-text';
    if (!bundle) {
      intro.textContent = 'Plant a dataset first. Trace Garden shows the trace you planted.';
      return [intro];
    }

    const rootCause = bundle.groundTruth.root_cause;
    if (!rootCause) {
      intro.textContent = 'This dataset has no root cause: the replay measured no effect from the planted change.';
      return [intro];
    }
    const jsonl = bundle.files['traces.otlp.json'] ?? '';
    const rows = buildTraceGardenRows(jsonl, rootCause.traceId, rootCause.spanId);

    intro.textContent =
      'One planted trace, as a waterfall. Each bar is a span, indented under its parent. ' +
      'The marked span is the planted root cause. This view is read only and is never part of the download.';

    // One table: the span tree as rows, with a Gantt bar column on the right
    const table = document.createElement('table');
    table.className = 'rp-garden-table';
    table.setAttribute('aria-label', 'Spans in the planted trace');

    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const title of ['Span', 'Operation', 'Component', 'Start', 'Duration', 'Timeline', 'Status']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = title;
      headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const tbody = document.createElement('tbody');
    for (const row of rows) {
      const tr = document.createElement('tr');
      tr.className = 'rp-garden-row';
      if (row.isRootCause) tr.classList.add('is-root-cause');
      if (row.isError) tr.classList.add('is-error');

      const span = document.createElement('td');
      span.className = 'rp-garden-label';
      span.style.paddingLeft = `${row.depth * 14}px`;
      span.textContent = row.name;

      const operation = document.createElement('td');
      operation.textContent = row.operation;

      const component = document.createElement('td');
      component.textContent = row.service;

      const start = document.createElement('td');
      start.className = 'rp-garden-num';
      start.textContent = `${row.startMs.toFixed(1)} ms`;

      const ms = document.createElement('td');
      ms.className = 'rp-garden-num';
      ms.textContent = `${row.durationMs.toFixed(1)} ms`;

      const timeline = document.createElement('td');
      const track = document.createElement('span');
      track.className = 'rp-garden-track';
      const bar = document.createElement('span');
      bar.className = 'rp-garden-bar';
      bar.style.left = `${row.leftPct.toFixed(2)}%`;
      bar.style.width = `${row.widthPct.toFixed(2)}%`;
      track.appendChild(bar);
      timeline.appendChild(track);

      const status = document.createElement('td');
      if (row.isRootCause) {
        const mark = document.createElement('span');
        mark.className = 'rp-garden-mark';
        mark.textContent = 'root cause';
        status.appendChild(mark);
      } else if (row.isError) {
        status.textContent = 'error';
      } else {
        status.textContent = 'ok';
      }

      tr.append(span, operation, component, start, ms, timeline, status);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    return [intro, table];
  }
}

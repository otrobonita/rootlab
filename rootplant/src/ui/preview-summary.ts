/**
 * Preview Summary: what the download will contain, counted from the planted bundle.
 *
 * - Designer view only. It reads the bundle and writes nothing, and it is never part of the download.
 * - Shown as a bottom sheet. It opens with the planted trace, then one long table of counts, then examples.
 * - Closes with the top-right icon or Escape.
 */

import { summarizeFiles, summarizeTraces, type SummaryExample, type TraceSummary } from '../core/trace-summary.ts';
import type { Bundle } from '../core/types.ts';
import { closeIcon } from './dom.ts';
import { TraceGardenController } from './trace-garden.ts';

const TRACES_FILE = 'traces.otlp.json';

export class PreviewSummaryController {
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
    backdrop.dataset.testid = 'preview-summary-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'rp-garden-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'rp-summary-title');

    // Close is an icon in the top-right corner; its name is "Close" since it has no visible text
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'rp-garden-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.append(closeIcon());
    closeBtn.addEventListener('click', () => this.close());

    const header = document.createElement('div');
    header.className = 'rp-garden-header';
    const title = document.createElement('h2');
    title.id = 'rp-summary-title';
    title.className = 'rp-help-title';
    title.textContent = 'Preview Summary';
    const tag = document.createElement('span');
    tag.className = 'rp-scope-private';
    tag.textContent = 'PREVIEW ONLY · NOT IN ZIP';
    header.append(title, tag);

    const body = document.createElement('div');
    body.className = 'rp-garden-body rp-summary-body';
    body.append(...buildSummaryContent(bundle));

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
    const target = this.returnFocusEl ?? this.mountRoot.querySelector<HTMLElement>('.rp-summary-btn');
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
}

function buildSummaryContent(bundle: Bundle | null): HTMLElement[] {
  const intro = document.createElement('p');
  intro.className = 'rp-help-text';
  if (!bundle) {
    intro.textContent = 'Plant a dataset first. The summary counts what the download will contain.';
    return [intro];
  }

  intro.textContent =
    'What the download contains, counted from the planted dataset. This view is read only and is never part of the download.';

  const summary = summarizeTraces(bundle.files[TRACES_FILE] ?? '');
  return [
    intro,
    section('Planted trace', ...TraceGardenController.buildBody(bundle)),
    section('Contents', contentsTable(summary, summarizeFiles(bundle.files))),
    section('Examples, one per span count', ...examplesOf(summary)),
  ];
}

/**
 * One long table for every count in the download. Each part of the download is a tbody with a heading row, and
 * all rows share the same three columns, so the numbers line up from the top of the table to the bottom.
 */
function contentsTable(summary: TraceSummary, files: Array<{ name: string; bytes: number; lines: number }>): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'rp-summary-table rp-summary-contents';

  const caption = document.createElement('caption');
  caption.textContent = 'What the download contains';
  table.appendChild(caption);

  const head = document.createElement('thead');
  head.appendChild(headerRow(['Item', 'Count', 'Detail']));
  table.appendChild(head);

  const parts: Array<{ title: string; rows: Array<[string, number, string]> }> = [
    {
      title: 'Files in the download',
      rows: files.map((f) => [f.name, f.lines, `lines, ${formatBytes(f.bytes)}`]),
    },
    {
      title: 'Traces',
      rows: [
        ['Traces', summary.traces, 'traces in the file'],
        ['Spans', summary.spans, 'spans in the file'],
        ...summary.spansPerTrace.map((row): [string, number, string] => [
          `${row.spans} spans per trace`,
          row.traces,
          'traces',
        ]),
      ],
    },
    {
      title: 'Services',
      rows: summary.services.map((s): [string, number, string] => [s.name, s.count, 'spans']),
    },
    {
      title: 'Span names',
      rows: summary.spanNames.map((s): [string, number, string] => [s.name, s.count, 'spans']),
    },
    {
      title: 'Attribute keys (span level)',
      rows: summary.attributeKeys.map((a): [string, number, string] => [a.name, a.count, 'spans with the key']),
    },
  ];

  for (const part of parts) {
    const tbody = document.createElement('tbody');
    const titleRow = document.createElement('tr');
    titleRow.className = 'rp-summary-part';
    const th = document.createElement('th');
    th.scope = 'colgroup';
    th.colSpan = 3;
    th.textContent = part.title;
    titleRow.appendChild(th);
    tbody.appendChild(titleRow);

    for (const [item, count, detail] of part.rows) {
      const tr = document.createElement('tr');
      tr.appendChild(cell(item));
      tr.appendChild(cell(formatCount(count), 'rp-summary-num'));
      tr.appendChild(cell(detail));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
  }
  return table;
}

function examplesOf(summary: TraceSummary): HTMLElement[] {
  return summary.examples.map((example: SummaryExample) => {
    const wrap = document.createElement('div');
    wrap.className = 'rp-summary-example';
    const caption = document.createElement('h4');
    caption.textContent = `Trace with ${example.spanCount} spans`;
    const table = summaryTable(
      ['Span', 'Service', 'Depth', 'Duration', 'Attributes'],
      example.spans.map((s) => [
        s.name,
        s.service,
        s.depth,
        `${s.durationMs.toFixed(1)} ms`,
        s.attributes.map((a) => `${a.key}=${a.value}`).join(' · '),
      ]),
      { wrapLast: true },
    );
    wrap.append(caption, table);
    return wrap;
  });
}

function section(title: string, ...nodes: HTMLElement[]): HTMLElement {
  const wrap = document.createElement('section');
  wrap.className = 'rp-summary-section';
  const heading = document.createElement('h3');
  heading.textContent = title;
  wrap.append(heading, ...nodes);
  return wrap;
}

function headerRow(headers: string[]): HTMLTableRowElement {
  const tr = document.createElement('tr');
  for (const title of headers) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    tr.appendChild(th);
  }
  return tr;
}

function cell(text: string, className?: string): HTMLTableCellElement {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function summaryTable(
  headers: string[],
  rows: Array<Array<string | number>>,
  options: { wrapLast?: boolean } = {},
): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'rp-summary-table';

  const head = document.createElement('thead');
  head.appendChild(headerRow(headers));
  table.appendChild(head);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    row.forEach((value, index) => {
      const td = document.createElement('td');
      td.textContent = typeof value === 'number' ? formatCount(value) : value;
      if (options.wrapLast && index === row.length - 1) td.classList.add('rp-summary-wrap');
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

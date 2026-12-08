/**
 * "Template" window (RP-UX-080). It shows the template of the planted scenario in words (the organisation, the steps,
 * the faults with their hop by hop story, the decoys) and, below it, the source file as it is, with a download.
 * What is read here is what generates (RP-TPL-006). Focus rules as the Help window (RP-UX-054).
 */

import { buildTemplateView, type TemplateView } from '../core/template-view.ts';
import { TEMPLATE_SOURCES, mustGetTemplate } from '../core/templates.ts';
import type { TemplateId } from '../core/types.ts';
import { el } from './dom.ts';

const ID = 'rp-template-';

interface Section {
  id: string;
  title: string;
  node: HTMLElement;
}

export class TemplateModalController {
  private backdrop: HTMLElement | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private boundKeyDown: ((ev: KeyboardEvent) => void) | null = null;

  constructor(private mountRoot: HTMLElement) {}

  isOpen(): boolean {
    return this.backdrop !== null;
  }

  open(templateId: TemplateId, triggerEl?: HTMLElement | null): void {
    if (this.backdrop) return;
    this.returnFocusEl = triggerEl ?? null;
    const view = buildTemplateView(mustGetTemplate(templateId));
    const source = TEMPLATE_SOURCES[templateId] ?? '';

    const dialog = el('div', {
      className: 'rp-help-modal rp-template-modal',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rp-template-modal-title' },
    });
    const header = el('div', { className: 'rp-help-header' }, el('h2', { className: 'rp-help-title', id: 'rp-template-modal-title' }, `Template: ${view.name}`));
    const scroll = el('div', { className: 'rp-help-scroll' });
    const sections = this.sections(view, source, templateId);
    scroll.append(this.toc(scroll, sections), ...sections.map((s) => s.node));

    const closeBtn = el('button', { className: 'rp-btn-primary rp-help-close-btn', attrs: { type: 'button' } }, 'Close');
    closeBtn.addEventListener('click', () => this.close());
    dialog.append(header, scroll, el('div', { className: 'rp-help-actions' }, closeBtn));

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        return;
      }
      if (ev.key !== 'Tab') return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'));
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
    };
    document.addEventListener('keydown', this.boundKeyDown);
    this.mountRoot.querySelector<HTMLElement>('.rp-chassis')?.setAttribute('aria-hidden', 'true');
    const backdrop = el('div', { className: 'rp-modal-backdrop', attrs: { 'data-testid': 'template-modal-backdrop' } }, dialog);
    this.mountRoot.appendChild(backdrop);
    this.backdrop = backdrop;
    closeBtn.focus();
  }

  close(): void {
    if (!this.backdrop) return;
    this.dispose();
    this.mountRoot.querySelector<HTMLElement>('.rp-chassis')?.removeAttribute('aria-hidden');
    const target = this.returnFocusEl;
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

  private toc(scroll: HTMLElement, sections: Section[]): HTMLElement {
    const list = el('ul', { className: 'rp-help-toc-list' });
    for (const s of sections) {
      const btn = el('button', { className: 'rp-link-btn rp-help-toc-link', attrs: { type: 'button' } }, s.title);
      btn.addEventListener('click', () => scroll.querySelector<HTMLElement>(`#${ID}${s.id}`)?.scrollIntoView?.({ block: 'start' }));
      list.append(el('li', {}, btn));
    }
    return el('nav', { className: 'rp-help-toc', attrs: { 'aria-label': 'Contents' } }, el('h3', { className: 'rp-help-subtitle' }, 'Contents'), list);
  }

  private sections(v: TemplateView, source: string, id: TemplateId): Section[] {
    const section = (key: string, title: string, ...body: Array<Node | string>): Section => ({
      id: key,
      title,
      node: el('section', { className: 'rp-help-section', id: ID + key }, el('h3', { className: 'rp-help-subtitle' }, title), ...body),
    });
    const text = (s: string) => el('p', { className: 'rp-help-text' }, s);
    const rows = (items: string[][]) =>
      el('ul', { className: 'rp-template-list' }, ...items.map((cols) => el('li', {}, el('strong', {}, cols[0]), cols.length > 1 ? ` ${cols.slice(1).join(' · ')}` : '')));

    const download = el('button', { className: 'rp-btn rp-template-download', attrs: { type: 'button' } }, `Download ${id}.yaml`);
    download.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/yaml' }));
      const a = el('a', { attrs: { href: url, download: `${id}.yaml` } });
      a.click();
      URL.revokeObjectURL(url);
    });

    const fault = (f: TemplateView['faults'][number]) =>
      el(
        'div',
        { className: 'rp-template-fault' },
        el('h4', { className: 'rp-help-subtitle' }, f.id),
        text(`Root cause: ${f.origin}${f.event ? `, event ${f.event}` : ''}. Reaches: ${f.scope}.`),
        ...(f.note ? [text(f.note)] : []),
        el(
          'ol',
          { className: 'rp-template-list' },
          ...f.hops.map((h) =>
            el('li', {}, el('strong', {}, `${h.step} (${h.mechanism}${h.crossTrace ? ', in another trace' : ''})`), ` ${h.effect}`, h.signal ? el('code', { className: 'rp-template-signal' }, h.signal) : null),
          ),
        ),
      );

    return [
      section('about', 'About', text(v.description), text(`Organisation: ${v.organization}. Risk class: ${v.riskClass}.`)),
      section('agents', 'Agents and tools', rows(v.agents.map((a) => [a.service, a.role])), rows(v.tools.map((t) => [t.id, `${t.kind}, owned by ${t.owner}`]))),
      section(
        'steps',
        'Steps',
        text(`Healthy traffic passes these steps in order. The policy lets a ratio up to ${v.limits.maxRatio} and a grade of ${v.limits.minGrade} or better through.`),
        rows(
          v.steps.map((s) => [
            `${s.n}. ${s.id}`,
            s.agent,
            s.required ? 'always' : `when ${s.condition ?? 'needed'}`,
            ...(s.rule ? [s.rule] : []),
            ...(s.children.length ? [`calls ${s.children.join(', ')}`] : []),
          ]),
        ),
      ),
      section('syncs', 'Shared state', text('These flows keep data that many traces read. A fault in one of them reaches traces made later.'), rows(v.syncs.map((s) => [s.id, s.agent, `every ${s.cadence}`]))),
      section('symptom', 'The symptom', text(`Every fault ends at ${v.symptom.step}: ${v.symptom.outcome}.`), text(v.symptom.observable), rows(v.reasonCodes.map((r) => [r.code, r.meaning]))),
      section('faults', 'The faults', text('Each fault has one root cause and a chain of hops. The answer key lists the same chain, with the real span ids.'), ...v.faults.map(fault)),
      section(
        'decoys',
        'Decoys',
        text('These look like causes and are not. A good analysis does not name them.'),
        ...v.decoys.map((d) => el('p', { className: 'rp-help-text' }, el('strong', {}, `${d.id}: `), `${d.description} Not the cause because ${d.whyNot}`)),
      ),
      section('source', 'Source file', text('The file below is what the generator reads. Nothing is hidden behind this view.'), download, el('pre', { className: 'rp-template-source', attrs: { tabindex: '0' } }, source)),
    ];
  }
}

/**
 * One file of the open bundle, as fields with what each of them is, or as its own text (RG-006). The worker gives a part at
 * a time, and says what the schema says; here it is drawn.
 */

import type { FieldEntry, FieldPart, RawPart } from '../core/types.ts';
import { el, formatBytes, renderSafeText } from './dom.ts';

type Path = Array<string | number>;

export interface FileViewHooks {
  fields(name: string, path: Path, from: number): Promise<FieldPart>;
  raw(name: string, from: number): Promise<RawPart>;
  /** The info icon of a field, whose text opens under its row. */
  icon(name: string, text: string, row: HTMLElement): HTMLElement;
  back(): void;
}

const button = (label: string, act: () => void): HTMLButtonElement => {
  const btn = el('button', 'rp-btn', label);
  btn.type = 'button';
  btn.addEventListener('click', act);
  return btn;
};

/** How a file is shown: `account` is its story in plain words, for the file that has one. */
export type FileView = 'readable' | 'fields' | 'raw';

export function renderFile(name: string, purpose: string, note: string | null, hooks: FileViewHooks, account: (() => HTMLElement) | null = null, start: FileView = 'readable'): HTMLElement {
  const view = el('div', 'rg-file-view');
  const body = el('div');
  const title = el('h3', 'rg-panel-title rg-file-title', name);
  const readable = button('Readable', () => show('readable'));
  const fields = button('All fields', () => show('fields'));
  const raw = button('Raw text', () => show('raw'));
  const switcher = el('div', 'rg-filter-bar');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Show the file as');
  // without an account, the fields are what there is to read
  switcher.append(readable, ...(account ? [fields] : []), raw);
  view.append(button('← All files', hooks.back), title, el('p', '', purpose));
  if (note) view.append(el('p', 'rg-muted', note));
  view.append(switcher, body);

  const failed = (err: unknown): HTMLElement => el('p', 'rg-error-text', err instanceof Error ? err.message : 'could not read the file');

  /** Draws the fields under a path into `host`, and a button for the next of them. */
  async function addFields(host: HTMLElement, path: Path, from: number): Promise<void> {
    let part: FieldPart;
    try {
      part = await hooks.fields(name, path, from);
    } catch (err) {
      host.replaceChildren(failed(err));
      return;
    }
    const list = from === 0 ? el('ul', 'rg-fields') : (host.querySelector<HTMLUListElement>(':scope > ul') ?? el('ul', 'rg-fields'));
    if (from === 0) host.replaceChildren(list);
    const added = part.entries.map((entry) => field(entry, path));
    list.append(...added);
    if (part.total === 0) host.append(el('p', 'rg-muted', 'There is nothing in it.'));
    const shown = from + part.entries.length;
    if (shown < part.total) {
      const more = button(`Show more (${part.total - shown} left)`, () => {
        more.remove();
        void addFields(host, path, shown).then(() => (list.children[shown]?.querySelector('button') as HTMLButtonElement | null)?.focus());
      });
      host.append(more);
    }
  }

  function field(entry: FieldEntry, path: Path): HTMLLIElement {
    const item = el('li');
    const row = el('div', 'rg-field-row');
    item.append(row);
    const label = el('span', 'rg-mono rg-field-name');
    label.append(renderSafeText(entry.label));
    if (entry.kind === 'value') {
      row.append(label);
    } else {
      const inside = el('div', 'rg-field-inside');
      inside.hidden = true;
      const toggle = el('button', 'rg-field-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.append(label);
      if (entry.size !== null) toggle.append(el('span', 'rg-muted', entry.kind === 'list' ? `list of ${entry.size}` : `${entry.size} ${entry.size === 1 ? 'field' : 'fields'}`));
      let read = false;
      toggle.addEventListener('click', () => {
        inside.hidden = !inside.hidden;
        toggle.setAttribute('aria-expanded', String(!inside.hidden));
        if (read) return;
        read = true;
        void addFields(inside, [...path, entry.key], 0);
      });
      row.append(toggle);
      item.append(inside);
    }
    if (entry.help) row.append(hooks.icon(entry.label, entry.help, row));
    if (entry.text !== null) {
      const value = el('span', 'rg-mono rg-field-value');
      value.append(renderSafeText(entry.text));
      row.append(value);
    }
    return item;
  }

  async function addRaw(pre: HTMLElement, from: number): Promise<void> {
    try {
      const { text, next, size } = await hooks.raw(name, from);
      pre.append(document.createTextNode(text));
      if (next === null) return;
      const more = button(`Show more (${formatBytes(size - next)} left)`, () => {
        more.remove();
        void addRaw(pre, next);
      });
      pre.after(more);
    } catch (err) {
      pre.replaceWith(failed(err));
    }
  }

  function show(as: FileView): void {
    const asked = as === 'fields' && !account ? 'readable' : as;
    readable.setAttribute('aria-pressed', String(asked === 'readable'));
    fields.setAttribute('aria-pressed', String(asked === 'fields'));
    raw.setAttribute('aria-pressed', String(asked === 'raw'));
    if (asked === 'readable' && account) {
      body.replaceChildren(account());
      return;
    }
    if (asked !== 'raw') {
      body.replaceChildren();
      void addFields(body, [], 0);
      return;
    }
    const pre = el('pre', 'rg-raw');
    pre.tabIndex = 0;
    pre.setAttribute('role', 'region');
    pre.setAttribute('aria-label', `Text of ${name}`);
    body.replaceChildren(pre);
    void addRaw(pre, 0);
  }
  show(start);
  return view;
}

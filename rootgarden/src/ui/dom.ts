/**
 * Safe DOM helpers for Rootgarden (RG-019, RG-ACC-004).
 *
 * Every string from an external file is rendered as plain text via `document.createTextNode` / `textContent`, never as
 * HTML or Markdown, and no URL inside it becomes a link. Strings over 2,000 characters are cut with a button to expand.
 */

export const MAX_INLINE_TEXT = 2000;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Renders untrusted text from a bundle or answer file strictly as text, truncating strings longer than 2,000 characters
 * with an accessible toggle button to view the whole text (RG-019).
 */
export function renderSafeText(value: string): Node {
  if (value.length <= MAX_INLINE_TEXT) {
    return document.createTextNode(value);
  }
  const wrap = el('span', 'rg-clamped-text');
  const body = el('span', 'rg-clamped-body', `${value.slice(0, MAX_INLINE_TEXT)}…`);
  const btn = el('button', 'rp-btn rg-expand-btn', `Show whole text (${value.length} chars)`);
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');

  let expanded = false;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    expanded = !expanded;
    body.textContent = expanded ? value : `${value.slice(0, MAX_INLINE_TEXT)}…`;
    btn.textContent = expanded ? 'Show less' : `Show whole text (${value.length} chars)`;
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  });

  wrap.append(body, document.createTextNode(' '), btn);
  return wrap;
}

const ROOTPLANT = 'https://rootplant.vercel.app';

/** A link to another site, which opens beside the page. */
export function outsideLink(text: string, href: string): HTMLAnchorElement {
  const link = el('a', 'rg-link', text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

/** A text of our own, where the first mention of Rootplant leads to it. Never for a text from a file: those hold no links (RG-019). */
export function ownText(text: string): Array<Node | string> {
  const named = /Rootplant|rootplant\.vercel\.app/.exec(text);
  if (!named) return [text];
  const at = named.index;
  return [text.slice(0, at), outsideLink(named[0], ROOTPLANT), text.slice(at + named[0].length)];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1000 * 1000) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / (1000 * 1000)).toFixed(2)} MB`;
}

export function formatMs(ms: number): string {
  if (ms === 0) return '0 ms';
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 100) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

export function shortId(id: string, keep = 12): string {
  return id.length <= keep ? id : `${id.slice(0, keep)}…`;
}

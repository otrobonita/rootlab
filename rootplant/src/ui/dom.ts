/**
 * Small DOM builders, so the UI never parses HTML from a string (no innerHTML). Text is always set as text, so a value
 * from a scenario file can never become markup.
 */

type Child = Node | string | null | undefined | false;

export interface ElOptions {
  className?: string;
  id?: string;
  attrs?: Record<string, string>;
}

/** Creates an HTML element with a class, an id, attributes and children (strings become text nodes). */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElOptions = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.id) node.id = options.id;
  for (const [name, value] of Object.entries(options.attrs ?? {})) node.setAttribute(name, value);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/** The round close icon of the sheets and modals: a circle with a cross, in the current text colour. */
export function closeIcon(): SVGSVGElement {
  const icon = svg('svg', { viewBox: '0 0 24 24', width: '24', height: '24', 'aria-hidden': 'true', focusable: 'false' });
  icon.append(
    svg('circle', { cx: '12', cy: '12', r: '10', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }),
    svg('path', {
      d: 'M8.5 8.5l7 7M15.5 8.5l-7 7',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
    }),
  );
  return icon;
}

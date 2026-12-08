/**
 * Live Oscilloscope Scenario Preview (RP-UX-020).
 *
 * Renders the causal timeline over [time_anchor, time_anchor + size.window]:
 * root cause trigger, propagation hops, symptom wave, sync pulses, and active decoys.
 * Designer-only view; never exported into generated bundles.
 */

import { formatDurationHuman, tryParseIsoDurationMs } from '../core/duration.ts';
import { getTemplate } from '../core/templates.ts';
import type { Scenario } from '../core/types.ts';

export function renderScopePreview(scenario: Scenario): HTMLElement {
  const host = document.createElement('div');
  host.className = 'rp-scope-screen';

  const windowMs = tryParseIsoDurationMs(scenario.size.window) ?? 12 * 3600_000;
  const faultAtMs =
    scenario.fault.at === 'auto'
      ? Math.round(windowMs * 0.42)
      : Math.min(windowMs, Math.max(0, tryParseIsoDurationMs(scenario.fault.at) ?? windowMs * 0.42));

  const propMinMs = tryParseIsoDurationMs(scenario.propagation_delay.min) ?? 60_000;
  const propMaxMs = tryParseIsoDurationMs(scenario.propagation_delay.max) ?? 900_000;
  const tpl = getTemplate(scenario.template);
  const faultDef = tpl?.faults[scenario.fault.type];
  const isCrossTrace = Boolean(faultDef?.chain[0]?.cross_trace);

  const faultFrac = Math.max(0.06, Math.min(0.88, faultAtMs / Math.max(1, windowMs)));
  const hopSpanFrac = Math.min(
    0.94 - faultFrac,
    Math.max(0.06, ((propMinMs + propMaxMs) * 0.5) / Math.max(1, windowMs) + 0.05),
  );
  const symptomStartFrac = Math.min(0.94, faultFrac + hopSpanFrac);

  // The drawing's aspect matches the legend beside it, so at panel widths the plot fills the
  // screen's height instead of floating in the middle of it. The layout was designed at a height of
  // 168; Y() spreads those positions over the taller drawing, so circles and text keep their shape.
  const w = 640;
  const h = 240;
  const k = h / 168;
  const Y = (v: number) => v * k;
  const padX = 28;
  const usableW = w - padX * 2;
  const xOf = (frac: number) => padX + frac * usableW;

  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    `Causal timeline: fault ${scenario.fault.type} at ${
      scenario.fault.at === 'auto' ? 'auto (~42% window)' : formatDurationHuman(scenario.fault.at)
    }, ${scenario.path_length} steps, blast radius ${Math.round(
      scenario.fault.blast_radius * 100,
    )} percent, ${scenario.noise.decoys} decoys.`,
  );
  svg.classList.add('rp-scope-svg');

  // CRT grid lines
  for (let gx = 0; gx <= 8; gx++) {
    const x = xOf(gx / 8);
    const vLine = document.createElementNS(svgNs, 'line');
    vLine.setAttribute('x1', x.toFixed(1));
    vLine.setAttribute('y1', Y(14).toFixed(1));
    vLine.setAttribute('x2', x.toFixed(1));
    vLine.setAttribute('y2', String(h - 22));
    vLine.setAttribute('class', 'rp-scope-grid');
    svg.appendChild(vLine);
  }
  for (let gy = 0; gy <= 3; gy++) {
    const y = Y(20 + gy * 38);
    const hLine = document.createElementNS(svgNs, 'line');
    hLine.setAttribute('x1', String(padX));
    hLine.setAttribute('y1', String(y));
    hLine.setAttribute('x2', String(w - padX));
    hLine.setAttribute('y2', String(y));
    hLine.setAttribute('class', 'rp-scope-grid');
    svg.appendChild(hLine);
  }

  // Sync ticks along top rail
  for (let s = 0; s < 14; s++) {
    const sx = xOf((s + 0.3) / 14);
    const tick = document.createElementNS(svgNs, 'line');
    tick.setAttribute('x1', sx.toFixed(1));
    tick.setAttribute('y1', Y(16).toFixed(1));
    tick.setAttribute('x2', sx.toFixed(1));
    tick.setAttribute('y2', Y(24).toFixed(1));
    tick.setAttribute('class', 'rp-scope-sync-tick');
    svg.appendChild(tick);
  }

  // Baseline healthy trace waveform
  const basePts: string[] = [];
  for (let px = 0; px <= 60; px++) {
    const frac = px / 60;
    const x = xOf(frac);
    const ripple = Math.sin(px * 0.9) * 3 + (scenario.noise.benign_errors * 22 * ((px % 3) - 1));
    const y = Y(112 - ripple);
    basePts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const basePoly = document.createElementNS(svgNs, 'polyline');
  basePoly.setAttribute('points', basePts.join(' '));
  basePoly.setAttribute('class', 'rp-scope-baseline');
  svg.appendChild(basePoly);

  // Active decoy bands (amber dashed)
  const decoyCount = scenario.noise.decoys;
  for (let d = 0; d < decoyCount; d++) {
    const dStart = Math.max(0.08, faultFrac - 0.12 + d * 0.06);
    const dEnd = Math.min(0.95, symptomStartFrac + 0.16 + d * 0.05);
    const y = Y(34 + (d % 3) * 12);
    const dLine = document.createElementNS(svgNs, 'line');
    dLine.setAttribute('x1', xOf(dStart).toFixed(1));
    dLine.setAttribute('y1', String(y));
    dLine.setAttribute('x2', xOf(dEnd).toFixed(1));
    dLine.setAttribute('y2', String(y));
    dLine.setAttribute('class', 'rp-scope-decoy');
    svg.appendChild(dLine);
  }

  // Root-cause vertical marker + node
  const rootX = xOf(faultFrac);
  const rootY = Y(isCrossTrace ? 34 : 88);
  const rootMarker = document.createElementNS(svgNs, 'line');
  rootMarker.setAttribute('x1', rootX.toFixed(1));
  rootMarker.setAttribute('y1', Y(18).toFixed(1));
  rootMarker.setAttribute('x2', rootX.toFixed(1));
  rootMarker.setAttribute('y2', String(h - 22));
  rootMarker.setAttribute('class', 'rp-scope-fault-line');
  svg.appendChild(rootMarker);

  // Hop chain arcs from root cause -> symptom
  const hops = Math.max(1, scenario.path_length);
  let prevX = rootX;
  let prevY = rootY;
  for (let hop = 1; hop <= hops; hop++) {
    const t = hop / hops;
    const hx = xOf(faultFrac + (symptomStartFrac - faultFrac) * t);
    const hy = Y(hop === hops ? 64 : 88 - ((hop % 2) * 16));

    const path = document.createElementNS(svgNs, 'path');
    const midX = (prevX + hx) / 2;
    const midY = Math.min(prevY, hy) - Y(14);
    path.setAttribute(
      'd',
      `M ${prevX.toFixed(1)} ${prevY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${hx.toFixed(1)} ${hy.toFixed(1)}`,
    );
    path.setAttribute('class', hop === 1 && isCrossTrace ? 'rp-scope-hop-cross' : 'rp-scope-hop');
    svg.appendChild(path);

    const dot = document.createElementNS(svgNs, 'circle');
    dot.setAttribute('cx', hx.toFixed(1));
    dot.setAttribute('cy', hy.toFixed(1));
    dot.setAttribute('r', hop === hops ? '5' : '3.5');
    dot.setAttribute('class', hop === hops ? 'rp-scope-symptom-node' : 'rp-scope-hop-node');
    svg.appendChild(dot);

    prevX = hx;
    prevY = hy;
  }

  const rootDot = document.createElementNS(svgNs, 'circle');
  rootDot.setAttribute('cx', rootX.toFixed(1));
  rootDot.setAttribute('cy', rootY.toFixed(1));
  rootDot.setAttribute('r', '5.5');
  rootDot.setAttribute('class', 'rp-scope-root-node');
  svg.appendChild(rootDot);

  // Symptom wave Envelope from symptomStartFrac .. end of window
  const amp = 10 + scenario.fault.blast_radius * 36;
  const symPts: string[] = [];
  for (let s = 0; s <= 24; s++) {
    const f = symptomStartFrac + (s / 24) * (0.98 - symptomStartFrac);
    const sx = xOf(f);
    const sy = Y(64 - Math.abs(Math.sin(s * 0.8)) * amp * 0.45);
    symPts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
  }
  const symLine = document.createElementNS(svgNs, 'polyline');
  symLine.setAttribute('points', symPts.join(' '));
  symLine.setAttribute('class', 'rp-scope-symptom-wave');
  svg.appendChild(symLine);

  // Bottom HUD labels inside CRT
  const makeLabel = (x: number, y: number, text: string, cls: string) => {
    const t = document.createElementNS(svgNs, 'text');
    t.setAttribute('x', String(x));
    t.setAttribute('y', String(y));
    t.setAttribute('class', cls);
    t.textContent = text;
    svg.appendChild(t);
    return t;
  };
  makeLabel(padX, h - 7, `T0 ${scenario.time_anchor.slice(11, 16)}Z`, 'rp-scope-hud');
  makeLabel(
    Math.max(padX + 68, Math.min(w - 190, rootX - 18)),
    h - 7,
    `FAULT (${scenario.fault.type.toUpperCase()})`,
    'rp-scope-hud rp-scope-hud-orange',
  );
  const windowLabel = makeLabel(
    w - padX,
    h - 7,
    `+${formatDurationHuman(scenario.size.window)}`,
    'rp-scope-hud',
  );
  windowLabel.setAttribute('text-anchor', 'end');

  host.append(svg, buildScopeKey(scenario, isCrossTrace));
  return host;
}

/**
 * Key under the screen: one swatch per drawn element, drawn with the same classes as the graph,
 * so each swatch takes the same colour, dash and glow as the line it explains.
 */
function buildScopeKey(scenario: Scenario, isCrossTrace: boolean): HTMLElement {
  const svgNs = 'http://www.w3.org/2000/svg';
  const shape = (tag: string, attrs: Record<string, string>, cls: string): SVGElement => {
    const node = document.createElementNS(svgNs, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.setAttribute('class', cls);
    return node;
  };

  const entries: Array<{ swatch: SVGElement[]; text: string }> = [
    {
      swatch: [shape('polyline', { points: '1,10 5,6 9,11 13,5 17,10 21,7 27,10' }, 'rp-scope-baseline')],
      text: 'Healthy traffic. The green line is normal behaviour.',
    },
    {
      swatch: [shape('line', { x1: '14', y1: '0', x2: '14', y2: '14' }, 'rp-scope-fault-line')],
      text: 'Fault time. The dashed orange line marks when the fault starts.',
    },
    {
      swatch: [shape('circle', { cx: '14', cy: '7', r: '4' }, 'rp-scope-root-node')],
      text: `Root cause. Where the fault is planted: ${scenario.fault.origin}.`,
    },
    {
      swatch: [
        shape('path', { d: 'M 3 12 Q 10 -2 25 4' }, isCrossTrace ? 'rp-scope-hop-cross' : 'rp-scope-hop'),
        shape('circle', { cx: '25', cy: '4', r: '2.5' }, 'rp-scope-hop-node'),
      ],
      text:
        `Propagation. ${scenario.path_length} steps carry the fault to the symptom.` +
        (isCrossTrace ? ' The first hop crosses from a sync trace to a flow trace (dashed orange).' : ''),
    },
    {
      swatch: [shape('circle', { cx: '14', cy: '7', r: '4' }, 'rp-scope-symptom-node')],
      text: 'Symptom. The first place the failure shows in a trace.',
    },
    {
      swatch: [shape('polyline', { points: '1,7 5,3 9,11 13,4 17,9 21,6 27,8' }, 'rp-scope-symptom-wave')],
      text: `Effect. The orange wave shows how the symptom grows. Taller means a wider blast radius (${Math.round(scenario.fault.blast_radius * 100)}%).`,
    },
    {
      swatch: [shape('line', { x1: '1', y1: '7', x2: '27', y2: '7' }, 'rp-scope-decoy')],
      text: `Decoys. Amber dashed lines are look-alike events that are not the cause (${scenario.noise.decoys} in this scenario).`,
    },
    {
      swatch: [
        shape('line', { x1: '6', y1: '2', x2: '6', y2: '12' }, 'rp-scope-sync-tick'),
        shape('line', { x1: '14', y1: '2', x2: '14', y2: '12' }, 'rp-scope-sync-tick'),
        shape('line', { x1: '22', y1: '2', x2: '22', y2: '12' }, 'rp-scope-sync-tick'),
      ],
      text: 'Sync. Small ticks on the top rail are shared-state refreshes.',
    },
  ];

  const key = document.createElement('div');
  key.className = 'rp-scope-key';

  const title = document.createElement('p');
  title.className = 'rp-scope-private rp-scope-key-title';
  title.textContent = 'LEGEND';
  key.appendChild(title);

  for (const entry of entries) {
    const item = document.createElement('div');
    item.className = 'rp-scope-key-item';

    const swatch = document.createElementNS(svgNs, 'svg');
    swatch.setAttribute('viewBox', '0 0 28 14');
    swatch.setAttribute('aria-hidden', 'true');
    swatch.classList.add('rp-scope-key-swatch');
    swatch.append(...entry.swatch);

    const text = document.createElement('span');
    text.textContent = entry.text;

    item.append(swatch, text);
    key.appendChild(item);
  }
  return key;
}

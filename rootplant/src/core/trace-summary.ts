/**
 * Counts what a traces file contains, for the Preview Summary (designer view only).
 *
 * Reads OTLP/JSON Lines the way Rootplant writes them: one ExportTraceServiceRequest per line,
 * one trace per line. Nothing here is written into the bundle.
 */

import type { ExportTraceServiceRequest, OtlpAnyValue, OtlpKeyValue } from './types.ts';

export interface SummaryCount {
  name: string;
  count: number;
}

export interface SpansPerTrace {
  spans: number;
  traces: number;
}

export interface SummaryExampleSpan {
  name: string;
  service: string;
  depth: number;
  durationMs: number;
  attributes: Array<{ key: string; value: string }>;
}

export interface SummaryExample {
  traceId: string;
  spanCount: number;
  spans: SummaryExampleSpan[];
}

export interface TraceSummary {
  traces: number;
  spans: number;
  spansPerTrace: SpansPerTrace[];
  services: SummaryCount[];
  spanNames: SummaryCount[];
  /** Span-level attribute keys, with how many spans carry each one. Compare with the allowlist. */
  attributeKeys: SummaryCount[];
  /** One example trace per distinct span count, smallest first. There are only a few distinct counts. */
  examples: SummaryExample[];
}

interface ParsedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  service: string;
  start: number;
  end: number;
  attributes: OtlpKeyValue[];
}

const MAX_VALUE_LENGTH = 80;

export function formatAnyValue(value: OtlpAnyValue | undefined): string {
  if (!value) return '';
  let text: string;
  if (value.stringValue !== undefined) text = value.stringValue;
  else if (value.intValue !== undefined) text = String(value.intValue);
  else if (value.doubleValue !== undefined) text = String(value.doubleValue);
  else if (value.boolValue !== undefined) text = String(value.boolValue);
  else if (value.arrayValue) text = `[${value.arrayValue.values.length} items]`;
  else text = '';
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

function countBy<T>(items: Iterable<T>, keyOf: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function sortedCounts(counts: Map<string, number>): SummaryCount[] {
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function summarizeTraces(tracesJsonl: string): TraceSummary {
  const spans: ParsedSpan[] = [];
  const traceOrder: string[] = [];
  const spansByTrace = new Map<string, ParsedSpan[]>();

  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const req = JSON.parse(line) as ExportTraceServiceRequest;
    for (const rs of req.resourceSpans) {
      const service = rs.resource.attributes.find((a) => a.key === 'service.name')?.value.stringValue ?? 'unknown';
      for (const ss of rs.scopeSpans) {
        for (const s of ss.spans) {
          const span: ParsedSpan = {
            traceId: s.traceId,
            spanId: s.spanId,
            parentSpanId: s.parentSpanId,
            name: s.name,
            service,
            start: Number(s.startTimeUnixNano),
            end: Number(s.endTimeUnixNano),
            attributes: s.attributes ?? [],
          };
          spans.push(span);
          const list = spansByTrace.get(s.traceId);
          if (list) list.push(span);
          else {
            spansByTrace.set(s.traceId, [span]);
            traceOrder.push(s.traceId);
          }
        }
      }
    }
  }

  const spansPerTraceCounts = countBy(traceOrder, (id) => String(spansByTrace.get(id)?.length ?? 0));
  const spansPerTrace = [...spansPerTraceCounts.entries()]
    .map(([spans, traces]) => ({ spans: Number(spans), traces }))
    .sort((a, b) => a.spans - b.spans);

  const examples: SummaryExample[] = [];
  const seenSizes = new Set<number>();
  for (const traceId of traceOrder) {
    const members = spansByTrace.get(traceId) ?? [];
    if (seenSizes.has(members.length)) continue;
    seenSizes.add(members.length);
    examples.push(buildExample(traceId, members));
  }
  examples.sort((a, b) => a.spanCount - b.spanCount);

  return {
    traces: traceOrder.length,
    spans: spans.length,
    spansPerTrace,
    services: sortedCounts(countBy(spans, (s) => s.service)),
    spanNames: sortedCounts(countBy(spans, (s) => s.name)),
    attributeKeys: sortedCounts(countAttributeKeys(spans)),
    examples,
  };
}

function countAttributeKeys(spans: ParsedSpan[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const span of spans) {
    for (const key of new Set(span.attributes.map((a) => a.key))) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

function buildExample(traceId: string, members: ParsedSpan[]): SummaryExample {
  const byId = new Map(members.map((s) => [s.spanId, s]));
  const depthOf = (span: ParsedSpan): number => {
    let depth = 0;
    let parentId = span.parentSpanId;
    while (parentId && byId.has(parentId) && depth < 50) {
      depth += 1;
      parentId = byId.get(parentId)?.parentSpanId;
    }
    return depth;
  };
  const ordered = [...members].sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  return {
    traceId,
    spanCount: members.length,
    spans: ordered.map((s) => ({
      name: s.name,
      service: s.service,
      depth: depthOf(s),
      durationMs: (s.end - s.start) / 1e6,
      attributes: s.attributes.map((a) => ({ key: a.key, value: formatAnyValue(a.value) })),
    })),
  };
}

/** Name, size in bytes and line count for each file in the bundle, in the order given. */
export function summarizeFiles(files: Record<string, string>): Array<{ name: string; bytes: number; lines: number }> {
  return Object.entries(files).map(([name, text]) => ({
    name,
    bytes: new TextEncoder().encode(text).length,
    lines: text.split('\n').filter((line) => line.trim()).length,
  }));
}

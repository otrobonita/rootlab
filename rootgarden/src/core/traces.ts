/**
 * Parses `traces.otlp.json` into sorted flows and runs of shared state, waterfall spans, and bidirectional span links
 * (RG-010, RG-011, bundle-format.md §4, tabular.md §1–§2).
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { decodeUtf8NoBom } from './utf8.ts';
import type { SpanAttribute, SpanBackLink, SpanEvent, SpanLink, TraceRecord, TraceSpan } from './types.ts';

interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values?: OtlpAnyValue[] };
  kvlistValue?: { values?: OtlpAttribute[] };
  bytesValue?: string;
}

interface OtlpAttribute {
  key: string;
  value?: OtlpAnyValue;
}

interface OtlpEvent {
  name?: string;
  timeUnixNano?: string;
  attributes?: OtlpAttribute[];
}

interface OtlpLink {
  traceId?: string;
  spanId?: string;
  attributes?: OtlpAttribute[];
}

interface OtlpSpan {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name?: string;
  startTimeUnixNano?: string;
  endTimeUnixNano?: string;
  attributes?: OtlpAttribute[];
  events?: OtlpEvent[];
  links?: OtlpLink[];
  status?: { code?: number; message?: string };
}

interface OtlpRequest {
  resourceSpans?: Array<{
    resource?: { attributes?: OtlpAttribute[] };
    scopeSpans?: Array<{ spans?: OtlpSpan[] }>;
  }>;
}

interface RawSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  service: string;
  component: string;
  start: bigint;
  end: bigint;
  startNano: string;
  endNano: string;
  statusCode: 0 | 1 | 2;
  statusMessage: string;
  attributes: SpanAttribute[];
  events: Array<{ name: string; time: bigint; timeNano: string; attributes: SpanAttribute[] }>;
  links: Array<{ traceId: string; spanId: string; attributes: SpanAttribute[] }>;
}

function parseNano(raw: string | undefined, label: string): bigint {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new CheckError('invalid_bundle', `invalid ${label} timestamp in traces.otlp.json`);
  }
  return BigInt(raw);
}

function formatAnyValue(val: OtlpAnyValue | undefined): { value: string; kind: SpanAttribute['kind'] } | null {
  if (!val) return null;
  if (val.stringValue !== undefined) return { value: String(val.stringValue), kind: 'string' };
  if (val.boolValue !== undefined) return { value: val.boolValue ? 'true' : 'false', kind: 'boolean' };
  if (val.intValue !== undefined) return { value: String(val.intValue), kind: 'number' };
  if (val.doubleValue !== undefined) {
    return Number.isFinite(val.doubleValue) ? { value: String(val.doubleValue), kind: 'number' } : null;
  }
  if (val.bytesValue !== undefined) return { value: String(val.bytesValue), kind: 'string' };
  if (val.arrayValue !== undefined) {
    const items = (val.arrayValue.values ?? []).map((item) => formatAnyValue(item)?.value ?? 'null');
    return { value: `[${items.join(', ')}]`, kind: 'complex' };
  }
  if (val.kvlistValue !== undefined) {
    const pairs = (val.kvlistValue.values ?? []).map((kv) => `${kv.key}: ${formatAnyValue(kv.value)?.value ?? 'null'}`);
    return { value: `{${pairs.join(', ')}}`, kind: 'complex' };
  }
  return null;
}

function parseAttributes(list: OtlpAttribute[] | undefined): SpanAttribute[] {
  if (!list || list.length === 0) return [];
  const out: SpanAttribute[] = [];
  for (const item of list) {
    if (!item || typeof item.key !== 'string') continue;
    const formatted = formatAnyValue(item.value);
    if (formatted) out.push({ key: item.key, value: formatted.value, kind: formatted.kind });
  }
  return out;
}

function findStringAttr(attrs: readonly SpanAttribute[], key: string): string | null {
  for (const attr of attrs) {
    if (attr.key === key && attr.kind === 'string' && attr.value !== '') return attr.value;
  }
  return null;
}

export function componentOf(attrs: readonly SpanAttribute[], service: string): string {
  const tool = findStringAttr(attrs, 'gen_ai.tool.name');
  if (tool) return `tool:${tool}`;
  const agent = findStringAttr(attrs, 'gen_ai.agent.name');
  if (agent) return `agent:${agent}`;
  return service !== '' ? service : 'unknown';
}

function nanoDiffMs(later: bigint, earlier: bigint): number {
  const diff = later - earlier;
  return Number(diff) / 1e6;
}

export function parseTracesOtlp(bytes: Uint8Array): TraceRecord[] {
  const text = decodeUtf8NoBom(bytes, 'traces.otlp.json');
  const byTrace = new Map<string, RawSpan[]>();

  let lineNo = 0;
  for (const line of text.split('\n')) {
    lineNo++;
    if (line.trim() === '') continue;
    let req: OtlpRequest;
    try {
      req = JSON.parse(line) as OtlpRequest;
    } catch {
      throw new CheckError('invalid_bundle', `traces.otlp.json line ${lineNo} is not valid JSON`);
    }
    for (const rs of req.resourceSpans ?? []) {
      const resAttrs = parseAttributes(rs.resource?.attributes);
      const service = findStringAttr(resAttrs, 'service.name') ?? 'unknown';
      for (const scope of rs.scopeSpans ?? []) {
        for (const s of scope.spans ?? []) {
          if (typeof s.traceId !== 'string' || s.traceId === '' || typeof s.spanId !== 'string' || s.spanId === '') {
            throw new CheckError('invalid_bundle', `traces.otlp.json line ${lineNo} has a span without traceId or spanId`);
          }
          const start = parseNano(s.startTimeUnixNano, 'startTimeUnixNano');
          const end = parseNano(s.endTimeUnixNano, 'endTimeUnixNano');
          const attrs = parseAttributes(s.attributes);
          const codeNum = s.status?.code;
          const statusCode: 0 | 1 | 2 = codeNum === 1 ? 1 : codeNum === 2 ? 2 : 0;
          const events = (s.events ?? []).map((ev) => {
            const timeNano = typeof ev.timeUnixNano === 'string' && /^\d+$/.test(ev.timeUnixNano) ? ev.timeUnixNano : s.startTimeUnixNano!;
            return {
              name: typeof ev.name === 'string' && ev.name !== '' ? ev.name : 'event',
              time: BigInt(timeNano),
              timeNano,
              attributes: parseAttributes(ev.attributes),
            };
          });
          const links = (s.links ?? [])
            .filter((lnk): lnk is { traceId: string; spanId: string; attributes?: OtlpAttribute[] } =>
              typeof lnk.traceId === 'string' && lnk.traceId !== '' && typeof lnk.spanId === 'string' && lnk.spanId !== '',
            )
            .map((lnk) => ({
              traceId: lnk.traceId,
              spanId: lnk.spanId,
              attributes: parseAttributes(lnk.attributes),
            }));

          const raw: RawSpan = {
            traceId: s.traceId,
            spanId: s.spanId,
            parentSpanId: typeof s.parentSpanId === 'string' && s.parentSpanId !== '' ? s.parentSpanId : null,
            name: typeof s.name === 'string' && s.name !== '' ? s.name : s.spanId,
            service,
            component: componentOf(attrs, service),
            start,
            end: end >= start ? end : start,
            startNano: s.startTimeUnixNano!,
            endNano: s.endTimeUnixNano!,
            statusCode,
            statusMessage: typeof s.status?.message === 'string' ? s.status.message : '',
            attributes: attrs,
            events,
            links,
          };
          let bucket = byTrace.get(raw.traceId);
          if (!bucket) {
            bucket = [];
            byTrace.set(raw.traceId, bucket);
          }
          bucket.push(raw);
        }
      }
    }
  }

  // Index all spans by traceId:spanId and determine shared-state traces (a trace linked to from another trace).
  const spanLookup = new Map<string, RawSpan>();
  const sharedTraces = new Set<string>();
  for (const [traceId, spans] of byTrace.entries()) {
    for (const sp of spans) {
      spanLookup.set(`${traceId}:${sp.spanId}`, sp);
    }
  }
  for (const [traceId, spans] of byTrace.entries()) {
    for (const sp of spans) {
      for (const lnk of sp.links) {
        if (lnk.traceId !== traceId && spanLookup.has(`${lnk.traceId}:${lnk.spanId}`)) {
          sharedTraces.add(lnk.traceId);
        }
      }
    }
  }

  // Collect back-links for every target span so a reader can jump from shared state back to flows (RG-011).
  const backLinksByTarget = new Map<string, SpanBackLink[]>();
  for (const [traceId, spans] of byTrace.entries()) {
    const fromTraceKind: 'flow' | 'shared' = sharedTraces.has(traceId) ? 'shared' : 'flow';
    for (const sp of spans) {
      for (const lnk of sp.links) {
        const key = `${lnk.traceId}:${lnk.spanId}`;
        if (!spanLookup.has(key)) continue;
        let list = backLinksByTarget.get(key);
        if (!list) {
          list = [];
          backLinksByTarget.set(key, list);
        }
        list.push({
          fromTraceId: traceId,
          fromSpanId: sp.spanId,
          fromTraceKind,
          fromService: sp.service,
          fromSpanName: sp.name,
        });
      }
    }
  }

  // Compute global earliest start time across all traces.
  let globalMinStart: bigint | null = null;
  for (const spans of byTrace.values()) {
    for (const sp of spans) {
      if (globalMinStart === null || sp.start < globalMinStart) globalMinStart = sp.start;
    }
  }
  const bundleStart = globalMinStart ?? 0n;

  // Build ordered waterfall per trace.
  const built: Array<{ rootStart: bigint; record: TraceRecord }> = [];

  for (const [traceId, rawSpans] of byTrace.entries()) {
    const idsInTrace = new Set(rawSpans.map((s) => s.spanId));
    const sortedByStart = [...rawSpans].sort((a, b) =>
      a.start < b.start ? -1 : a.start > b.start ? 1 : a.spanId.localeCompare(b.spanId),
    );

    const roots: RawSpan[] = [];
    const childrenOf = new Map<string, RawSpan[]>();
    for (const sp of sortedByStart) {
      if (!sp.parentSpanId || !idsInTrace.has(sp.parentSpanId) || sp.parentSpanId === sp.spanId) {
        roots.push(sp);
      } else {
        let kids = childrenOf.get(sp.parentSpanId);
        if (!kids) {
          kids = [];
          childrenOf.set(sp.parentSpanId, kids);
        }
        kids.push(sp);
      }
    }

    let traceStart = sortedByStart[0]!.start;
    let traceEnd = sortedByStart[0]!.end;
    for (const sp of sortedByStart) {
      if (sp.start < traceStart) traceStart = sp.start;
      if (sp.end > traceEnd) traceEnd = sp.end;
    }
    const primaryRoot = roots[0] ?? sortedByStart[0]!;

    // Pre-order DFS traversal with cycle guard so even malformed parent cycles never loop.
    const ordered: Array<{ raw: RawSpan; depth: number }> = [];
    const visited = new Set<string>();
    const visit = (node: RawSpan, depth: number) => {
      if (visited.has(node.spanId)) return;
      visited.add(node.spanId);
      ordered.push({ raw: node, depth });
      for (const child of childrenOf.get(node.spanId) ?? []) {
        visit(child, depth + 1);
      }
    };
    for (const root of roots) visit(root, 0);
    for (const leftover of sortedByStart) {
      if (!visited.has(leftover.spanId)) visit(leftover, 0);
    }

    let errorCount = 0;
    let outgoingLinkCount = 0;
    let incomingLinkCount = 0;

    const traceSpans: TraceSpan[] = ordered.map(({ raw, depth }) => {
      if (raw.statusCode === 2) errorCount++;
      const links: SpanLink[] = raw.links.map((lnk) => {
        const target = spanLookup.get(`${lnk.traceId}:${lnk.spanId}`);
        const targetKind: SpanLink['targetKind'] = !target
          ? 'missing'
          : sharedTraces.has(lnk.traceId)
            ? 'shared'
            : 'flow';
        return {
          traceId: lnk.traceId,
          spanId: lnk.spanId,
          attributes: lnk.attributes,
          targetExists: Boolean(target),
          targetKind,
          targetService: target?.service ?? null,
          targetSpanName: target?.name ?? null,
        };
      });
      const backLinks = backLinksByTarget.get(`${traceId}:${raw.spanId}`) ?? [];
      outgoingLinkCount += links.length;
      incomingLinkCount += backLinks.length;

      const events: SpanEvent[] = raw.events.map((ev) => ({
        name: ev.name,
        timeNano: ev.timeNano,
        offsetMs: Math.max(0, nanoDiffMs(ev.time, raw.start)),
        attributes: ev.attributes,
      }));

      return {
        traceId: raw.traceId,
        spanId: raw.spanId,
        parentSpanId: raw.parentSpanId,
        depth,
        name: raw.name,
        service: raw.service,
        component: raw.component,
        startNano: raw.startNano,
        endNano: raw.endNano,
        startOffsetMs: Math.max(0, nanoDiffMs(raw.start, traceStart)),
        durationMs: Math.max(0, nanoDiffMs(raw.end, raw.start)),
        statusCode: raw.statusCode,
        statusMessage: raw.statusMessage,
        attributes: raw.attributes,
        events,
        links,
        backLinks,
      };
    });

    const kind: 'flow' | 'shared' = sharedTraces.has(traceId) ? 'shared' : 'flow';
    built.push({
      rootStart: primaryRoot.start,
      record: {
        traceId,
        kind,
        rootSpanName: primaryRoot.name,
        rootService: primaryRoot.service,
        rootComponent: primaryRoot.component,
        startNano: traceStart.toString(),
        endNano: traceEnd.toString(),
        bundleOffsetMs: Math.max(0, nanoDiffMs(traceStart, bundleStart)),
        durationMs: Math.max(0, nanoDiffMs(traceEnd, traceStart)),
        spanCount: traceSpans.length,
        errorCount,
        outgoingLinkCount,
        incomingLinkCount,
        spans: traceSpans,
      },
    });
  }

  built.sort((a, b) =>
    a.rootStart < b.rootStart ? -1 : a.rootStart > b.rootStart ? 1 : a.record.traceId.localeCompare(b.record.traceId),
  );
  return built.map((item) => item.record);
}

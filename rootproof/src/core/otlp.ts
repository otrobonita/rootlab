/**
 * The spans of `traces.otlp.json` (bundle-format.md section 4): JSON Lines, one OTLP/JSON request per line. Only what the
 * tabular projection reads is kept (spec §3.2). Times stay nanoseconds as BigInt, since a double cannot hold them.
 */

export type AttributeValue = string | number | boolean;

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  start: bigint;
  end: bigint;
  /** Status code 2 of OpenTelemetry. */
  error: boolean;
  links: Array<{ traceId: string; spanId: string }>;
  /** The scalar attributes; lists and maps are left out. */
  attributes: Map<string, AttributeValue>;
  component: string;
}

interface OtlpAttribute {
  key: string;
  value?: { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean };
}
interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes?: OtlpAttribute[];
  links?: Array<{ traceId: string; spanId: string }>;
  status?: { code?: number };
}
interface OtlpRequest {
  resourceSpans?: Array<{ resource?: { attributes?: OtlpAttribute[] }; scopeSpans?: Array<{ spans?: OtlpSpan[] }> }>;
}

function scalars(list: OtlpAttribute[] | undefined): Map<string, AttributeValue> {
  const out = new Map<string, AttributeValue>();
  for (const { key, value } of list ?? []) {
    if (value?.stringValue !== undefined) out.set(key, value.stringValue);
    else if (value?.boolValue !== undefined) out.set(key, value.boolValue);
    else {
      const n = Number(value?.intValue ?? value?.doubleValue ?? Number.NaN);
      if (Number.isFinite(n)) out.set(key, n);
    }
  }
  return out;
}

/** The component of a span, the first that applies (spec §3.2 step 1). */
export function componentOf(attributes: ReadonlyMap<string, AttributeValue>, service: AttributeValue | undefined): string {
  const named = (key: string): string | null => {
    const v = attributes.get(key);
    return typeof v === 'string' && v !== '' ? v : null;
  };
  const agentId = named('ordinance.agent.id');
  if (agentId) return agentId;
  const tool = named('gen_ai.tool.name');
  if (tool) return `tool:${tool}`;
  const agent = named('gen_ai.agent.name');
  if (agent) return `agent:${agent}`;
  return typeof service === 'string' && service !== '' ? service : 'unknown';
}

/** Every span of a traces file, in the order of the file. Throws on a line that is not JSON. */
export function readSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    for (const rs of (JSON.parse(line) as OtlpRequest).resourceSpans ?? []) {
      const service = scalars(rs.resource?.attributes).get('service.name');
      for (const s of (rs.scopeSpans ?? []).flatMap((scope) => scope.spans ?? [])) {
        const attributes = scalars(s.attributes);
        spans.push({
          traceId: s.traceId,
          spanId: s.spanId,
          parentSpanId: s.parentSpanId ? s.parentSpanId : null,
          start: BigInt(s.startTimeUnixNano),
          end: BigInt(s.endTimeUnixNano),
          error: s.status?.code === 2,
          links: s.links ?? [],
          attributes,
          component: componentOf(attributes, service),
        });
      }
    }
  }
  return spans;
}

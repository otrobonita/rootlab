/** Attributes and values of OTLP/JSON as the page shows them, the same for traces, logs and metrics. */

import type { SpanAttribute } from './types.ts';

export interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values?: OtlpAnyValue[] };
  kvlistValue?: { values?: OtlpAttribute[] };
  bytesValue?: string;
}

export interface OtlpAttribute {
  key: string;
  value?: OtlpAnyValue;
}

export function formatAnyValue(val: OtlpAnyValue | undefined): { value: string; kind: SpanAttribute['kind'] } | null {
  if (!val) return null;
  if (val.stringValue !== undefined) return { value: String(val.stringValue), kind: 'string' };
  if (val.boolValue !== undefined) return { value: val.boolValue ? 'true' : 'false', kind: 'boolean' };
  if (val.intValue !== undefined) return { value: String(val.intValue), kind: 'number' };
  if (val.doubleValue !== undefined) {
    return Number.isFinite(val.doubleValue) ? { value: String(val.doubleValue), kind: 'number' } : null;
  }
  if (val.bytesValue !== undefined) return { value: String(val.bytesValue), kind: 'complex' };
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

export function parseAttributes(list: OtlpAttribute[] | undefined): SpanAttribute[] {
  if (!list || list.length === 0) return [];
  const out: SpanAttribute[] = [];
  for (const item of list) {
    if (!item || typeof item.key !== 'string') continue;
    const formatted = formatAnyValue(item.value);
    if (formatted) out.push({ key: item.key, value: formatted.value, kind: formatted.kind });
  }
  return out;
}

export function findStringAttr(attrs: readonly SpanAttribute[], key: string): string | null {
  for (const attr of attrs) {
    if (attr.key === key && attr.kind === 'string' && attr.value !== '') return attr.value;
  }
  return null;
}


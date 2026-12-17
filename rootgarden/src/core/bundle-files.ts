/**
 * The JSON and YAML files of a bundle, to be read by a person (RG-006): field by field, with what the schema says of each
 * field, or as the text they are. The schemas in `schema/` are the one source of those texts.
 *
 * Both ways give a part at a time, so that a file of many megabytes never reaches the page as a whole.
 */

import { parse as parseYaml } from 'yaml';
import groundTruthSchema from '../../../schema/ground-truth.schema.json';
import manifestSchema from '../../../schema/manifest.schema.json';
import scenarioSchema from '../../../schema/scenario.schema.json';
import type { FieldEntry, FieldPart, RawPart } from './types.ts';
import { decodeUtf8NoBom, GardenError } from './utf8.ts';

export type FieldPath = ReadonlyArray<string | number>;

/** Fields or items in one part. */
export const FIELDS_AT_ONCE = 50;
/** Bytes of text in one part. */
export const RAW_AT_ONCE = 32 * 1024;

/** Two fields of the manifest that can name the fault. They are covered while the key is hidden. */
const COVERED = /("(?:scenario_name|bundle_name)"\s*:\s*)"(?:[^"\\]|\\.)*"/g;
const COVER = '(hidden with the answer key)';

interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  description?: string;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  items?: Schema;
  anyOf?: Schema[];
}

const SCHEMAS: Partial<Record<string, Schema>> = {
  'manifest.json': manifestSchema as Schema,
  'ground-truth.json': groundTruthSchema as Schema,
  'scenario.yaml': scenarioSchema as Schema,
};

/** A schema with its reference followed. A description beside the reference stands before the one behind it. */
function follow(root: Schema, at: Schema | undefined): Schema | undefined {
  if (!at) return undefined;
  const inner = at.$ref ? root.$defs?.[at.$ref.slice('#/$defs/'.length)] : at.anyOf?.find((one) => one.$ref || one.properties);
  if (!inner || inner === at) return at;
  const found = follow(root, inner);
  return { ...found, description: at.description ?? found?.description };
}

function schemaOf(root: Schema, at: Schema | undefined, step: string | number): Schema | undefined {
  if (!at) return undefined;
  if (typeof step === 'number') return follow(root, at.items);
  const own = at.properties && Object.hasOwn(at.properties, step) ? at.properties[step] : undefined;
  return follow(root, own ?? (typeof at.additionalProperties === 'object' ? at.additionalProperties : undefined));
}

const asObject = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

export class BundleFile {
  readonly name: string;
  private readonly bytes: Uint8Array;
  /** Where each line starts in a file with one JSON object on each line; null for a file that is one object. */
  private readonly lines: number[] | null;
  private whole: { value: unknown } | null = null;

  constructor(name: string, bytes: Uint8Array, covered: boolean) {
    this.name = name;
    this.bytes = covered && name === 'manifest.json' ? new TextEncoder().encode(decodeUtf8NoBom(bytes, name).replace(COVERED, `$1"${COVER}"`)) : bytes;
    this.lines = name.endsWith('.otlp.json') ? linesOf(bytes) : null;
  }

  /** Reads the file ahead. One that cannot be read says so when it is asked for. */
  getReady(): void {
    try {
      if (!this.lines) this.fields([], 0);
    } catch {
      // see above
    }
  }

  /** The fields or items under a path, from a place on. */
  fields(path: FieldPath, from: number): FieldPart {
    const root = SCHEMAS[this.name];
    let schema = root;
    let steps = path;
    let value: unknown;
    if (this.lines) {
      if (path.length === 0) {
        const entries = this.lines.slice(from, from + FIELDS_AT_ONCE).map((_, i): FieldEntry => ({ key: from + i, label: `line ${from + i + 1}`, kind: 'object', text: null, size: null, help: null }));
        return { total: this.lines.length, entries };
      }
      value = this.line(Number(path[0]));
      steps = path.slice(1);
    } else {
      value = (this.whole ??= { value: this.parse(this.bytes) }).value;
    }
    for (const step of steps) {
      const next = Array.isArray(value) ? value[Number(step)] : asObject(value) && Object.hasOwn(value as object, step) ? (value as Record<string, unknown>)[step] : undefined;
      if (next === undefined) throw new GardenError('invalid_query', 'the file has no such field');
      value = next;
      if (root) schema = schemaOf(root, schema, step);
    }
    const all: Array<[string | number, unknown]> = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(asObject(value) ?? {});
    return {
      total: all.length,
      entries: all.slice(from, from + FIELDS_AT_ONCE).map(([key, v]) => ({
        key,
        label: typeof key === 'number' ? String(key + 1) : key,
        ...shapeOf(v),
        help: root && typeof key === 'string' ? (schemaOf(root, schema, key)?.description ?? null) : null,
      })),
    };
  }

  /** The text from a byte on, up to the end of a line or else of a character. */
  raw(from: number): RawPart {
    const size = this.bytes.length;
    let to = Math.min(size, from + RAW_AT_ONCE);
    if (to < size) {
      const line = this.bytes.lastIndexOf(10, to - 1) + 1;
      if (line > from) to = line;
      // never inside a character: its bytes after the first are 10xxxxxx
      else while ((this.bytes[to]! & 0xc0) === 0x80) to--;
    }
    return { text: new TextDecoder().decode(this.bytes.subarray(from, to)), next: to < size ? to : null, size };
  }

  private line(at: number): unknown {
    const start = this.lines?.[at];
    if (start === undefined) throw new GardenError('invalid_query', 'the file has no such line');
    return this.parse(this.bytes.subarray(start, this.lines![at + 1] ?? this.bytes.length));
  }

  private parse(bytes: Uint8Array): unknown {
    const text = decodeUtf8NoBom(bytes, this.name);
    try {
      return /\.ya?ml$/.test(this.name) ? parseYaml(text, { maxAliasCount: 100 }) : JSON.parse(text);
    } catch {
      throw new GardenError('invalid_query', `${this.name} cannot be read field by field; its text can`);
    }
  }
}

function linesOf(bytes: Uint8Array): number[] {
  const starts: number[] = [];
  for (let at = 0; at < bytes.length; ) {
    const end = bytes.indexOf(10, at);
    const stop = end < 0 ? bytes.length : end;
    // an empty line at the end is no line
    if (stop > at + (bytes[stop - 1] === 13 ? 1 : 0)) starts.push(at);
    at = stop + 1;
  }
  return starts;
}

function shapeOf(value: unknown): Pick<FieldEntry, 'kind' | 'text' | 'size'> {
  if (Array.isArray(value)) return { kind: 'list', text: null, size: value.length };
  const object = asObject(value);
  if (object) return { kind: 'object', text: null, size: Object.keys(object).length };
  return { kind: 'value', text: value === '' ? '(empty)' : String(value), size: null };
}

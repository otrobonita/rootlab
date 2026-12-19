/**
 * Builds the bundle ZIP overview table (RG-005) using the file definitions of `schema/bundle-format.md` §1.
 */

import type { CheckedBundle } from '../../../rootproof/src/core/archive.ts';
import type { FileOverviewRow } from './types.ts';

interface FileDescriptor {
  order: number;
  required: boolean;
  purpose: string;
  schema: string;
}

const KNOWN_FILES: Record<string, FileDescriptor> = {
  'manifest.json': {
    order: 0,
    required: true,
    purpose: 'What the bundle holds, which program made it, and the checksum of every other file',
    schema: 'manifest.schema.json',
  },
  'traces.otlp.json': {
    order: 1,
    required: true,
    purpose: 'The traces, in the OpenTelemetry format',
    schema: 'bundle-format.md section 4',
  },
  'ground-truth.json': {
    order: 2,
    required: true,
    purpose: 'The ground truth: the answer key of this test case',
    schema: 'ground-truth.schema.json',
  },
  'scenario.yaml': {
    order: 3,
    required: true,
    purpose: 'The scenario the bundle was made from',
    schema: 'scenario.schema.json',
  },
  'edge.yaml': {
    order: 4,
    required: false,
    purpose: "The attribute keys of the bundle's template: the list that a trace gateway may let through",
    schema: 'none',
  },
  'actions.yaml': {
    order: 5,
    required: false,
    purpose: 'The tools of the template, each with its kind and whether what it does can be undone',
    schema: 'none',
  },
  'logs.otlp.json': {
    order: 6,
    required: false,
    purpose: 'Logs, when the scenario asks for those signals',
    schema: 'none',
  },
  'metrics.otlp.json': {
    order: 7,
    required: false,
    purpose: 'Metrics, when the scenario asks for those signals',
    schema: 'none',
  },
};

const SIGNAL: Record<string, string> = { traces: 'traces', logs: 'logs', metrics: 'metrics' };
const FORMAT: Record<string, string> = { zipkin: 'Zipkin', jaeger: 'Jaeger', chrome: 'Chrome Trace Event' };

/** The optional copies in the two folders that a bundle may hold (bundle-format.md section 1). */
function copyOf(name: string): FileDescriptor | undefined {
  const twin = /^twin\/(traces|logs|metrics)\.otlp\.json$/.exec(name);
  if (twin) return { order: 20, required: false, purpose: `The twin: the ${SIGNAL[twin[1]!]} of the same test case without the fault`, schema: 'none' };
  const other = /^exports\/(twin\/)?traces\.(zipkin|jaeger|chrome)\.json$/.exec(name);
  if (other) return { order: other[1] ? 31 : 30, required: false, purpose: `The traces of the ${other[1] ? 'twin' : 'test case'} in the ${FORMAT[other[2]!]} format`, schema: 'none' };
  return undefined;
}

export function buildFileOverview(checked: CheckedBundle): FileOverviewRow[] {
  const rows: Array<FileOverviewRow & { order: number }> = [];
  for (const [name, data] of checked.files.entries()) {
    const known = KNOWN_FILES[name] ?? copyOf(name);
    const isManifest = name === 'manifest.json';
    const sha256 = isManifest ? checked.manifestSha256 : (checked.manifest.files[name]?.sha256 ?? '');
    rows.push({
      order: known?.order ?? 100,
      name,
      required: known?.required ?? false,
      purpose: known?.purpose ?? 'Additional file listed in manifest.json',
      schema: known?.schema ?? 'none',
      bytes: data.length,
      sha256,
      check: isManifest ? 'manifest' : 'verified',
    });
  }
  rows.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return rows.map(({ order: _order, ...row }) => row);
}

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
    schema: 'bundle-format.md section 3',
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
    purpose: 'The answer key',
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

export function buildFileOverview(checked: CheckedBundle): FileOverviewRow[] {
  const rows: Array<FileOverviewRow & { order: number }> = [];
  for (const [name, data] of checked.files.entries()) {
    const known = KNOWN_FILES[name];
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

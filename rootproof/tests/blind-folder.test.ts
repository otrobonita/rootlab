import { describe, expect, it } from 'vitest';
import { CLI_LIMITS } from '../src/core/archive.ts';
import { BlindError, prepareBlind, type BlindInput } from '../src/core/blind.ts';
import { FIXTURE_ARGS, makeBundle, makeIndex, microFixture, validators, zip, type Bundle } from './fixtures.ts';

// Spec §3.1, PRF-BLD-001..006 and PRF-ACC-002: a blind folder holds the telemetry and the outcome to explain, and nothing
// of the answer key, of the scenario or of index.json.
const fixture = microFixture();
const decoder = new TextDecoder();

function input(bundles: Bundle[] = fixture, overrides: Partial<BlindInput> = {}): BlindInput {
  return {
    bundles: bundles.map((b) => ({ name: b.file, bytes: b.bytes })),
    indexText: makeIndex(bundles, FIXTURE_ARGS),
    projection: 'otlp',
    heldOut: false,
    allowAnnotated: false,
    validators,
    limits: CLI_LIMITS,
    ...overrides,
  };
}

const text = (content: Uint8Array | string) => (typeof content === 'string' ? content : decoder.decode(content));

/** Every string value of a JSON document. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

describe('the blind folder', () => {
  it('PRF-ACC-002: no fault type, scenario name, decoy or answer-key key anywhere under the folder', () => {
    const folder = prepareBlind(input(fixture, { projection: 'both' }));
    const forbidden = new Set<string>();
    for (const b of fixture) {
      const key = JSON.parse(decoder.decode(b.files['ground-truth.json']));
      forbidden.add(key.fault_type);
      forbidden.add(key.scenario_name);
      for (const d of key.decoys) forbidden.add(d.decoy_id);
      if (key.root_cause) forbidden.add(key.root_cause.origin);
      for (const k of Object.keys(key)) if (k !== 'target_outcome') forbidden.add(k);
      forbidden.add(b.file);
    }
    // the fault types that index.json's arguments list
    for (const part of FIXTURE_ARGS[FIXTURE_ARGS.indexOf('--faults') + 1]!.split(',')) forbidden.add(part);
    for (const file of folder.files) {
      for (const word of forbidden) {
        expect(file.path, `${file.path} names ${word}`).not.toContain(word);
        expect(text(file.content), `${file.path} holds ${word}`).not.toContain(word);
      }
    }
  });

  it('PRF-BLD-001: names every case folder by its bundle_id, and writes no value but bundle_id and target_outcome', () => {
    const folder = prepareBlind(input());
    const ids = new Set(fixture.map((b) => b.bundleId));
    const outcomes = new Set(fixture.map((b) => b.targetOutcome));
    for (const file of folder.files) {
      const [top, id] = file.path.split('/');
      if (top === 'cases') expect(ids.has(id!)).toBe(true);
      if (file.path.endsWith('query.json') || file.path === 'blind-index.json') {
        for (const s of strings(JSON.parse(text(file.content)))) {
          expect(ids.has(s) || outcomes.has(s) || ['0.1', 'otlp'].includes(s), `${file.path} holds "${s}"`).toBe(true);
        }
      }
    }
  });

  it('PRF-BLD-003, -004: query.json and blind-index.json hold exactly their keys, cases sorted by bundle_id', () => {
    const folder = prepareBlind(input());
    const index = JSON.parse(text(folder.files.find((f) => f.path === 'blind-index.json')!.content));
    expect(Object.keys(index).sort()).toEqual(['annotated', 'blind_version', 'cases', 'held_out', 'projection']);
    expect(index).toMatchObject({ blind_version: '0.1', projection: 'otlp', annotated: false, held_out: false });
    const ids = index.cases.map((c: { bundle_id: string }) => c.bundle_id);
    expect(ids).toEqual([...fixture.map((b) => b.bundleId)].sort());
    for (const c of index.cases) expect(Object.keys(c).sort()).toEqual(['bundle_id', 'flow_traces', 'has_logs', 'has_metrics', 'target_outcome']);
    const withLogs = fixture.find((b) => b.spec.logs)!;
    expect(index.cases.find((c: { bundle_id: string }) => c.bundle_id === withLogs.bundleId).has_logs).toBe(true);
    const query = JSON.parse(text(folder.files.find((f) => f.path === `cases/${withLogs.bundleId}/query.json`)!.content));
    expect(query).toEqual({ blind_version: '0.1', bundle_id: withLogs.bundleId, target_outcome: withLogs.targetOutcome, projection: 'otlp' });
  });

  it('PRF-BLD-002: refuses an annotated bundle unless asked, and says so in the index', () => {
    const annotated = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 21, traces: 60, annotated: true });
    expect(() => prepareBlind(input([annotated], { indexText: null }))).toThrow(BlindError);
    const folder = prepareBlind(input([annotated], { indexText: null, allowAnnotated: true }));
    expect(folder.index.annotated).toBe(true);
  });

  it('PRF-BLD-005: writes held_out', () => {
    expect(prepareBlind(input(fixture, { heldOut: true })).index.held_out).toBe(true);
  });

  it('PRF-BLD-006: copies the OTLP files byte for byte, and nothing else of a bundle', () => {
    const folder = prepareBlind(input());
    for (const b of fixture) {
      const traces = folder.files.find((f) => f.path === `cases/${b.bundleId}/traces.otlp.json`)!;
      expect(traces.content).toEqual(b.files['traces.otlp.json']);
    }
    const names = new Set(folder.files.map((f) => f.path.split('/').pop()));
    expect([...names].sort()).toEqual(['blind-index.json', 'logs.otlp.json', 'query.json', 'traces.otlp.json']);
  });

  it('checks every bundle before it writes anything', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const traces = b.files['traces.otlp.json']!.slice();
    traces[3] ^= 1;
    const changed = zip({ ...b.files, 'traces.otlp.json': traces });
    expect(() => prepareBlind(input([...fixture.slice(1), { ...b, bytes: changed }], { indexText: null }))).toThrow(/traces.otlp.json/);
  });

  it('writes the telemetry, the table, or both, as asked, and says which', () => {
    const names = (projection: 'otlp' | 'tabular' | 'both') => {
      const folder = prepareBlind(input(fixture, { projection }));
      const query = JSON.parse(text(folder.files.find((f) => f.path.endsWith('query.json'))!.content));
      expect([folder.index.projection, query.projection]).toEqual([projection, projection]);
      return [...new Set(folder.files.map((f) => f.path.split('/').pop()))].sort();
    };
    expect(names('tabular')).toEqual(['blind-index.json', 'query.json', 'tabular.json']);
    expect(names('both')).toEqual(['blind-index.json', 'logs.otlp.json', 'query.json', 'tabular.json', 'traces.otlp.json']);
  });

  it('refuses a bundle whose traces are not OTLP in JSON Lines when it has to make the table', () => {
    const bad = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 }, {}, 'not json\n');
    expect(() => prepareBlind(input([bad], { indexText: null, projection: 'both' }))).toThrow(/JSON Lines/);
  });
});

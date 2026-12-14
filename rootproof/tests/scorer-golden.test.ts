import { describe, expect, it } from 'vitest';
import { CLI_LIMITS, readArchive, type ArchiveLimits } from '../src/core/archive.ts';
import { score, ScoreError, type NamedBytes, type ScoreInput } from '../src/core/scorer.ts';
import { sha256Hex } from '../src/core/sha256.ts';
import type { Scorecard } from '../src/core/types.ts';
import { answer, answerFiles, FIXTURE_ARGS, makeBundle, makeIndex, microFixture, validators, zip, type Bundle } from './fixtures.ts';

// The golden cases of 4-evaluation-plan.md section 2, with figures worked by hand, and PRF-ACC-001, -003..006.
const fixture = microFixture();
const withCause = fixture.filter((b) => b.spec.fault !== null);
const controls = fixture.filter((b) => b.spec.fault === null);
const encode = (value: string) => new TextEncoder().encode(value);

function input(answers: Map<string, Uint8Array>, overrides: Partial<ScoreInput> = {}, bundles: Bundle[] = fixture): ScoreInput {
  return {
    bundles: bundles.map((b) => ({ name: b.file, bytes: b.bytes })),
    indexText: makeIndex(bundles, FIXTURE_ARGS),
    answers: [...answers].map(([name, bytes]): NamedBytes => ({ name, bytes })),
    set: 'micro-fixture',
    kind: 'public',
    unseen: null,
    scorerVersion: 'test',
    validators,
    limits: CLI_LIMITS,
    ...overrides,
  };
}

const oracle = () => [...withCause.map((b) => answer(b, 'found', [b.origin!])), ...controls.map((b) => answer(b, 'nothing_found'))];

function refused(run: () => unknown, code: string): ScoreError {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(ScoreError);
    expect((err as ScoreError).code).toBe(code);
    return err as ScoreError;
  }
  throw new Error('scoring was not refused');
}

describe('the micro-fixture', () => {
  it('holds 8 bundles with a cause over three templates, clean and noisy, and two negative controls', () => {
    expect(withCause).toHaveLength(8);
    expect(new Set(withCause.map((b) => b.spec.template))).toEqual(new Set(['credit', 'logistics', 'healthcare']));
    expect(withCause.some((b) => b.spec.noisy) && withCause.some((b) => !b.spec.noisy)).toBe(true);
    expect(controls.map((b) => b.spec.negative)).toEqual(['inert', 'shuffled']);
    for (const b of fixture) {
      expect(b.bytes.length).toBeLessThan(50_000);
      expect(validators.groundTruth(JSON.parse(new TextDecoder().decode(b.files['ground-truth.json'])))).toBe(true);
    }
  });
});

describe('golden cases', () => {
  it('G1 oracle: every origin first, nothing found on the controls', () => {
    const { scorecard: c } = score(input(answerFiles(oracle())));
    const w = c.totals.with_cause;
    expect(w.n).toBe(8);
    expect(w.ac_at_1).toEqual({ count: 8, total: 8, share: 1, wilson_95: [0.6756, 1] });
    expect(w.ac_at_3?.share).toBe(1);
    expect(w.mrr).toBe(1);
    expect(w.service_ac_at_1?.share).toBe(1);
    expect(c.totals.negative_controls.all).toEqual({
      n: 2,
      false_alarms: { count: 0, total: 2, share: 0, wilson_95: [0, 0.6576] },
      error: { count: 0, total: 2, share: 0, wilson_95: [0, 0.6576] },
    });
    expect(c.rows!.filter((r) => r.kind === 'with_cause').every((r) => r.rank === 1 && r.first_suspect === 'cause')).toBe(true);
    expect(c.issues).toEqual({ missing_answers: [], invalid_answers: [], ignored_extra_answers: [] });
  });

  it('G2 service only: the service is not the cause', () => {
    const answers = [...withCause.map((b) => answer(b, 'found', [b.service!])), ...controls.map((b) => answer(b, 'nothing_found'))];
    const { scorecard: c } = score(input(answerFiles(answers)));
    expect(c.totals.with_cause.ac_at_1?.share).toBe(0);
    expect(c.totals.with_cause.mrr).toBe(0);
    expect(c.totals.with_cause.service_ac_at_1?.share).toBe(1);
    expect(c.rows!.filter((r) => r.kind === 'with_cause').every((r) => r.first_suspect === 'cause_service')).toBe(true);
  });

  it('G3 misled: a decoy first and the origin third', () => {
    const answers = [
      ...withCause.map((b) => answer(b, 'found', [b.decoyId, 'someone_else', b.origin!])),
      ...controls.map((b) => answer(b, 'nothing_found')),
    ];
    const w = score(input(answerFiles(answers))).scorecard.totals.with_cause;
    expect(w.ac_at_1?.share).toBe(0);
    expect(w.ac_at_3?.share).toBe(1);
    expect(w.mrr).toBe(0.3333);
    expect(w.misled).toEqual({ count: 8, total: 8, share: 1, wilson_95: [0.6756, 1] });
  });

  it('G4 false alarms: a suspect on both controls', () => {
    const answers = [...withCause.map((b) => answer(b, 'found', [b.origin!])), ...controls.map((b) => answer(b, 'found', ['anything']))];
    const n = score(input(answerFiles(answers))).scorecard.totals.negative_controls;
    expect(n.all.false_alarms).toEqual({ count: 2, total: 2, share: 1, wilson_95: [0.3424, 1] });
    expect(n.by_arm.inert?.false_alarms?.share).toBe(1);
    expect(n.by_arm.shuffled?.false_alarms?.share).toBe(1);
  });

  it('G4b tells the arms apart without index.json, by causal_model.shuffle of the scenario', () => {
    const answers = [...withCause.map((b) => answer(b, 'found', [b.origin!])), ...controls.map((b) => answer(b, 'found', ['anything']))];
    const n = score(input(answerFiles(answers), { indexText: null })).scorecard.totals.negative_controls;
    expect(Object.keys(n.by_arm)).toEqual(['inert', 'shuffled']);
    expect(n.by_arm.inert?.n).toBe(1);
    expect(n.by_arm.shuffled?.n).toBe(1);
  });

  it('G5 abstains: nothing found everywhere is neither an error nor a false alarm', () => {
    const { scorecard: c } = score(input(answerFiles(fixture.map((b) => answer(b, 'nothing_found')))));
    const w = c.totals.with_cause;
    expect(w.ac_at_1?.share).toBe(0);
    expect(w.nothing_found).toEqual({ count: 8, total: 8, share: 1, wilson_95: [0.6756, 1] });
    expect(w.error?.share).toBe(0);
    expect(c.totals.negative_controls.all.false_alarms?.share).toBe(0);
    expect(c.totals.negative_controls.all.error?.share).toBe(0);
  });

  it('G6 answers that do not fit: missing, not JSON, another outcome, an unknown bundle', () => {
    const answers = answerFiles(oracle());
    answers.delete(`${withCause[0]!.bundleId}.answer.json`);
    answers.set(`${withCause[1]!.bundleId}.answer.json`, encode('{ not json'));
    answers.set(`${withCause[2]!.bundleId}.answer.json`, encode(JSON.stringify({ ...answer(withCause[2]!, 'found', [withCause[2]!.origin!]), target_outcome: 'other.outcome=x' })));
    answers.set('unknown.answer.json', encode(JSON.stringify({ ...answer(withCause[3]!, 'found', ['x']), bundle_id: 'abcdefabcdef' })));
    const { scorecard: c } = score(input(answers));
    expect(c.totals.with_cause.error).toEqual({ count: 3, total: 8, share: 0.375, wilson_95: [0.1368, 0.6943] });
    expect(c.totals.with_cause.ac_at_1?.share).toBe(0.625);
    expect(c.issues!.ignored_extra_answers).toEqual(['unknown.answer.json']);
    expect(c.issues!.missing_answers).toEqual([withCause[0]!.file, withCause[1]!.file].sort());
    expect(c.issues!.invalid_answers.map((i) => i.reason)).toEqual(
      [`${withCause[1]!.bundleId}.answer.json`, `${withCause[2]!.bundleId}.answer.json`]
        .sort()
        .map((f) => (f.startsWith(withCause[1]!.bundleId) ? 'not JSON' : 'target_outcome differs from the answer key')),
    );
  });

  it('G6 refuses two files with one bundle_id, two tool versions, and one tool through two adapters', () => {
    const twice = answerFiles(oracle());
    twice.set('copy.json', encode(JSON.stringify(oracle()[0])));
    refused(() => score(input(twice)), 'duplicate_answer');

    const versions = oracle();
    versions[0] = { ...versions[0], tool: { name: 'example-tool', version: '2.0' } };
    refused(() => score(input(answerFiles(versions))), 'mixed_tools');

    const adapters = oracle();
    adapters[0] = { ...adapters[0], adapter: { name: 'cli-adapter', version: '0.1' } };
    refused(() => score(input(answerFiles(adapters))), 'mixed_tools');
  });

  it('G7 hostile archive: answers with ../ground-truth.json, and a bundle that inflates past the limit', () => {
    const answers = zip({ '../ground-truth.json': encode('{}') });
    expect(() => readArchive(answers, CLI_LIMITS)).toThrow(/\.\./);
    const bomb = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 }, {
      files: { 'traces.otlp.json': new Uint8Array(3_000_000) },
    });
    const small: ArchiveLimits = { maxArchiveBytes: 1_000_000, maxEntries: 2000, maxInflatedBytes: 1_000_000 };
    refused(() => score(input(answerFiles([answer(bomb, 'nothing_found')]), { indexText: null, limits: small }, [bomb])), 'invalid_archive');
  });

  it('G8 held-out: the totals only, and nothing that names a fault or a bundle', () => {
    const { scorecard: c, json, markdown } = score(input(answerFiles(oracle()), { kind: 'held-out', set: 'set-a' }));
    for (const key of ['splits', 'rows', 'issues', 'unseen_faults'] as const) expect(c).not.toHaveProperty(key);
    expect(c.bundles_provenance).not.toHaveProperty('index_args');
    expect(c.totals.with_cause.ac_at_1?.share).toBe(1);
    const faults = new Set(withCause.map((b) => b.spec.fault!));
    for (const text of [json, markdown]) {
      for (const fault of faults) expect(text).not.toContain(fault);
      for (const b of fixture) {
        expect(text).not.toContain(b.file);
        expect(text).not.toContain(b.bundleId);
      }
    }
    expect(validators.scorecard(c)).toBe(true);
  });
});

describe('acceptance', () => {
  it('PRF-ACC-001: the same bytes, whatever the order or line endings of the answer files', () => {
    const a = score(input(answerFiles(oracle())));
    const crlf = new Map([...answerFiles(oracle())].reverse().map(([name, bytes]) => [name, encode(new TextDecoder().decode(bytes).replace(/\n/g, '\r\n'))]));
    const b = score(input(crlf));
    expect(sha256Hex(b.json)).toBe(sha256Hex(a.json));
    expect(sha256Hex(b.markdown)).toBe(sha256Hex(a.markdown));
    expect(a.json.endsWith('}\n')).toBe(true);
    expect(a.markdown.includes('\r')).toBe(false);
    expect(JSON.parse(a.json)).toEqual(a.scorecard);
  });

  it('PRF-ACC-003: a changed bundle stops the run before an answer key is read', () => {
    const b = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 });
    const traces = b.files['traces.otlp.json']!.slice();
    traces[3] ^= 1;
    // the answer key is not even JSON: had it been read, the error would say so
    const changed = { ...b, bytes: zip({ ...b.files, 'traces.otlp.json': traces, 'ground-truth.json': b.files['ground-truth.json']! }) };
    const err = refused(() => score(input(answerFiles([answer(b, 'nothing_found')]), { indexText: null }, [changed])), 'invalid_bundle');
    expect(err.message).toContain('traces.otlp.json');
    const broken = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60 }, { files: { 'ground-truth.json': encode('not json') } });
    const tampered = { ...broken, bytes: zip({ ...broken.files, 'traces.otlp.json': traces }) };
    expect(refused(() => score(input(new Map(), { indexText: null }, [tampered])), 'invalid_bundle').message).toContain('traces.otlp.json');
  });

  it('PRF-ACC-004: two tools, or one tool through two adapters, are refused', () => {
    const two = oracle();
    two[0] = { ...two[0], tool: { name: 'dowhy-gcm', version: '0.14' } };
    for (let i = 1; i < two.length; i++) two[i] = { ...two[i], tool: { name: 'baro', version: '0.1' } };
    refused(() => score(input(answerFiles(two))), 'mixed_tools');
    const viaTwo = oracle().map((a, i) => ({ ...a, adapter: { name: i % 2 ? 'http-adapter' : 'cli-adapter', version: '0.1' } }));
    refused(() => score(input(answerFiles(viaTwo))), 'mixed_tools');
  });

  it('PRF-ACC-005: abstain, error and false alarm on a negative control', () => {
    const control = controls[0]!;
    const figuresFor = (a: Record<string, unknown>) =>
      score(input(answerFiles([a]), { indexText: null }, [control])).scorecard.totals.negative_controls.all;
    const a = figuresFor(answer(control, 'nothing_found'));
    expect([a.false_alarms?.count, a.error?.count]).toEqual([0, 0]);
    const b = figuresFor(answer(control, 'found', ['some_agent']));
    expect([b.false_alarms?.count, b.error?.count]).toEqual([1, 0]);
    const c = figuresFor(answer(control, 'error'));
    expect([c.false_alarms?.count, c.error?.count]).toEqual([0, 1]);
  });

  it('PRF-ACC-006: a held-out name that names a fault, and unseen faults with a held-out set, are refused', () => {
    refused(() => score(input(answerFiles(oracle()), { kind: 'held-out', set: 'hard-stale-cache-set' })), 'validation_failed');
    refused(() => score(input(answerFiles(oracle()), { kind: 'held-out', unseen: ['hot_swap'] })), 'validation_failed');
  });
});

describe('splits and order', () => {
  const card = (): Scorecard => score(input(answerFiles(oracle()), { unseen: ['hot_swap', 'model_drift'] })).scorecard;

  it('sorts path length and size by number, the rest by text', () => {
    const s = card().splits!;
    expect(Object.keys(s.by_path_length!)).toEqual(['1', '2', '3', '4', 'none']);
    expect(Object.keys(s.by_size!)).toEqual(['60', '200']);
    expect(Object.keys(s.by_template!)).toEqual(['credit', 'healthcare', 'logistics']);
    expect(Object.keys(s.by_noise!)).toEqual(['clean', 'noisy']);
    expect(Object.keys(s.by_unseen!)).toEqual(['none', 'seen', 'unseen']);
    expect(s.by_unseen!.unseen!.with_cause.n).toBe(2);
    expect(s.by_fault_type!.none!.negative_controls.all.n).toBe(2);
  });

  it('counts the noise of a scenario by its realism', () => {
    const s = card().splits!;
    expect(s.by_noise!.noisy!.with_cause.n).toBe(3);
    expect(s.by_noise!.clean!.with_cause.n).toBe(5);
  });

  it('names the tool, the scorer, the versions and the hash of the set', () => {
    const c = card();
    expect(c.tool).toEqual({ name: 'example-tool', version: '1.0' });
    expect(c.adapter).toBeNull();
    expect(c.scorer).toEqual({ name: 'rootproof', version: 'test' });
    expect(c.bundles_provenance.generator_versions).toEqual(['1.0.0']);
    expect(c.bundles_provenance.index_args).toEqual(FIXTURE_ARGS);
    const lines = fixture.map((b) => `${b.bundleId}:${b.manifestSha256}\n`).sort().join('');
    expect(c.bundles_provenance.bundles_sha256).toBe(sha256Hex(lines));
    expect(c.unseen_faults).toEqual(['hot_swap', 'model_drift']);
  });

  it('sorts rows by file, then bundle_id', () => {
    const files = card().rows!.map((r) => r.file);
    expect(files).toEqual([...files].sort());
  });

  it('writes text from a tool as text in the Markdown', () => {
    const named = oracle().map((a) => ({ ...a, tool: { name: '<img src=x onerror=alert(1)>|x', version: '1' } }));
    const { markdown } = score(input(answerFiles(named)));
    // every < > | ( ) is escaped, so Markdown shows them as characters and no HTML is made
    expect(markdown).not.toMatch(/(^|[^\\])[<>]/m);
    expect(markdown).toContain('\\<img src=x onerror=alert\\(1\\)\\>\\|x');
  });
});

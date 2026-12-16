import { describe, expect, it } from 'vitest';
import { CLI_LIMITS } from '../src/core/archive.ts';
import { inspect, inspectionText, printable } from '../src/core/inspect.ts';
import { ScoreError } from '../src/core/scorer.ts';
import { answer, makeBundle, validators, type Bundle } from './fixtures.ts';

// `rootproof inspect`: one bundle beside one answer, read by the name rules of scoring.md sections 3 and 4.
const cause = makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 60, pathLength: 2 });
const inert = makeBundle({ template: 'credit', fault: null, negative: 'inert', seed: 9, traces: 60 });
const shuffled = makeBundle({ template: 'credit', fault: null, negative: 'shuffled', seed: 10, traces: 60 });

const look = (bundle: Bundle, value: Record<string, unknown> | null) =>
  inspect({
    file: bundle.file,
    bytes: bundle.bytes,
    answer: value === null ? null : () => ({ file: 'a.answer.json', value }),
    validators,
    limits: CLI_LIMITS,
  });

describe('inspect', () => {
  it('shows what was planted, and needs no answer', () => {
    const r = look(cause, null);
    expect(r.negative).toBeNull();
    expect(r.planted.origin).toBe(cause.origin);
    expect(r.planted.service).toBe(cause.service);
    expect(r.planted.chain).toHaveLength(2);
    expect(r.planted.decoys.map((d) => d.decoy_id)).toContain(cause.decoyId);
    expect(r.answer).toBeNull();
    expect(inspectionText(r)).toContain(`origin  ${cause.origin}`);
  });

  it('reads each suspect by the sets of scoring.md and ranks the origin', () => {
    const r = look(cause, answer(cause, 'found', ['credit_agent_1', cause.origin!, cause.decoyId, 'somewhere_else']));
    expect(r.answer!.suspects.map((s) => s.class)).toEqual(['path', 'cause', 'decoy', 'other']);
    expect(r.answer!.rank).toBe(2);
    expect(r.answer!.first_suspect).toBe('path');
    expect(r.answer!.false_alarm).toBeNull();
    expect(inspectionText(r)).toContain('The origin: rank 2;');
  });

  it('counts any suspect on a negative control as a false alarm, and tells the arm', () => {
    const named = look(inert, answer(inert, 'found', ['credit_agent_1']));
    expect(named.negative).toBe('inert');
    expect(named.answer!.suspects[0]!.class).toBe('false_alarm');
    expect(named.answer!.false_alarm).toBe(true);
    expect(named.answer!.rank).toBeNull();
    const quiet = look(shuffled, answer(shuffled, 'nothing_found'));
    expect(quiet.negative).toBe('shuffled');
    expect(quiet.answer!.false_alarm).toBe(false);
    expect(inspectionText(quiet)).toContain('No false alarm');
  });

  it('counts an answer about another outcome as an error, as the scorer does (scoring.md section 1)', () => {
    const other = (bundle: Bundle, name: string) => look(bundle, { ...answer(bundle, 'found', [name]), target_outcome: 'another.outcome=yes' });
    const r = other(cause, cause.origin!);
    expect(r.answer).toMatchObject({ other_outcome: true, rank: null, service_rank: null, first_suspect: 'error', false_alarm: null });
    expect(r.answer!.suspects).toMatchObject([{ component: cause.origin, class: null }]);
    expect(inspectionText(r)).toContain('Counted as an error: the answer is about the outcome another.outcome=yes');
    expect(inspectionText(r)).not.toMatch(/rank 1|the cause\b/);
    expect(other(inert, 'x').answer).toMatchObject({ other_outcome: true, first_suspect: null, false_alarm: false });
    expect(look(cause, answer(cause, 'found', [cause.origin!])).answer).toMatchObject({ other_outcome: false, rank: 1 });
  });

  it('does not call an error on a negative control a pass', () => {
    expect(inspectionText(look(inert, answer(inert, 'error')))).toContain('not a pass either');
  });

  it('refuses an answer to another bundle, or one that is not valid', () => {
    expect(() => look(cause, answer(inert, 'found', ['x']))).toThrow(/answers bundle/);
    expect(() => look(cause, { bundle_id: cause.bundleId })).toThrow(ScoreError);
  });

  it('prints text from a file without control characters, on one line', () => {
    const evil = answer(cause, 'found', [`${cause.origin}\u001b[2J`], { name: 'tool\u202e\nname', version: '1' }, {});
    (evil.suspects as Array<Record<string, unknown>>)[0]!.reason = 'line one\r\nline two\u0007';
    const out = inspectionText(look(cause, evil));
    expect(out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\u202e]/);
    expect(out).toContain('line one line two');
    expect(printable('a'.repeat(100), 10)).toHaveLength(10);
  });
});

import { describe, expect, it } from 'vitest';
import { parseToolAnswer } from '../src/core/answer.ts';
import { BundleSession } from '../src/core/bundle-session.ts';
import {
  FLOW_1_READ_SPAN,
  FLOW_1_TRACE_ID,
  FLOW_2_TRACE_ID,
  makeLargeBundle,
  makeSampleAnswer,
  makeSampleBundle,
  SAMPLE_BUNDLE_ID,
  SHARED_SPAN_ID,
  SHARED_TRACE_ID,
  textBytes,
} from './fixtures.ts';

describe('OTLP trace parsing, bidirectional span links & performance (RG-004, RG-010, RG-011)', () => {
  it('separates shared-state runs from flows and wires forward links and reverse back-links', () => {
    const sample = makeSampleBundle();
    const session = new BundleSession();
    const loaded = session.openBundle('sample.zip', sample.bytes);

    expect(loaded.meta.flowCount).toBe(2);
    expect(loaded.meta.sharedRunCount).toBe(1);
    expect(loaded.traces.map((t) => [t.traceId, t.kind])).toEqual([
      [SHARED_TRACE_ID, 'shared'],
      [FLOW_1_TRACE_ID, 'flow'],
      [FLOW_2_TRACE_ID, 'flow'],
    ]);

    const sharedTrace = loaded.traces.find((t) => t.traceId === SHARED_TRACE_ID)!;
    const sharedSpan = sharedTrace.spans.find((s) => s.spanId === SHARED_SPAN_ID)!;
    expect(sharedSpan.component).toBe('tool:bureau_feed_sync');
    expect(sharedSpan.events).toHaveLength(1);
    expect(sharedSpan.backLinks).toEqual([
      {
        fromTraceId: FLOW_1_TRACE_ID,
        fromSpanId: FLOW_1_READ_SPAN,
        fromTraceKind: 'flow',
        fromService: 'credit-orchestrator',
        fromSpanName: 'read_bureau_profile',
      },
    ]);

    const flow1 = loaded.traces.find((t) => t.traceId === FLOW_1_TRACE_ID)!;
    const readSpan = flow1.spans.find((s) => s.spanId === FLOW_1_READ_SPAN)!;
    expect(readSpan.depth).toBe(1);
    expect(readSpan.links).toHaveLength(1);
    expect(readSpan.links[0]!.targetExists).toBe(true);
    expect(readSpan.links[0]!.targetKind).toBe('shared');
    expect(readSpan.links[0]!.traceId).toBe(SHARED_TRACE_ID);
    expect(readSpan.links[0]!.spanId).toBe(SHARED_SPAN_ID);
  });

  it('keeps groundTruth sealed until setKeyVisible(true) is requested', () => {
    const sample = makeSampleBundle();
    const session = new BundleSession();
    const view = session.openBundle('sample.zip', sample.bytes);
    expect(JSON.stringify(view)).not.toContain('SECRET_CANARY');

    const revealed = session.setKeyVisible(true);
    expect(revealed.visible).toBe(true);
    expect(revealed.key?.root_cause?.origin).toBe('tool:bureau_feed_sync');

    const hiddenAgain = session.setKeyVisible(false);
    expect(hiddenAgain.visible).toBe(false);
    expect(hiddenAgain.key).toBeNull();
    expect(session.marks(SHARED_TRACE_ID)).toBeNull();
  });

  it('RG-015: reads each suspect against the key with Rootproof\'s scoring code, and only while the key shows', () => {
    const session = new BundleSession();
    session.openBundle('sample.zip', makeSampleBundle().bytes);
    session.openAnswer(
      makeSampleAnswer(SAMPLE_BUNDLE_ID, {
        suspects: [
          { component: 'noisy_audit_writer' },
          { component: 'agent:kyc_agent' },
          { component: 'feed-sync-service' },
          { component: 'Tool:Bureau-Feed-Sync' },
          { component: 'something_else' },
        ],
      }),
    );
    // a class of a suspect is a part of the key: none of it leaves the session while the key is hidden
    expect(session.readAnswer()).toBeNull();

    session.setKeyVisible(true);
    expect(session.readAnswer()).toEqual({
      classes: ['decoy', 'path', 'cause_service', 'cause', 'other'],
      rank: 4,
      service_rank: 3,
      first_suspect: 'decoy',
      false_alarm: null,
      other_outcome: false,
    });

    session.setKeyVisible(false);
    expect(session.readAnswer()).toBeNull();
    session.setKeyVisible(true);
    session.clearAnswer();
    expect(session.readAnswer()).toBeNull();
  });

  it('RG-015: counts an answer about another outcome as an error, as the scorer does, and an error on a negative control is no pass', () => {
    const read = (answer: Record<string, unknown>, control = false) => {
      const session = new BundleSession();
      session.openBundle('sample.zip', makeSampleBundle(control ? { groundTruthOverride: { inert: true } } : {}).bytes);
      session.openAnswer(makeSampleAnswer(SAMPLE_BUNDLE_ID, answer));
      session.setKeyVisible(true);
      return session.readAnswer();
    };
    const error = { classes: [], rank: null, service_rank: null, first_suspect: 'error' };
    const cause = { suspects: [{ component: 'tool:bureau_feed_sync' }] };
    expect(read(cause)).toMatchObject({ classes: ['cause'], rank: 1, other_outcome: false });
    expect(read({ ...cause, target_outcome: 'another.outcome=yes' })).toEqual({ ...error, false_alarm: null, other_outcome: true });
    expect(read({ ...cause, target_outcome: 'another.outcome=yes' }, true)).toEqual({ ...error, false_alarm: false, other_outcome: true });
    expect(read({ status: 'error', suspects: [], error: 'broke' }, true)).toEqual({ ...error, false_alarm: false, other_outcome: false });
    expect(read({ status: 'nothing_found', suspects: [] }, true)).toMatchObject({ first_suspect: 'nothing_found', false_alarm: false });
    expect(read(cause, true)).toMatchObject({ classes: ['false_alarm'], first_suspect: 'other', false_alarm: true });
  });

  it('RG-004: opens and parses a 4,000-flow bundle well within 10 seconds', () => {
    const largeZip = makeLargeBundle(4000);
    const session = new BundleSession();
    const t0 = performance.now();
    const loaded = session.openBundle('large-4000.zip', largeZip);
    const elapsedMs = performance.now() - t0;

    expect(loaded.meta.flowCount).toBe(4000);
    expect(loaded.meta.spanCount).toBe(8000);
    expect(elapsedMs).toBeLessThan(10_000);
  });
});

describe('Tool answer validation (RG-015)', () => {
  it('accepts a valid answer matching bundle_id and refuses a mismatched bundle_id', () => {
    const parsed = parseToolAnswer(makeSampleAnswer(SAMPLE_BUNDLE_ID), SAMPLE_BUNDLE_ID);
    expect(parsed.suspects).toHaveLength(2);
    expect(parsed.suspects[0]!.component).toBe('tool:bureau_feed_sync');

    expect(() => parseToolAnswer(makeSampleAnswer('000011112222'), SAMPLE_BUNDLE_ID)).toThrow(
      /bundle_id mismatch: answer is for bundle 000011112222, open bundle is 47e04b13d4d0/,
    );
  });

  it('refuses invalid JSON or answers that violate answer.schema.json', () => {
    expect(() => parseToolAnswer(textBytes('{not json'), SAMPLE_BUNDLE_ID)).toThrow(/not valid JSON/);
    const badStatus = textBytes(
      JSON.stringify({
        answer_version: '0.1',
        bundle_id: SAMPLE_BUNDLE_ID,
        target_outcome: 'policy_agent.credit.decision=deny',
        tool: { name: 't', version: '1' },
        status: 'nothing_found',
        suspects: [{ component: 'agent:x' }],
      }),
    );
    expect(() => parseToolAnswer(badStatus, SAMPLE_BUNDLE_ID)).toThrow(/answer\.schema\.json/);
  });
});

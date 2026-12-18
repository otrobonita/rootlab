import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { plainCause, plainField, plainName, plainValue, verdictOf } from '../src/core/plain-cause.ts';
import type { AnswerReading, GroundTruth, GroundTruthRootCause, SignalCarrier } from '../src/core/types.ts';

const cause = (origin: string, description: string, signal: SignalCarrier = { attributes: { 'clinical.verified_daily_limit_mg': 181 } }): GroundTruthRootCause =>
  ({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), origin, signal, event_name: null, timestamp_unix_nano: '1', description }) as GroundTruthRootCause;
const tell = (...args: Parameters<typeof cause>) => plainCause({ root_cause: cause(...args), chain: [], inert: false })!;
const THEN = 'clinical.verified_daily_limit_mg = 181, where the replay has 2570.';

describe('the key in plain words (RG-014)', () => {
  it('says what each kind of fault did, in the words Rootplant gives it', () => {
    const said = (origin: string, how: string) => tell(origin, `x ${how}: ${THEN}`).what;
    expect(said('agent:dose_agent', 'does not receive clinical.formulary_daily_limit_mg and falls back to a default')).toBe('The dose agent never received the formulary daily limit. It filled in a default value, and carried on.');
    expect(said('agent:risk_agent', 'reads credit.income where it should read credit.dti_ratio')).toBe('The risk agent read the income, where it should have read the dti ratio.');
    expect(said('agent:dose_agent', 'reads clinical.limit_mg as it was 1 case(s) earlier')).toBe('The dose agent read an old limit: the one from the trace before.');
    expect(said('agent:dose_agent', 'reads clinical.limit_mg as it was 3 case(s) earlier')).toContain('from 3 traces before');
    expect(said('agent:capacity_agent', 'multiplies its value by 2')).toBe('The capacity agent counted the same thing twice.');
    expect(said('agent:risk_agent', 'multiplies its value by 0.2')).toContain('only a part of what it should have: 20 %');
    expect(said('tool:formulary_fetch', 'writes a value shifted down by 1.2 on its working scale')).toBe('The tool formulary fetch wrote a value that was too low.');
    expect(tell('tool:list_sync', 'The run of list_sync sets credit.list_age_h = 27.1, where the replay has 2.1. Every flow that reads this run is decided with it.', { attributes: { 'credit.list_age_h': 27.1 } })).toMatchObject({
      what: 'A background job, the list sync, left a wrong value behind. Every trace that read from it went on with that value.',
      values: [{ field: 'list age (hours)', wrote: '27.1', should: '2.1' }],
    });
    expect(tell('tool:fetch', 'fetch writes a value shifted up by 3.3 on its working scale: duration_ms = 5209, where the replay has 192.', { duration_ms: 5209 })).toMatchObject({
      what: 'The tool fetch was much slower than it should be.',
      values: [{ field: 'duration (ms)', wrote: '5,209', should: '192' }],
    });
  });

  it('shows a wording it does not know as it is, and makes nothing up', () => {
    const text = 'Something that no rule knows happened here.';
    expect(tell('agent:a', text)).toMatchObject({ what: text, values: [{ wrote: '181', should: null }] });
  });

  it('tells no story when there is nothing to find', () => {
    expect(plainCause({ root_cause: null, chain: [], inert: true })).toBeNull();
    expect(plainCause({ root_cause: cause('agent:a', THEN), chain: [], inert: true })).toBeNull();
  });

  it('reads two values of one step, and a decision that has no number', () => {
    const hop = (attributes: Record<string, unknown>, explanation: string) => ({ hop: 1, agent: 'policy_agent', traceId: 'a', spanId: 'b', mechanism: 'data' as const, signal: { attributes }, explanation });
    const path = plainCause({
      root_cause: cause('agent:a', THEN),
      inert: false,
      chain: [hop({ 'c.q': 0.5, 'c.limit_mg': 1051 }, 'c.q = 0.5, where the replay has 0.9241; c.limit_mg = 1051, where the replay has 1435.'), hop({ 'c.decision': 'deny' }, 'c.decision = deny, the replay decides otherwise.')],
    })!.path;
    expect(path[0]!.values).toEqual([{ field: 'q', wrote: '0.5', should: '0.9241' }, { field: 'limit (mg)', wrote: '1,051', should: '1,435' }]);
    expect(path[1]!.values).toEqual([{ field: 'decision', wrote: 'deny', should: null }]);
  });

  it('says of the example what its key says', () => {
    const key = JSON.parse(new TextDecoder().decode(unzipSync(new Uint8Array(readFileSync('public/example/medicine-orders.zip')))['ground-truth.json']!)) as GroundTruth;
    const story = plainCause(key)!;
    expect(story.what).toBe('The dose verification agent never received the formulary daily limit. It filled in a default value, and carried on.');
    expect(story.values).toEqual([{ field: 'verified daily limit (mg)', wrote: '181', should: '2,570' }]);
    expect(story.path.map((step) => step.who)).toEqual(['dose capacity agent', 'safety agent', 'dispensing policy agent']);
  });

  it('writes names and numbers as a person does', () => {
    expect([plainName('tool:formulary_feed_sync'), plainName('kyc-agent'), plainName('x')]).toEqual(['formulary feed sync', 'kyc agent', 'x']);
    expect([plainField('clinical.limit_mg'), plainField('clinical.limit_mg', false), plainField('mg'), plainField('credit.decision')]).toEqual(['limit (mg)', 'limit', 'mg', 'decision']);
    expect([plainValue(12345), plainValue('999'), plainValue('deny'), plainValue(0.0224), plainValue('')]).toEqual(['12,345', '999', 'deny', '0.0224', '']);
  });
});

describe('how an answer did, in plain words (RG-015)', () => {
  const reading = (more: Partial<AnswerReading>): AnswerReading => ({ classes: [], rank: null, service_rank: null, first_suspect: 'other', false_alarm: null, other_outcome: false, ...more });
  it('is right only when the root cause was named first, or rightly nothing', () => {
    expect(verdictOf(reading({ first_suspect: 'cause', rank: 1 })).tone).toBe('right');
    expect(verdictOf(reading({ false_alarm: false, first_suspect: 'nothing_found' })).tone).toBe('right');
    expect(verdictOf(reading({ first_suspect: 'cause_service', rank: 2 })).tone).toBe('close');
    for (const first_suspect of ['path', 'decoy', 'other', 'nothing_found', 'error'] as const) expect(verdictOf(reading({ first_suspect })).tone, first_suspect).toBe('wrong');
    expect(verdictOf(reading({ false_alarm: true })).title).toBe('A false alarm');
    expect(verdictOf(reading({ false_alarm: false, first_suspect: 'error' })).tone).toBe('wrong');
    expect(verdictOf(reading({ first_suspect: 'cause', rank: 1, other_outcome: true })).tone).toBe('wrong');
  });
  it('says where the root cause stands on the list', () => {
    expect(verdictOf(reading({ first_suspect: 'path', rank: 3 })).text).toContain('number 3 on its list');
    expect(verdictOf(reading({ first_suspect: 'decoy' })).text).toContain('not on its list');
  });
});

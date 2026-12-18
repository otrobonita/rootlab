import { readFileSync } from 'node:fs';
import axe from 'axe-core';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { BundleSession } from '../src/core/bundle-session.ts';
import { guessVerdict, plainCause, plainField, plainName, plainValue, verdictOf } from '../src/core/plain-cause.ts';
import type { AnswerReading, GroundTruth, GuessReply, GroundTruthRootCause, SignalCarrier } from '../src/core/types.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { ERROR_TRACE, EXAMPLE_TRACE } from '../src/ui/example.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';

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

describe('a guess of the reader (RG-022)', () => {
  const example = () => {
    const session = new BundleSession();
    const { index } = session.readBundle('example.zip', new Uint8Array(readFileSync('public/example/medicine-orders.zip')));
    index.build();
    const guess = (traceId: string, component: string) => session.guess(traceId, session.trace(traceId).spans.find((s) => s.component === component)!.spanId);
    return { session, index, guess };
  };

  it('is classed as the suspect of a tool is, and knows where the step went wrong', () => {
    const { session, index, guess } = example();
    expect(guess(EXAMPLE_TRACE, 'agent:dose_verification_agent')).toEqual({ kind: 'cause', error: false });
    expect(guess(EXAMPLE_TRACE, 'tool:weight_lookup')).toEqual({ kind: 'cause_service', error: false });
    for (const harmed of ['agent:dose_capacity_agent', 'agent:safety_agent', 'agent:dispensing_policy_agent']) expect(guess(EXAMPLE_TRACE, harmed).kind).toBe('path');
    expect(guess(EXAMPLE_TRACE, 'agent:patient_screening_agent').kind).toBe('decoy');
    expect(guess(EXAMPLE_TRACE, 'agent:order_intake_agent').kind).toBe('other');
    // the red error that a reader fell for
    expect(guess(ERROR_TRACE, 'tool:notify_ward')).toEqual({ kind: 'other', error: true });
    // the right step of an order that went well
    expect(guess(ERROR_TRACE, 'agent:dose_verification_agent').kind).toBe('elsewhere');
    expect(session.guess(null, null).kind).toBe('nothing_wrong');
    expect(() => session.guess(EXAMPLE_TRACE, 'no such span')).toThrow(/does not hold/);
    // every step has a class, and asking does not turn the key on
    for (const row of index.rows(0, 20)) for (const span of session.trace(row.traceId).spans) expect(session.guess(row.traceId, span.spanId).kind).toBeTruthy();
    expect(session.marks(EXAMPLE_TRACE)).toBeNull();
    expect(() => session.fileFields('ground-truth.json', [], 0)).toThrow(/tells the answer/);
  });

  it('says how near it is, and never what the answer is', () => {
    const kinds: GuessReply['kind'][] = ['cause', 'elsewhere', 'cause_service', 'path', 'decoy', 'other', 'false_alarm', 'nothing_right', 'nothing_wrong'];
    const said = kinds.map((kind) => guessVerdict({ kind, error: false }));
    expect(new Set(said.map((v) => v.title)).size).toBe(kinds.length);
    expect(kinds.filter((_, at) => said[at]!.tone === 'right')).toEqual(['cause', 'nothing_right']);
    expect(guessVerdict({ kind: 'other', error: true }).title).toBe('A real error, but not the cause');
  });

  it('is on offer only where there is a key', async () => {
    const session = new BundleSession();
    async function* bytes() {
      yield new TextEncoder().encode(JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: 'a', spanId: 'b', startTimeUnixNano: '1', endTimeUnixNano: '2' }] }] }] }));
    }
    const { index } = await session.openTraces('own.json', bytes());
    index.build();
    expect(() => session.guess('a', 'b')).toThrow(/no answer key/);
  });

  it('stands on the page with the key hidden, and is told again beside the key', async () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('example.zip', new Uint8Array(readFileSync('public/example/medicine-orders.zip')));
    const settle = () => new Promise((r) => setTimeout(r, 120));
    const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text && !b.closest('[hidden]'));
    const THIS = 'I think this is the root cause';
    const choose = async (component: string) => {
      [...host.querySelectorAll<HTMLButtonElement>('button[data-span-id]')].find((b) => b.textContent!.startsWith(component))!.click();
      button(THIS)!.click();
      await settle();
    };
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = EXAMPLE_TRACE;
    search.dispatchEvent(new Event('input'));
    await settle();
    host.querySelector<HTMLButtonElement>('.rg-trace-row')!.click();
    await settle();

    await choose('agent:dose_capacity_agent');
    expect(host.querySelector('[data-section="span"] [data-guess]')!.textContent).toContain('Harmed, but not where it began');
    expect((document.activeElement as HTMLElement).dataset.guess).toBe('path');
    expect(button(THIS)).toBeUndefined();
    expect(host.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('.rg-workspace')!.outerHTML).not.toMatch(/never received|tool_timeout/);
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    await choose('agent:dose_verification_agent');
    expect(host.querySelector('[data-section="span"] [data-guess]')!.textContent).toContain('You found it');
    expect(host.querySelector('.rg-badge-found')!.textContent).toBe('you found it');
    await app.setKeyVisible(true);
    expect(host.querySelector('.rg-guessed')!.textContent).toBe('You found it with guess number 2.');
    expect(button(THIS)).toBeUndefined();
    app.dispose();
  });
});

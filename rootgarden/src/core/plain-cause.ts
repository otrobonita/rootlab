/**
 * The answer key in plain words (RG-014, RG-015): what went wrong, what each step wrote and what it should have been, and how
 * an answer did. It is worked out from the fields of the key and the wording Rootplant gives them, by rules and without a model.
 * A wording that no rule knows is shown as it is, so nothing is ever said that the key does not say.
 */

import type { AnswerReading, GroundTruthHop, GroundTruthRootCause, GuessReply, KeyView, SignalCarrier } from './types.ts';

const UNITS: Record<string, string> = { mg: 'mg', ms: 'ms', min: 'minutes', h: 'hours' };

/** `agent:dose_verification_agent` as a person says it: "dose verification agent". */
export const plainName = (name: string): string => name.replace(/^(?:agent|tool):/, '').replace(/[_-]+/g, ' ').trim() || name;

/** `clinical.verified_daily_limit_mg` as a person says it: "verified daily limit (mg)", or without the unit in a sentence. */
export function plainField(attribute: string, withUnit = true): string {
  const words = attribute.slice(attribute.indexOf('.') + 1).split(/[_.]+/).filter(Boolean);
  const unit = words.length > 1 ? UNITS[words.at(-1)!] : undefined;
  return unit ? `${words.slice(0, -1).join(' ')}${withUnit ? ` (${unit})` : ''}` : words.join(' ') || attribute;
}

export function plainValue(value: unknown): string {
  const text = String(value);
  const number = Number(text);
  return text.trim() !== '' && Number.isFinite(number) && Math.abs(number) >= 1000 ? number.toLocaleString('en-US', { maximumFractionDigits: 4 }) : text;
}

/** One value that a step wrote, and what it should have been: null when the key only says that it was something else. */
export interface PlainValue {
  field: string;
  wrote: string;
  should: string | null;
}

/** `x = 1, where the replay has 2; y = deny, the replay decides otherwise.` The replay is the same test case without the fault. */
function valuesOf(signal: SignalCarrier | undefined, text: string): PlainValue[] {
  const written: Array<[string, unknown]> = [...Object.entries(signal?.attributes ?? {}), ...(signal?.duration_ms === undefined ? [] : [['duration_ms', signal.duration_ms] as [string, unknown]])];
  return written.map(([name, value]) => {
    const at = text.indexOf(`${name} = `);
    const should = at < 0 ? null : /^[^;]*?, where the replay has (.+?)(?=;|\. |\.?$)/.exec(text.slice(at))?.[1];
    return { field: plainField(name), wrote: plainValue(value), should: should === undefined || should === null ? null : plainValue(should) };
  });
}

/** What the step did wrong, by the ways in which Rootplant plants a fault (specs/causal-world-plan.md, section 3). */
function deed(cause: GroundTruthRootCause, who: string): string | null {
  const text = cause.description;
  let m = /does not receive (\S+) and falls back to a default/.exec(text);
  if (m) return `The ${who} never received the ${plainField(m[1]!, false)}. It filled in a default value, and carried on.`;
  m = /reads (\S+) where it should read (\S+?):/.exec(text);
  if (m) return `The ${who} read the ${plainField(m[1]!, false)}, where it should have read the ${plainField(m[2]!, false)}.`;
  m = /reads (\S+) as it was (\d+) /.exec(text);
  if (m) return `The ${who} read an old ${plainField(m[1]!, false)}: the one from ${m[2] === '1' ? 'the trace' : `${m[2]} traces`} before.`;
  m = /multiplies its value by ([\d.]+):/.exec(text);
  if (m) {
    const factor = Number(m[1]);
    return factor > 1 ? `The ${who} counted the same thing ${factor === 2 ? 'twice' : `${m[1]} times`}.` : `The ${who} got only a part of what it should have: ${Math.round(factor * 100)} %.`;
  }
  m = /writes a value shifted (up|down) by /.exec(text);
  if (m) return cause.signal.duration_ms !== undefined ? `The ${who} was much ${m[1] === 'up' ? 'slower' : 'faster'} than it should be.` : `The ${who} wrote a value that was too ${m[1] === 'up' ? 'high' : 'low'}.`;
  if (/^The run of \S+ sets /.test(text)) return `A background job, the ${who}, left a wrong value behind. Every trace that read from it went on with that value.`;
  return null;
}

export interface PlainCause {
  who: string;
  /** What went wrong, in a sentence or two. */
  what: string;
  values: PlainValue[];
  /** The steps that the harm went through, in order. */
  path: Array<{ hop: GroundTruthHop; who: string; values: PlainValue[] }>;
}

/** The key in plain words; null for a test case with nothing to find. */
export function plainCause(key: Pick<KeyView, 'root_cause' | 'chain' | 'inert'>): PlainCause | null {
  const cause = key.root_cause;
  if (!cause || key.inert) return null;
  const name = plainName(cause.origin ?? cause.service ?? cause.spanId);
  // a tool is no person in the process, and a reader who meets "the formulary fetch" asks what it is
  const who = cause.origin?.startsWith('tool:') && !/^The run of /.test(cause.description) ? `tool ${name}` : name;
  return {
    who,
    what: deed(cause, who) ?? cause.description,
    values: valuesOf(cause.signal, cause.description),
    path: key.chain.map((hop) => ({ hop, who: plainName(hop.agent ?? hop.step ?? hop.service ?? `step ${hop.hop}`), values: valuesOf(hop.signal, hop.explanation) })),
  };
}

export interface Verdict {
  tone: 'right' | 'close' | 'wrong';
  title: string;
  text: string;
}

/** How an answer did, in a few words: what Rootproof's scoring code found, and no judgement of its own. */
export function verdictOf(reading: AnswerReading): Verdict {
  if (reading.other_outcome) return { tone: 'wrong', title: 'It answered another question', text: 'The answer is about another outcome than this test case asks for. So it counts as an error, whatever it names.' };
  if (reading.false_alarm !== null) {
    if (reading.false_alarm) return { tone: 'wrong', title: 'A false alarm', text: 'There was nothing to find here, and the tool blamed somebody anyway.' };
    if (reading.first_suspect === 'error') return { tone: 'wrong', title: 'No answer', text: 'The tool failed. That is no false alarm, and not a pass either.' };
    return { tone: 'right', title: 'Right', text: 'There was nothing to find here, and the tool said so.' };
  }
  const later = reading.rank === null ? 'The root cause is not on its list.' : `The root cause is number ${reading.rank} on its list.`;
  switch (reading.first_suspect) {
    case 'cause':
      return { tone: 'right', title: 'Right', text: 'The tool named the root cause first.' };
    case 'cause_service':
      return { tone: 'close', title: 'Close', text: `The tool named the service where it went wrong, but not the exact part. ${later}` };
    case 'path':
      return { tone: 'wrong', title: 'Not the root cause', text: `The tool blamed a step that was harmed, and not the one where it began. ${later}` };
    case 'decoy':
      return { tone: 'wrong', title: 'Misled', text: `The tool fell for a false lead: something that looks guilty, but did no harm. ${later}` };
    case 'nothing_found':
      return { tone: 'wrong', title: 'Missed', text: 'The tool found nothing, but there was a root cause to find.' };
    case 'error':
      return { tone: 'wrong', title: 'No answer', text: 'The tool failed on this test case.' };
    default:
      return { tone: 'wrong', title: 'Not the root cause', text: `What the tool blamed first has nothing to do with the fault. ${later}` };
  }
}

/** What a reader is told of a guess: how near it is, and where to go from there. Never what the answer is. */
export function guessVerdict({ kind, error }: GuessReply): Verdict {
  switch (kind) {
    case 'cause':
      return { tone: 'right', title: 'You found it', text: 'This is the root cause. Press Show answer key to see the whole story.' };
    case 'elsewhere':
      return { tone: 'close', title: 'The right step, but not here', text: 'This step is the root cause, but in this trace it did nothing wrong. Look at one that ended badly.' };
    case 'cause_service':
      return { tone: 'close', title: 'Very close', text: 'It went wrong in this service, but in another step of it.' };
    case 'path':
      return { tone: 'close', title: 'Harmed, but not where it began', text: 'You are on the right track. This step was given a wrong value. Go further back, to where that value came from.' };
    case 'decoy':
      return { tone: 'wrong', title: 'A false lead', text: 'Something here looks unusual, but it did no harm. Start at the wrong outcome, and follow the values backwards.' };
    case 'other':
      return error
        ? { tone: 'wrong', title: 'A real error, but not the cause', text: 'This step did fail, and it has no part in the harm. Red is easy to see. Follow the values, and not only the errors.' }
        : { tone: 'wrong', title: 'Not this one', text: 'This step has no part in the harm. Start at the wrong outcome, and follow the values backwards.' };
    case 'false_alarm':
      return { tone: 'wrong', title: 'A false alarm', text: 'There is nothing to find in this test case. It is here to see who blames somebody anyway.' };
    case 'nothing_right':
      return { tone: 'right', title: 'You are right', text: 'There is nothing to find in this test case. Many tools would have blamed somebody.' };
    case 'nothing_wrong':
      return { tone: 'wrong', title: 'There is something to find', text: 'A step went wrong somewhere in these traces. Look at how they end, and follow a bad one backwards.' };
  }
}

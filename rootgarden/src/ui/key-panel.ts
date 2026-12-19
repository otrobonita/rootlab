/**
 * The answer key as a story (RG-014): the root cause in a sentence, what it led to, who was harmed, and last what a specialist
 * wants. The words are worked out by `core/plain-cause.ts`; the fields of the key stand under the details, as they are.
 */

import { guessVerdict, plainCause, plainField, plainName, type PlainValue } from '../core/plain-cause.ts';
import type { Change, Comparison, GuessReply, KeyView, SpanMarks } from '../core/types.ts';
import { el, renderSafeText, shortId } from './dom.ts';

export interface KeyPanelHooks {
  /** A text that leads to a span. */
  jump(label: string, traceId: string, spanId: string): HTMLElement;
  /** Shows only the traces that were harmed. */
  showHarmed(): void;
  /** Shows the file that all this is read from, field by field; not given when the account stands in that file. */
  source?: () => void;
}

/** A part that is folded away until it is asked for. */
export function folded(title: string, ...content: HTMLElement[]): HTMLDetailsElement {
  const part = el('details', 'rg-more');
  part.append(el('summary', '', title), ...content);
  return part;
}

const safe = (tag: 'p' | 'td' | 'span', className: string, text: string): HTMLElement => {
  const node = el(tag, className);
  node.append(renderSafeText(text));
  return node;
};

function headRow(...names: string[]): HTMLElement {
  const row = el('tr');
  for (const name of names) {
    const th = el('th', '', name);
    th.scope = 'col';
    row.append(th);
  }
  const head = el('thead');
  head.append(row);
  return head;
}

const should = (value: PlainValue): string => value.should ?? 'something else';

/** A number of a requirement in Rootplant's own words says nothing to a reader. */
const withoutIds = (text: string): string => text.replace(/ \((?:RP|L2)-[^)]*\)/g, '');

/** What a step wrote beside what it should have been. */
export function valueTable(values: readonly PlainValue[]): HTMLElement {
  const table = el('table', 'rg-table rg-wrote');
  const body = el('tbody');
  for (const value of values) {
    const row = el('tr');
    row.append(safe('td', '', value.field), safe('td', 'rg-mono rg-wrong', value.wrote), safe('td', 'rg-mono', should(value)));
    body.append(row);
  }
  table.append(headRow('Value', 'It wrote', 'It should have been'), body);
  const wrap = el('div', 'rg-table-wrap');
  wrap.append(table);
  return wrap;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** `2026-11-01T11:17:18.334Z` as a person says it, in UTC; null for a time that is none. */
export function plainTime(iso: string | undefined, nano: string): string | null {
  const ms = iso ? Date.parse(iso) : /^\d+$/.test(nano) && nano !== '0' ? Number(BigInt(nano) / 1_000_000n) : Number.NaN;
  if (Number.isNaN(ms)) return null;
  const at = new Date(ms);
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()} at ${at.toISOString().slice(11, 19)} UTC`;
}

/** A value as it happened beside the same one without the fault. The first column says which value, or which step. */
function compareTable(first: string, rows: Array<[HTMLElement[], Change]>): HTMLElement {
  const table = el('table', 'rg-table rg-wrote');
  const body = el('tbody');
  for (const [what, change] of rows) {
    const row = el('tr');
    const name = el('td');
    name.append(...what);
    row.append(name, safe('td', 'rg-mono rg-wrong', change.was), safe('td', 'rg-mono', change.without));
    body.append(row);
  }
  table.append(headRow(first, 'As it happened', 'Without the fault'), body);
  const wrap = el('div', 'rg-table-wrap');
  wrap.append(table);
  return wrap;
}

/** The test case beside its twin (RG-024): the changed values of the changed steps, in the order they were done. */
function comparison(compare: Comparison, harmed: number, jump: KeyPanelHooks['jump']): HTMLElement[] {
  const title = el('h4', 'rg-panel-sub', 'Compared with no fault');
  if (compare.problem !== undefined) return [title, safe('p', 'rg-error-text', `The twin of this bundle cannot be read, so there is nothing to compare with: ${compare.problem}`)];
  const parts: HTMLElement[] = [title];
  if (compare.traces === 0) return [title, el('p', '', 'The same test case was run without the fault, and nothing differs.')];
  const reach = compare.traces > harmed && harmed > 0 ? ` A fault can change values and leave the outcome as it was: ${harmed} ended wrong.` : '';
  parts.push(el('p', '', `The same test case was run without the fault. Something differs in ${compare.traces} of ${compare.of} traces.${reach}`));
  if (compare.steps.length > 0) {
    const rows: Array<[HTMLElement[], Change]> = compare.steps.flatMap((step) =>
      step.changes.map((change, at): [HTMLElement[], Change] => {
        const what: HTMLElement[] = at === 0 ? [jump(step.who, step.traceId, step.spanId)] : [];
        return [[...what, safe('p', 'rg-muted', change.field)], change];
      }),
    );
    parts.push(el('p', '', 'Step by step, in one trace that shows it:'), compareTable('Step', rows));
    if (compare.more > 0) parts.push(el('p', 'rg-muted', `…and ${compare.more} more steps, marked in the waterfall.`));
  }
  return parts;
}

/** What the reader is told of a guess. */
export function guessCard(reply: GuessReply): HTMLElement {
  const { tone, title, text } = guessVerdict(reply);
  const card = el('div', `rg-verdict is-${tone}`);
  card.dataset.guess = reply.kind;
  card.setAttribute('role', 'status');
  card.append(el('p', 'rg-verdict-title', title), el('p', '', text));
  return card;
}

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** The key while it is hidden: how to go about it, and a way to say that there is nothing to find. */
export function renderHiddenKey(host: HTMLElement, guesses: readonly GuessReply[], nothing: (() => void) | null, hasTwin = false): void {
  const parts: HTMLElement[] = [
    el('h3', 'rg-panel-title', 'The answer key is hidden'),
    el('p', '', 'It says in plain words what was broken on purpose. Look for the root cause yourself first: choose a step in the waterfall, and press "I think this is the root cause".'),
  ];
  const last = guesses.at(-1);
  if (last) parts.push(el('p', 'rg-muted', `You have guessed ${times(guesses.length)}. This is what your last guess came to:`), guessCard(last));
  if (nothing) {
    const btn = el('button', 'rp-btn', 'I think there is nothing to find here');
    btn.type = 'button';
    btn.addEventListener('click', nothing);
    parts.push(btn);
  }
  if (hasTwin) {
    const compare = el('button', 'rp-btn', 'Compare with no fault');
    compare.type = 'button';
    compare.disabled = true;
    parts.push(compare, el('p', 'rg-muted', 'This bundle can show what each step would have done without the fault. It opens with the answer key.'));
  }
  host.replaceChildren(...parts);
}

/** Where the key only says that a value was something else, the twin can say what (RG-024). */
function filled(values: readonly PlainValue[], at: { traceId: string; spanId: string }, compare: Comparison | null): PlainValue[] {
  const step = compare?.steps.find((one) => one.traceId === at.traceId && one.spanId === at.spanId);
  return values.map((value) => {
    const without = step?.changes.find((change) => change.field === value.field)?.without;
    return value.should === null && without !== undefined ? { ...value, should: without } : value;
  });
}

export function renderKey(host: HTMLElement, key: KeyView, flowCount: number, guesses: readonly GuessReply[], hooks: KeyPanelHooks): void {
  const story = plainCause(key);
  const parts: HTMLElement[] = [el('h3', 'rg-panel-title', 'What really happened')];
  const cause = key.root_cause;
  if (guesses.length > 0) {
    const right = guesses.findIndex(({ kind }) => kind === 'cause' || kind === 'nothing_right');
    parts.push(el('p', 'rg-guessed', right < 0 ? `You guessed ${times(guesses.length)}, and did not find it yet.` : right === 0 ? 'You found it with your first guess.' : `You found it with guess number ${right + 1}.`));
  }

  if (!story || !cause) {
    const card = el('div', 'rg-verdict is-right');
    card.append(
      el('p', 'rg-verdict-title', 'There is nothing to find here'),
      el('p', '', 'No harm was planted in this test case, on purpose. The right answer is that there is no root cause. A tool that blames somebody here raises a false alarm.'),
    );
    parts.push(card);
  } else {
    const card = el('div', 'rg-cause');
    card.dataset.cause = 'true';
    card.append(el('span', 'rg-badge rg-badge-cause', key.causeSilent ? 'hidden root cause' : 'root cause'), safe('p', 'rg-cause-what', story.what));
    const when = plainTime(cause.timestamp_iso, cause.timestamp_unix_nano);
    if (when) card.append(el('p', '', `It happened on ${when}.`));
    if (key.causeSilent) card.append(el('p', '', 'It reported OK, so nothing warned you.'));
    if (story.values.length > 0) card.append(valueTable(filled(story.values, cause, key.compare)));
    card.append(hooks.jump('Show me the step →', cause.traceId, cause.spanId));
    parts.push(card);

    if (story.path.length > 0) {
      const table = el('table', 'rg-table rg-wrote');
      const body = el('tbody');
      for (const { hop, who, values } of story.path) {
        const row = el('tr');
        const name = el('td');
        name.append(el('span', 'rg-step-number', `${hop.hop}`), hooks.jump(who, hop.traceId, hop.spanId));
        const wrote = el('td');
        const wanted = el('td');
        for (const value of filled(values, hop, key.compare)) {
          wrote.append(safe('p', 'rg-muted', value.field), safe('p', 'rg-mono rg-wrong', value.wrote));
          wanted.append(el('p', 'rg-muted', ' '), safe('p', 'rg-mono', should(value)));
        }
        row.append(name, wrote, wanted);
        body.append(row);
      }
      table.append(headRow('Step', 'It wrote', 'Should have been'), body);
      const wrap = el('div', 'rg-table-wrap');
      wrap.append(table);
      parts.push(el('h4', 'rg-panel-sub', 'What it led to'), el('p', '', 'These steps did their work, but with a wrong value in their hands.'), wrap);
    }

    const harmed = key.affectedTraceIds.length;
    parts.push(el('h4', 'rg-panel-sub', 'Who was harmed'));
    const [, outcome = key.target_outcome] = /^[^.]*\.(.*)$/.exec(key.target_outcome) ?? [];
    const [field, value] = outcome.split('=');
    parts.push(safe('p', '', `${harmed} of ${flowCount} traces ended with the wrong ${value === undefined ? `outcome: ${outcome}` : `${plainField(field!)}: ${value}`}.`));
    if (harmed > 0) {
      const show = el('button', 'rp-btn', 'Show only these in the list →');
      show.type = 'button';
      show.addEventListener('click', () => hooks.showHarmed());
      parts.push(show);
    }
  }

  if (key.compare) parts.push(...comparison(key.compare, key.affectedTraceIds.length, hooks.jump));

  if (key.decoys.length > 0) {
    const list = el('ul', 'rg-list-plain');
    for (const { decoy, spans } of key.decoys) {
      const item = el('li');
      const name = safe('p', 'rg-lead-name', plainName(decoy.decoy_id));
      if (spans > 1) name.append(el('span', 'rg-muted', ` · ${spans} spans`));
      item.append(name);
      if (decoy.description) item.append(safe('p', '', withoutIds(decoy.description)));
      const why = el('p');
      why.append(el('strong', '', 'Why it is not the cause: '), renderSafeText(withoutIds(decoy.why_not_causal)));
      item.append(why, hooks.jump(spans > 1 ? 'Show me the first one →' : 'Show me →', decoy.traceId, decoy.spanId));
      list.append(item);
    }
    parts.push(folded(`False leads (${key.decoys.length}): they look guilty, but did no harm`, list));
  }

  const facts = el('ul', 'rg-facts');
  const fact = (label: string, value: string): void => {
    const item = el('li');
    item.append(el('strong', '', `${label}: `), renderSafeText(value));
    facts.append(item);
  };
  fact('Scenario', key.scenario_name);
  fact('Target outcome', key.target_outcome);
  fact('Kind', story ? 'Planted cause' : key.inert ? 'Negative control (inert)' : 'Negative control');
  if (key.fault_type) fact('Fault type', key.fault_type);
  if (key.path_length !== undefined) fact('Path length', String(key.path_length));
  const words = el('ul', 'rg-list-plain');
  const word = (name: string, text: string): void => {
    const item = el('li');
    item.append(safe('p', 'rg-mono', name), safe('p', '', text));
    words.append(item);
  };
  if (cause) word(`${cause.origin ?? cause.spanId}${cause.service ? ` · service ${cause.service}` : ''}`, cause.description);
  for (const hop of key.chain) word(`Hop ${hop.hop} · ${hop.step ?? hop.agent ?? hop.service ?? hop.spanId} · ${hop.mechanism}${hop.cross_trace ? ' · from another trace' : ''}`, hop.explanation);
  const symptoms = el('ul', 'rg-list-plain');
  for (const symptom of key.symptoms) {
    const item = el('li');
    item.append(safe('p', '', symptom.observable), hooks.jump(`Go to span ${shortId(symptom.traceId, 8)}`, symptom.traceId, symptom.spanId));
    symptoms.append(item);
  }
  if (key.symptomCount > key.symptoms.length) symptoms.append(el('li', 'rg-muted', `…and ${key.symptomCount - key.symptoms.length} more.`));
  const technical = folded('For developers: the key as it is written', facts, words);
  if (key.symptomCount > 0) technical.append(el('h4', 'rg-panel-sub', `Where the wrong outcome shows (${key.symptomCount})`), symptoms);
  parts.push(technical);
  if (hooks.source) {
    const see = el('button', 'rp-btn', 'More… all the fields of ground-truth.json');
    see.type = 'button';
    see.addEventListener('click', hooks.source);
    parts.push(el('p', 'rg-muted', "All this is read from the bundle's ground truth, the file ground-truth.json."), see);
  }
  host.replaceChildren(...parts);
}

/** What the key says of the step that is selected: the moment a reader learns whether they are in the right place. */
export function renderSpanNote(mark: SpanMarks, isCause: boolean, silent: boolean, key: KeyView): HTMLElement | null {
  const story = plainCause(key);
  const box = el('div', isCause ? 'rg-cause' : 'rg-callout-key');
  if (isCause && story) {
    box.append(
      el('span', 'rg-badge rg-badge-cause', silent ? 'hidden root cause' : 'root cause'),
      el('p', 'rg-verdict-title', 'This is where it began'),
      safe('p', '', story.what),
    );
    if (silent) box.append(el('p', '', 'It reported OK, so nothing warned you.'));
    if (mark.rootCause && mark.changes.length === 0 && story.values.length > 0) box.append(valueTable(story.values));
  } else if (mark.affectedOrigin && story) {
    box.append(el('p', 'rg-verdict-title', 'The wrong value came in here'), safe('p', '', `This step read it from somewhere else. The root cause is the ${story.who}.`));
  }
  for (const hop of mark.hops) {
    const step = story?.path.find((one) => one.hop.hop === hop.hop);
    box.append(el('p', 'rg-verdict-title', 'Harmed, but not the root cause'), el('p', '', `It did its work with a wrong value in its hands. It is number ${hop.hop} on the way from the root cause.`));
    if (step && mark.changes.length === 0 && step.values.length > 0) box.append(valueTable(step.values));
  }
  if (mark.hops.length === 0 && mark.affectedHopIndex !== null) {
    box.append(el('p', 'rg-verdict-title', 'Harmed, but not the root cause'), el('p', '', `It did its work with a wrong value in its hands. It is number ${mark.affectedHopIndex} on the way from the root cause.`));
  }
  for (const symptom of mark.symptoms) {
    const shows = el('p');
    shows.append(el('strong', '', 'The wrong outcome shows here: '), renderSafeText(symptom.observable));
    box.append(shows);
  }
  if (mark.symptoms.length === 0 && mark.affectedSymptom) box.append(el('p', '', 'The wrong outcome shows here.'));
  for (const decoy of mark.decoys) {
    const why = el('p');
    why.append(el('strong', '', 'Why it is not the cause: '), renderSafeText(withoutIds(decoy.why_not_causal)));
    box.append(el('p', 'rg-verdict-title', 'A false lead'), why);
  }
  if (mark.changes.length > 0) {
    box.append(el('p', 'rg-verdict-title', 'Compared with no fault'), compareTable('Value', mark.changes.map((change): [HTMLElement[], Change] => [[safe('span', '', change.field)], change])));
  }
  return box.childElementCount > 0 ? box : null;
}

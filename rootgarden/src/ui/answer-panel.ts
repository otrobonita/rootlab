/**
 * A tool's answer (RG-015): first how it did, then whom it blamed in one line each. What the tool says for itself, with its
 * scores and its statistics, is behind each line.
 */

import { plainName, verdictOf } from '../core/plain-cause.ts';
import type { AnswerReading, AnswerSuspect, SuspectClass, ToolAnswer } from '../core/types.ts';
import { el, renderSafeText, shortId } from './dom.ts';
import { folded } from './key-panel.ts';

/** How each suspect is marked. `rootlab inspect` calls them cause, the cause's service, on the path, decoy and other. */
export const CLASS_LABEL: Record<SuspectClass, string> = {
  cause: 'root cause',
  cause_service: 'right service',
  path: 'harmed',
  decoy: 'false lead',
  other: 'not involved',
  false_alarm: 'false alarm',
};
const CLASS_BADGE: Record<SuspectClass, string> = {
  cause: 'rg-badge rg-badge-cause',
  cause_service: 'rg-badge rg-badge-cause',
  path: 'rg-badge rg-badge-hop',
  decoy: 'rg-badge rg-badge-decoy',
  other: 'rg-badge',
  false_alarm: 'rg-badge rg-badge-error',
};

/** Suspects that show at once: the first are what the tool stands for. */
const AT_ONCE = 3;

export interface AnswerView {
  answer: ToolAnswer;
  /** Where the answer came from, or null when that would tell something. */
  from: string | null;
  /** How it reads against the key, while the key shows. */
  reading: AnswerReading | null;
  /** There is a key that could be shown. */
  hasKey: boolean;
  /** The outcome the test case asks about, while the key shows. */
  outcome: string | null;
  /** What a scorecard says of another answer than this one. */
  differs: string | null;
  jump(label: string, traceId: string, spanId: string): HTMLElement;
}

/** Says what a tool's answer is, and opens one; `open` is null while no answer can be opened. */
export function renderNoAnswer(host: HTMLElement, open: (() => void) | null): void {
  const btn = el('button', 'rp-btn', 'Open an answer…');
  btn.type = 'button';
  btn.disabled = open === null;
  if (open) btn.addEventListener('click', open);
  host.replaceChildren(
    el('h3', 'rg-panel-title', "No tool's answer yet"),
    el('p', '', 'Let your monitoring tool or AI assistant find the cause, then open its answer here to see whom it blames.'),
    btn,
  );
}

export function renderAnswer(host: HTMLElement, view: AnswerView): void {
  const { answer, reading } = view;
  const card = el('div', 'rg-verdict');
  if (reading) {
    const verdict = verdictOf(reading);
    card.classList.add(`is-${verdict.tone}`);
    card.dataset.reading = 'true';
    card.append(el('p', 'rg-verdict-title', verdict.title), el('p', '', verdict.text));
  } else {
    const first = answer.status === 'found' ? answer.suspects[0] : undefined;
    const title = el('p', 'rg-verdict-title');
    if (first) title.append('The tool blames the ', renderSafeText(plainName(first.component)));
    else title.append(answer.status === 'error' ? 'The tool failed' : 'The tool found nothing to blame');
    card.append(title, el('p', '', view.hasKey ? 'Is that right? Press Show answer key to find out.' : 'There is no answer key here, so nobody can say if that is right.'));
  }
  const parts: HTMLElement[] = [el('h3', 'rg-panel-title', "The tool's answer"), card];
  if (view.differs) parts.push(el('p', 'rg-note', view.differs));
  if (answer.error) {
    const problem = el('p', 'rg-note');
    problem.append(el('strong', '', 'What the tool said: '), renderSafeText(answer.error));
    parts.push(problem);
  }

  if (answer.suspects.length > 0) {
    parts.push(el('h4', 'rg-panel-sub', 'Whom it blames, the most likely first'));
    const list = el('ol', 'rg-suspects');
    const rank = reading?.rank ?? null;
    const rest: HTMLElement[] = [];
    answer.suspects.forEach((suspect, at) => {
      const item = suspectLine(suspect, at, reading?.classes[at], view);
      // the root cause always shows, however far down it stands
      if (at >= AT_ONCE && at + 1 !== rank) {
        item.hidden = true;
        rest.push(item);
      }
      list.append(item);
    });
    parts.push(list);
    if (rest.length > 0) {
      const more = el('button', 'rp-btn', `Show all ${answer.suspects.length}`);
      more.type = 'button';
      more.addEventListener('click', () => {
        for (const item of rest) item.hidden = false;
        more.remove();
        rest[0]!.querySelector('summary')?.focus();
      });
      parts.push(more);
    }
  }

  const facts = el('ul', 'rg-facts');
  const fact = (label: string, value: string): void => {
    const item = el('li');
    item.append(el('strong', '', `${label}: `), renderSafeText(value));
    facts.append(item);
  };
  fact('Tool', `${answer.tool.name} ${answer.tool.version}`);
  if (answer.adapter) fact('Adapter', `${answer.adapter.name} ${answer.adapter.version}`);
  if (view.from) fact('File', view.from);
  fact('Status', answer.status);
  fact('Target outcome', answer.target_outcome);
  if (reading?.other_outcome && view.outcome) fact('Outcome of the test case', view.outcome);
  if (reading && !reading.other_outcome && reading.false_alarm === null) {
    fact('Rank of the cause', reading.rank === null ? 'not named' : String(reading.rank));
    fact('Rank of the cause or its service', reading.service_rank === null ? 'not named' : String(reading.service_rank));
  }
  parts.push(folded('For specialists: the tool and its figures', facts));
  host.replaceChildren(...parts);
}

function suspectLine(suspect: AnswerSuspect, at: number, mark: SuspectClass | undefined, view: AnswerView): HTMLLIElement {
  const item = el('li');
  const line = el('details', 'rg-suspect');
  const head = el('summary');
  const name = el('span', 'rg-suspect-name');
  name.append(renderSafeText(plainName(suspect.component)));
  head.append(el('span', 'rg-step-number', String(at + 1)), name);
  if (mark) {
    const badge = el('span', CLASS_BADGE[mark], CLASS_LABEL[mark]);
    badge.dataset.suspectClass = mark;
    head.append(badge);
  }
  const why = el('div', 'rg-suspect-why');
  const id = el('p', 'rg-mono');
  id.append(renderSafeText([suspect.component, ...(suspect.attribute ? [suspect.attribute] : []), ...(suspect.score === undefined ? [] : [`score ${suspect.score}`])].join(' · ')));
  const reason = el('p');
  reason.append(el('strong', '', 'Why the tool thinks so: '), renderSafeText(suspect.reason || 'it does not say.'));
  why.append(reason, id);
  if (suspect.span) why.append(view.jump(`Show me the step it means (${shortId(suspect.span.spanId, 8)}) →`, suspect.span.traceId, suspect.span.spanId));
  line.append(head, why);
  item.append(line);
  return item;
}

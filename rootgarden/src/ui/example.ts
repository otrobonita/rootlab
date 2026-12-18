/**
 * The example that comes with Rootgarden, and the guide through it (RG-007, RG-008). The words are those of the first part
 * of the guide; this file says what each step of it shows on the screen.
 */

import { GUIDE } from '../content/help.ts';
import type { AttributeClause } from '../core/query.ts';
import { el } from './dom.ts';

// The only files the page itself asks for: its own two, from the place it came from itself (rule `no-network`).
const EXAMPLE_FILE = './example/medicine-orders.zip';
const EXAMPLE_ANSWER = './example/simple-tool.answer.json';

async function own(answer: Response): Promise<Uint8Array> {
  if (!answer.ok) throw new Error('the example is not there');
  return new Uint8Array(await answer.arrayBuffer());
}
export const readExample = async (): Promise<Uint8Array> => own(await fetch(EXAMPLE_FILE));
export const readExampleAnswer = async (): Promise<Uint8Array> => own(await fetch(EXAMPLE_ANSWER));

export interface ExampleStep {
  /** Another order than the one the example follows. */
  trace?: string;
  /** The step of the order that is selected, by the name of its component. */
  component?: string;
  filter?: AttributeClause;
  /** Open the answer of the simple tool. */
  answer?: boolean;
}

/** The order that the guide follows. */
export const EXAMPLE_TRACE = 'bac01397aecba5a71295561c90ddfa3c';

/** The order above it in the list, with an error that has nothing to do with the fault. */
export const ERROR_TRACE = '36965f569a3706acea8b2c26fa3b16f4';

/** What each section of the first part shows. */
export const EXAMPLE_STEPS: Readonly<Record<string, ExampleStep>> = {
  all_green: { component: 'agent:order_orchestrator' },
  follow_one: { component: 'agent:dispensing_policy_agent' },
  not_to_blame: { component: 'agent:dose_verification_agent' },
  how_many: { component: 'agent:dose_verification_agent', filter: { key: 'clinical.verified_daily_limit_mg', op: '<=', value: '500' } },
  not_the_error: { trace: ERROR_TRACE, component: 'tool:notify_ward' },
  were_you_right: { component: 'agent:dose_verification_agent' },
  simple_tool: { answer: true },
};

export interface Tour {
  section: HTMLElement;
  start(): void;
  stop(): void;
  running(): boolean;
}

/** The strip over the case that leads through it, one step at a time. */
export function createTour(hooks: { show: (step: ExampleStep) => void; ended: () => void; finish: () => void }): Tour {
  const steps = GUIDE[0]!.sections;
  const section = el('section', 'rg-tour');
  section.setAttribute('aria-label', 'The example, step by step');
  section.hidden = true;
  const text = el('div', 'rg-tour-text');
  text.setAttribute('aria-live', 'polite');
  const button = (label: string, act: () => void, look = 'rp-btn'): HTMLButtonElement => {
    const btn = el('button', look, label);
    btn.type = 'button';
    btn.addEventListener('click', act);
    return btn;
  };
  let at = -1;
  const back = button('Back', () => go(at - 1));
  const next = button('Next', () => (at === steps.length - 1 ? finish() : go(at + 1)), 'rp-btn-primary');
  const leave = button('Leave the example', () => stop());
  const buttons = el('div', 'rg-tour-buttons');
  buttons.append(leave, back, next);
  section.append(text, buttons);

  function go(to: number): void {
    at = to;
    const step = steps[at]!;
    text.replaceChildren(
      el('p', 'rg-tour-place', `Step ${at + 1} of ${steps.length}`),
      el('h2', 'rg-tour-title', step.title),
      ...step.paragraphs.map((paragraph) => el('p', '', paragraph)),
    );
    // there is nothing before the first step, so there is no way back either; whoever came by it goes on from Next
    if (at === 0 && document.activeElement === back) next.focus();
    back.hidden = at === 0;
    next.textContent = at === steps.length - 1 ? 'Test your own tools' : 'Next';
    hooks.show(EXAMPLE_STEPS[step.id] ?? {});
  }
  function stop(): void {
    if (at < 0) return;
    at = -1;
    section.hidden = true;
    hooks.ended();
  }
  function finish(): void {
    stop();
    hooks.finish();
  }
  return {
    section,
    start() {
      section.hidden = false;
      go(0);
      next.focus();
    },
    stop,
    running: () => at >= 0,
  };
}

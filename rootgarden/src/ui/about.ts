/**
 * "About Rootgarden": what it is for, in one window at the start (RG-007, after RP-UX-050..055 of Rootplant).
 */

import { ROOTGARDEN_VERSION } from '../core/version.ts';
import { el, outsideLink, ownText } from './dom.ts';
import { showModal } from './modal.ts';

const HIDDEN_KEY = 'rootgarden.about.hidden';
const SHOWN_KEY = 'rootgarden.about.shownThisSession';

// A browser may refuse its storage. Then About shows at the next start too, which does no harm.
function read(storage: () => Storage, key: string): boolean {
  try {
    return storage().getItem(key) === 'true';
  } catch {
    return false;
  }
}
function write(storage: () => Storage, key: string, on: boolean): void {
  try {
    if (on) storage().setItem(key, 'true');
    else storage().removeItem(key);
  } catch {
    // see above
  }
}

/** True once for each session, unless the reader turned it off. */
export function aboutIsDue(): boolean {
  if (read(() => localStorage, HIDDEN_KEY) || read(() => sessionStorage, SHOWN_KEY)) return false;
  write(() => sessionStorage, SHOWN_KEY, true);
  return true;
}

function note(lead: string, ...rest: Array<string | Node>): HTMLElement {
  const p = el('p', 'rp-about-note');
  p.append(el('strong', '', lead), ' ', ...rest);
  return p;
}

export function openAbout(page: HTMLElement, returnTo: HTMLElement, openExample: () => void): void {
  const dialog = el('div', 'rp-about-modal');
  dialog.setAttribute('aria-labelledby', 'rg-about-title');

  const header = el('div', 'rp-about-header');
  const title = el('h2', 'rp-about-title', 'About Rootgarden');
  title.id = 'rg-about-title';
  header.append(title);
  if (ROOTGARDEN_VERSION !== 'dev') header.append(el('span', 'rp-about-serial', `SN // RG-${ROOTGARDEN_VERSION}`));

  const steps = el('ol', 'rp-about-steps');
  for (const [before, strong, after] of [
    ['Open your own OpenTelemetry file, or a bundle from Rootplant: a test case with a known answer.', '', ''],
    ['Pick a trace that went wrong, and follow it backwards.', '', ''],
    ['Decide what you think the cause is.', '', ''],
    ['With a bundle, press ', 'Show answer key', ', and see if you were right.'],
  ] as const) {
    const li = el('li');
    li.append(...ownText(before));
    if (strong) li.append(el('strong', '', strong), after);
    steps.append(li);
  }

  const source = outsideLink('github.com/otrobonita/rootlab', 'https://github.com/otrobonita/rootlab');

  const hide = el('input');
  hide.type = 'checkbox';
  hide.checked = read(() => localStorage, HIDDEN_KEY);
  hide.addEventListener('change', () => write(() => localStorage, HIDDEN_KEY, hide.checked));
  const hideLabel = el('label', 'rp-about-checkbox-label');
  hideLabel.append(hide, "Don't show this on startup");

  const exampleBtn = el('button', 'rp-btn', 'Open the example');
  exampleBtn.type = 'button';
  const startBtn = el('button', 'rp-btn-primary', 'Start');
  startBtn.type = 'button';
  const buttons = el('div', 'rp-about-buttons');
  buttons.append(exampleBtn, startBtn);
  const actions = el('div', 'rp-about-actions');
  actions.append(hideLabel, buttons);

  dialog.append(
    header,
    el(
      'p',
      'rp-about-lead',
      'When AI agents give the wrong answer, every step can still say OK. Rootgarden shows you what each agent did, step by step, so that you can find the one that went wrong, and keep it from happening again. You do not need to know code or statistics.',
    ),
    el('h3', 'rp-about-subtitle', 'How it works'),
    steps,
    note('Then test your own tools.', 'Let your monitoring tool or AI assistant look for the same cause, and open its answer here.'),
    note('Your data stays with you.', 'Everything runs in your browser. Nothing is sent anywhere.'),
    note('Open source (Apache-2.0).', 'Rootgarden is part of Rootlab: ', source, '.'),
    actions,
  );

  const close = showModal(page, dialog, startBtn, returnTo);
  startBtn.addEventListener('click', close);
  exampleBtn.addEventListener('click', () => {
    close();
    openExample();
  });
}

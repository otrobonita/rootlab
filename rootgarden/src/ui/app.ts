/**
 * Rootgarden v0.1 Main UI (RG-001, RG-004, RG-005, RG-010, RG-011, RG-014, RG-015, RG-018..021).
 */

import { tellsTheAnswer } from '../core/key-files.ts';
import { formatClock, formatCoarse, parseClock } from '../core/clock.ts';
import { ANY_TRACE, isAnyTrace, type AttributeClause, type AttributeFacet, type AttributeOp, type TraceQuery } from '../core/query.ts';
import type { AnswerReading, CaseRow, OpenedHead, KeyView, SetFile, SetView, SignalsSummary, SpanMarks, SuspectClass, ToolAnswer, TraceRecord, TraceSpan, TraceSummary } from '../core/types.ts';
import { openAbout } from './about.ts';
import { caseName, createCasesView } from './cases.ts';
import { el, formatBytes, formatMs, ownText, renderSafeText, shortId, svgEl } from './dom.ts';
import { createTour, EXAMPLE_TRACE, readExample, readExampleAnswer, type ExampleStep } from './example.ts';
import { renderFile } from './files.ts';
import { createInfoIcons, openHelp } from './help.ts';
import { createSidePane } from './side-pane.ts';
import { renderLogs, renderSignals } from './signals.ts';
import { createSplitButton } from './split-button.ts';
import { BackendError, createDefaultBackend, type GardenBackend, type OpenSink } from './worker-client.ts';

/** The height of a row of the list in rem, as `.rg-trace-row` has it: it follows the size of text the reader has chosen. */
const ROW_REM = 3.25;
const rowHeightNow = (): number => ROW_REM * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
const DEFAULT_VIEWPORT_HEIGHT = 540;
const OVERSCAN = 8;

type TraceFilterKind = TraceQuery['kind'];

/** The tabs of the inspector: the selected span, the answer key, the tool's answer, logs and metrics, the files of the bundle. */
type InspectorTab = 'span' | 'key' | 'answer' | 'signals' | 'files';

/** The pane a narrow screen shows; a wide screen shows all three side by side. */
type WorkspaceView = 'traces' | 'waterfall' | 'inspect';

/** The words of `rootlab inspect` for the class of a suspect, so that the two read alike. */
const CLASS_LABEL: Record<SuspectClass, string> = {
  cause: 'the cause',
  cause_service: "the cause's service",
  path: 'on the path',
  decoy: 'a decoy',
  other: 'other',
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
const FIRST_LABEL: Record<AnswerReading['first_suspect'], string> = {
  cause: 'the cause',
  cause_service: "the cause's service",
  path: 'on the path of harm',
  decoy: 'a decoy: misled',
  other: 'none of the key',
  nothing_found: 'nothing: the tool found nothing',
  error: 'nothing: the answer is an error',
};

/** A text from a file that has to fit on a line. */
const shortText = (text: string): string => (text.length > 200 ? `${text.slice(0, 199)}…` : text);

/** Every file under a folder that was dropped, by its path from there. */
async function filesUnder(folder: FileSystemDirectoryEntry): Promise<SetFile[]> {
  const reader = folder.createReader();
  const out: SetFile[] = [];
  // a browser gives the entries in parts, and an empty part at the end
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail));
    if (part.length === 0) return out;
    for (const entry of part) {
      if (entry.isDirectory) out.push(...(await filesUnder(entry as FileSystemDirectoryEntry)));
      else out.push({ path: entry.fullPath.replace(/^\//, ''), file: await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)) });
    }
  }
}

let mountCount = 0;

interface NavTarget {
  traceId: string;
  spanId: string | null;
}

export interface RootgardenController {
  loadBundleBytes(fileName: string, bytes: Uint8Array): Promise<void>;
  /** Opens a loose OTLP/JSON file of traces, logs or metrics, unsealed (RG-003). */
  loadTracesBytes(fileName: string, bytes: Uint8Array): Promise<void>;
  loadAnswerBytes(fileName: string, bytes: Uint8Array): Promise<void>;
  /** Opens a folder: bundles with their answers and scorecards, or a blind folder (RG-002, RG-016, RG-017). */
  loadFolder(name: string, files: SetFile[]): Promise<void>;
  /** Adds a scorecard to the open folder, or opens it by itself. */
  loadScorecard(fileName: string, file: Uint8Array | Blob): Promise<void>;
  setKeyVisible(visible: boolean): Promise<void>;
  /** Opens the window that says what Rootgarden is for. */
  showAbout(): void;
  dispose(): void;
}

export function mountRootgarden(
  container: HTMLElement,
  options: { backend?: GardenBackend } = {},
): RootgardenController {
  const backend = options.backend ?? createDefaultBackend();

  /** The open file, a bundle or a loose file of traces, with the rows that have come so far. */
  let bundle: (OpenedHead & { traces: TraceSummary[] }) | null = null;
  /** The folder that is open, and the case of it that is. */
  let folder: SetView | null = null;
  let openCase: number | null = null;
  /** Traces are still coming in. */
  let loading = false;
  /** What the logs and metrics of the open file hold; null while they are read, or when it has none. */
  let signals: SignalsSummary | null = null;
  /** Counts the files opened, so that parts of an older one are dropped. */
  let openCount = 0;
  let traceById = new Map<string, TraceSummary>();
  /** The trace in the waterfall: the only one whose spans the page holds. */
  let openTrace: TraceRecord | null = null;
  /** Counts the traces asked for, so that an answer to an older one is dropped. */
  let traceCount = 0;
  let keyVisible = false;
  /** The answer key while it shows, with the traces that it names. */
  let key: (KeyView & { affected: ReadonlySet<string>; withDecoy: ReadonlySet<string> }) | null = null;
  /** What the key says of the spans of the open trace. */
  let marks: ReadonlyMap<string, SpanMarks> | null = null;
  let answer: ToolAnswer | null = null;
  let answerFileName = '';
  let answerReading: AnswerReading | null = null;
  /** The open answer came from the folder, and not from a file of its own. */
  let answerOfCase = false;

  let inspectorTab: InspectorTab = 'span';
  /** The span panel has to be drawn again when its tab is opened: nobody sees it before that. */
  let spanPanelDue = false;
  /**
   * The height of the list and how far it is scrolled, kept from when they changed: to ask for them while drawing makes the
   * browser lay out the page in between.
   */
  let listHeight = 0;
  let rowHeight = rowHeightNow();
  let listTop = 0;
  /** What the list is filtered on. */
  let query: TraceQuery = { ...ANY_TRACE };
  /** Counts the queries asked, so that an answer to an older one is dropped. */
  let queryCount = 0;
  let facets: AttributeFacet[] = [];
  let filteredTraces: TraceSummary[] = [];
  let selectedTraceId: string | null = null;
  let selectedSpanId: string | null = null;
  let navHistory: NavTarget[] = [];
  /** The list of test cases showed, and no single one, when the reader went to the start page. */
  let fromCases = false;
  /** The file of the bundle that the Files tab shows, or none for the list of them. */
  let fileShown: string | null = null;

  container.replaceChildren();

  const main = el('main', 'rp-shell');
  const chassis = el('div', 'rp-chassis');
  main.append(chassis);
  container.append(main);

  // Top hardware bar
  const topbar = el('header', 'rp-topbar');
  const brand = el('div', 'rg-brand');
  const h1 = el('h1', 'rp-wordmark');
  // the name leads to the start, as on most pages
  const homeBtn = el('button', 'rg-home', 'Rootgarden');
  homeBtn.type = 'button';
  homeBtn.title = 'To the start page';
  homeBtn.addEventListener('click', () => showStart());
  h1.append(homeBtn);
  // the version stands in About: here it would be one more thing to wonder about
  const subtitle = el('span', 'rg-subtitle', 'Trace & Bundle Viewer');
  brand.append(h1, subtitle);

  const toolbar = el('div', 'rg-toolbar');

  const bundleInput = el('input', 'rg-visually-hidden');
  bundleInput.type = 'file';
  bundleInput.accept = '.zip,application/zip';
  bundleInput.tabIndex = -1;
  bundleInput.setAttribute('aria-hidden', 'true');

  const folderInput = el('input', 'rg-visually-hidden');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.tabIndex = -1;
  folderInput.setAttribute('aria-hidden', 'true');
  const cardInput = el('input', 'rg-visually-hidden');
  cardInput.type = 'file';
  cardInput.accept = '.json,application/json';
  cardInput.tabIndex = -1;
  cardInput.setAttribute('aria-hidden', 'true');

  const tracesInput = el('input', 'rg-visually-hidden');
  tracesInput.type = 'file';
  tracesInput.accept = '.json,.jsonl,application/json';
  tracesInput.tabIndex = -1;
  tracesInput.setAttribute('aria-hidden', 'true');

  const answerInput = el('input', 'rg-visually-hidden');
  answerInput.type = 'file';
  answerInput.accept = '.json,application/json';
  answerInput.tabIndex = -1;
  answerInput.setAttribute('aria-hidden', 'true');

  const clearAnswerBtn = el('button', 'rp-btn', 'Clear answer');
  clearAnswerBtn.type = 'button';
  clearAnswerBtn.hidden = true;

  const keySwitch = el('button', 'rg-key-switch');
  keySwitch.type = 'button';
  keySwitch.setAttribute('role', 'switch');
  keySwitch.setAttribute('aria-checked', 'false');
  keySwitch.disabled = true;
  const keyLed = el('span', 'rg-led');
  keyLed.setAttribute('aria-hidden', 'true');
  const keyLabel = el('span', '', 'Show answer key');
  keySwitch.append(keyLed, keyLabel);

  // everything that can be opened, behind one button
  const opener = createSplitButton('Open ZIP', () => bundleInput.click(), 'Open something else', [
    { label: 'OTel file (.json)', about: 'Your own traces, logs or metrics', run: () => tracesInput.click() },
    { label: 'Folder', about: "Many test cases, with a tool's answers", run: () => folderInput.click() },
    { label: 'Scorecard (.json)', about: 'How a tool did on many test cases', run: () => cardInput.click() },
    { label: 'Answer (.json)', about: 'What a tool says about the open test case', run: () => answerInput.click() },
    { label: 'The example', about: 'Find a root cause, step by step', run: () => void openExample() },
    { label: 'Start page', about: 'Drop any file there, or choose one', run: () => showStart() },
  ]);
  const openAnswerItem = opener.items[3]!;
  openAnswerItem.disabled = true;

  // the inputs that came later stand last, so that the place of the others stays
  toolbar.append(opener.root, bundleInput, tracesInput, answerInput, clearAnswerBtn, keySwitch, folderInput, cardInput);

  const info = createInfoIcons();
  const aboutBtn = el('button', 'rp-btn', 'About');
  aboutBtn.type = 'button';
  const helpBtn = el('button', 'rp-btn', 'Help');
  helpBtn.type = 'button';
  const showHelp = (at: string | null = null): void => openHelp(main, helpBtn, () => void openExample(), at);
  const showAbout = (): void => openAbout(main, aboutBtn, () => void openExample());
  aboutBtn.addEventListener('click', showAbout);
  helpBtn.addEventListener('click', () => showHelp());
  const tour = createTour({ show: (step) => void showExampleStep(step), finish: () => showHelp('quick_test'), ended: () => setStatus('You have left the example. It is still open, so you can look around in it.') });
  toolbar.append(aboutBtn, helpBtn);
  topbar.append(brand, toolbar);

  // Status / error banner
  // the open standard first: a reader may come with a file of their own
  const banner = el('div', 'rg-banner');
  const INTRO = 'Open your own OpenTelemetry file (OTel, .json) with traces, logs or metrics. Or open a bundle from Rootplant: a test case with a known answer.';
  banner.append(...ownText(INTRO));
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  // Held-out stands on every view, so that a screenshot shows it (RG-017)
  const heldOutNote = el('p', 'rg-unsealed rg-held-out');
  heldOutNote.dataset.heldOut = 'true';
  heldOutNote.hidden = true;
  heldOutNote.append(el('strong', '', 'Held-out'), document.createTextNode(' No answer key, no class of a suspect and no result of a test case is shown. Do not publish what you see here.'));

  // A loose file says so for as long as it is open, whatever the status line says (RG-003)
  const unsealedNote = el('p', 'rg-unsealed');
  unsealedNote.dataset.unsealed = 'true';
  unsealedNote.hidden = true;
  const unsealedText = document.createTextNode('');
  unsealedNote.append(el('strong', '', 'Unsealed'), unsealedText);

  // Empty state drop area
  const emptyDrop = el('section', 'rg-empty-drop');
  emptyDrop.setAttribute('aria-label', 'Open a file');
  const emptyHead = el('div', 'rg-empty-head');
  const emptyTitle = el('h2', 'rg-empty-title', 'Nothing open yet');
  emptyHead.append(emptyTitle, info.section('open'));
  const emptyNote = el(
    'p',
    'rg-empty-note',
    'New here? Open the example, and find your first root cause in five minutes.',
  );
  const exampleBtn = el('button', 'rp-btn-primary', 'Open the example');
  exampleBtn.type = 'button';
  exampleBtn.addEventListener('click', () => void openExample());
  const emptyOpenBtn = el('button', 'rp-btn', 'Choose bundle (.zip)');
  emptyOpenBtn.type = 'button';
  emptyOpenBtn.addEventListener('click', () => bundleInput.click());
  const emptyTracesBtn = el('button', 'rp-btn', 'Choose OTel file (.json)');
  emptyTracesBtn.type = 'button';
  emptyTracesBtn.addEventListener('click', () => tracesInput.click());
  const emptyFolderBtn = el('button', 'rp-btn', 'Choose folder');
  emptyFolderBtn.type = 'button';
  emptyFolderBtn.addEventListener('click', () => folderInput.click());
  const emptyCardBtn = el('button', 'rp-btn', 'Choose scorecard (.json)');
  emptyCardBtn.type = 'button';
  emptyCardBtn.addEventListener('click', () => cardInput.click());
  // what was open waits while the reader is at the start
  const returnBtn = el('button', 'rp-btn rg-return', '← Back to what you had open');
  returnBtn.type = 'button';
  returnBtn.hidden = true;
  returnBtn.addEventListener('click', () => leaveStart());
  const dropNote = el('p', 'rg-empty-note', 'Or drop a file or a folder anywhere on the page, now or later.');
  emptyDrop.append(returnBtn, emptyHead, emptyNote, exampleBtn, emptyTracesBtn, emptyOpenBtn, emptyFolderBtn, emptyCardBtn, dropNote);

  // The cases of a folder, and the way back to them from one that is open
  const cases = createCasesView({
    icon: (section) => info.section(section),
    open: (at) => void openCaseAt(at),
    card: (card) => void showFolder(() => backend.viewSet(card)),
    addCard: () => cardInput.click(),
  });
  const caseNav = el('nav', 'rg-case-nav');
  caseNav.setAttribute('aria-label', 'Test cases');
  caseNav.hidden = true;
  const navButton = (label: string, act: () => void): HTMLButtonElement => {
    const btn = el('button', 'rp-btn', label);
    btn.type = 'button';
    btn.addEventListener('click', act);
    return btn;
  };
  const step = (by: 1 | -1) => {
    const next = openCase === null ? null : cases.beside(openCase, by);
    if (next !== null) void openCaseAt(next);
  };
  const allCasesBtn = navButton('← All test cases', () => showCases(true));
  const prevCaseBtn = navButton('Previous', () => step(-1));
  const nextCaseBtn = navButton('Next', () => step(1));
  const casePlace = el('span', 'rg-mono');
  caseNav.append(allCasesBtn, prevCaseBtn, nextCaseBtn, casePlace);

  // The workspace: traces, the waterfall and the inspector side by side, each scrolling by itself, so that the
  // waterfall never leaves the screen while the reader goes through the answer key or an answer
  const uid = `rg${++mountCount}`;
  const contentArea = el('div', 'rg-content');
  contentArea.hidden = true;

  const viewNav = el('div', 'rg-view-nav');
  viewNav.setAttribute('role', 'group');
  viewNav.setAttribute('aria-label', 'Pane');
  const viewButtons = new Map<WorkspaceView, HTMLButtonElement>();
  for (const [view, label] of [
    ['traces', 'Traces'],
    ['waterfall', 'Waterfall'],
    ['inspect', 'Details'],
  ] as Array<[WorkspaceView, string]>) {
    const btn = el('button', 'rp-btn', label);
    btn.type = 'button';
    btn.addEventListener('click', () => setView(view));
    viewButtons.set(view, btn);
    viewNav.append(btn);
  }

  const workspace = el('div', 'rg-workspace');
  const traceListSection = el('section', 'rp-module rg-pane');
  traceListSection.dataset.section = 'traces';
  traceListSection.dataset.pane = 'traces';
  const waterfallSection = el('section', 'rp-module rg-pane');
  waterfallSection.dataset.section = 'waterfall';
  waterfallSection.dataset.pane = 'waterfall';

  const inspector = el('section', 'rp-module rg-pane rg-inspector');
  inspector.dataset.section = 'inspector';
  inspector.dataset.pane = 'inspect';
  inspector.setAttribute('aria-label', 'Details');
  const tabList = el('div', 'rg-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Details');

  const spanSection = el('div', 'rg-tabpanel');
  spanSection.dataset.section = 'span';
  const keySection = el('div', 'rg-tabpanel');
  keySection.dataset.section = 'answer-key';
  const answerSection = el('div', 'rg-tabpanel');
  answerSection.dataset.section = 'tool-answer';
  const signalsSection = el('div', 'rg-tabpanel');
  signalsSection.dataset.section = 'signals';
  const overviewSection = el('div', 'rg-tabpanel');
  overviewSection.dataset.section = 'overview';

  const tabOrder: InspectorTab[] = ['span', 'key', 'answer', 'signals', 'files'];
  const tabPanels: Record<InspectorTab, HTMLElement> = {
    span: spanSection,
    key: keySection,
    answer: answerSection,
    signals: signalsSection,
    files: overviewSection,
  };
  const tabButtons = new Map<InspectorTab, HTMLButtonElement>();
  for (const [tab, label] of [
    ['span', 'Span'],
    ['key', 'Key'],
    ['answer', 'Answer'],
    ['signals', 'Signals'],
    ['files', 'Files'],
  ] as Array<[InspectorTab, string]>) {
    const btn = el('button', 'rg-tab', label);
    btn.type = 'button';
    btn.id = `${uid}-tab-${tab}`;
    btn.setAttribute('role', 'tab');
    const panel = tabPanels[tab];
    panel.id = `${uid}-panel-${tab}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', btn.id);
    panel.tabIndex = 0;
    btn.setAttribute('aria-controls', panel.id);
    btn.addEventListener('click', () => setInspectorTab(tab));
    tabButtons.set(tab, btn);
    tabList.append(btn);
  }
  tabList.addEventListener('keydown', (e) => {
    const offered = tabOrder.filter((t) => !tabButtons.get(t)!.hidden);
    const at = offered.indexOf(inspectorTab);
    let next = at;
    if (e.key === 'ArrowRight') next = (at + 1) % offered.length;
    else if (e.key === 'ArrowLeft') next = (at + offered.length - 1) % offered.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = offered.length - 1;
    else return;
    e.preventDefault();
    setInspectorTab(offered[next]!);
    tabButtons.get(offered[next]!)?.focus();
  });
  // one icon, of the tab that is open
  const tabIcons = new Map(tabOrder.map((tab) => [tab, info.section(tab)]));
  const tabRow = el('div', 'rg-tab-row');
  tabRow.append(tabList, ...tabIcons.values());
  const sideDetails = createSidePane(inspector, tabRow, 'details', 'right', (open) => workspace.classList.toggle('no-details', !open));
  inspector.append(sideDetails.strip, tabRow, spanSection, keySection, answerSection, signalsSection, overviewSection);

  workspace.append(traceListSection, waterfallSection, inspector);
  contentArea.append(viewNav, workspace);
  chassis.append(topbar, banner, tour.section, heldOutNote, unsealedNote, emptyDrop, cases.section, caseNav, contentArea, el('p', 'rg-drop-here', 'Drop it here: an OTel file, a ZIP, a folder, a scorecard or an answer'));

  function setInspectorTab(tab: InspectorTab): void {
    inspectorTab = tab;
    for (const t of tabOrder) {
      const on = t === tab;
      const btn = tabButtons.get(t)!;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
      tabPanels[t].hidden = !on;
      tabIcons.get(t)!.hidden = !on;
    }
    if (tab === 'span' && spanPanelDue) renderSpanPanel();
  }

  /** Shows a pane: the one of a narrow screen, and beside the others on a wide one also when it was hidden. */
  function setView(view: WorkspaceView): void {
    if (view === 'inspect') sideDetails.open();
    workspace.dataset.view = view;
    for (const [v, btn] of viewButtons) btn.setAttribute('aria-pressed', v === view ? 'true' : 'false');
    if (view === 'traces') renderVirtualTraceRows();
  }

  // Virtual trace list persistent elements so scrolling is fast without rebuilding the whole left module
  const traceHeader = el('div', 'rp-section-header');
  const traceTitle = el('h2', 'rp-section-title', 'Traces');
  traceHeader.append(traceTitle, info.section('traces'));
  const sideTraces = createSidePane(traceListSection, traceHeader, 'traces', 'left', (open) => workspace.classList.toggle('no-traces', !open));

  const filterBar = el('div', 'rg-filter-bar');
  const searchInput = el('input', 'rg-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Filter by trace id, component, span or attribute…';
  searchInput.setAttribute('aria-label', 'Filter traces');

  // More filters, folded away until they are asked for: attributes, time, and with the key on the outcome (RG-012)
  const more = el('details', 'rg-filters');
  const moreTitle = el('summary', '', 'Attribute and time filters');
  const labelled = <T extends HTMLInputElement | HTMLSelectElement>(field: T, label: string): T => {
    field.setAttribute('aria-label', label);
    return field;
  };
  const keySelect = labelled(el('select', 'rg-field'), 'Attribute');
  const opSelect = labelled(el('select', 'rg-field rg-field-op'), 'Comparison');
  const valueInput = labelled(el('input', 'rg-field'), 'Value');
  valueInput.type = 'text';
  valueInput.placeholder = 'value';
  const valueChoices = el('datalist');
  valueChoices.id = `rg-values-${mountCount + 1}`;
  valueInput.setAttribute('list', valueChoices.id);
  const addClauseBtn = el('button', 'rp-btn', 'Add');
  addClauseBtn.type = 'submit';
  const attributeForm = el('form', 'rg-filter-row');
  attributeForm.append(keySelect, opSelect, valueInput, valueChoices, addClauseBtn);

  const timeRow = el('div', 'rg-filter-row');
  const timeInputs = (['From', 'To'] as const).map((label) => {
    const input = labelled(el('input', 'rg-field'), label);
    input.type = 'text';
    input.placeholder = label === 'From' ? 'from 0s' : 'to 5h20m';
    input.addEventListener('input', () => {
      const ms = input.value.trim() === '' ? null : parseClock(input.value);
      const wrong = input.value.trim() !== '' && ms === null;
      input.setAttribute('aria-invalid', wrong ? 'true' : 'false');
      timeHint.hidden = !wrong;
      // a time that is not finished yet leaves the list as it is
      if (!wrong) setQuery(label === 'From' ? { fromMs: ms } : { toMs: ms });
    });
    timeRow.append(input);
    return input;
  });
  const timeHint = el('p', 'rg-muted', 'Write a time as 5h20m, 90s or 250ms after the first flow.');
  timeHint.hidden = true;

  const outcomeLabel = el('label', 'rg-filter-check');
  const outcomeCheck = labelled(el('input'), 'Only flows with the target outcome');
  outcomeCheck.type = 'checkbox';
  outcomeCheck.addEventListener('change', () => setQuery({ outcome: outcomeCheck.checked }));
  outcomeLabel.append(outcomeCheck, document.createTextNode(' Only flows with the target outcome'));
  outcomeLabel.hidden = true;
  more.append(moreTitle, attributeForm, timeRow, timeHint, outcomeLabel);

  const clauseList = el('ul', 'rg-clauses');
  clauseList.setAttribute('aria-label', 'Filters in use');
  clauseList.hidden = true;
  const clearFiltersBtn = el('button', 'rp-btn', 'Clear filters');
  clearFiltersBtn.type = 'button';
  clearFiltersBtn.hidden = true;
  clearFiltersBtn.addEventListener('click', () => {
    clearFilters();
    searchInput.focus();
  });

  function renderFacets(): void {
    keySelect.replaceChildren(
      ...facets.map(({ key }) => {
        const option = el('option', '', key.length > 80 ? `${key.slice(0, 79)}…` : key);
        option.value = key;
        return option;
      }),
    );
    for (const field of [keySelect, opSelect, valueInput, addClauseBtn]) field.disabled = facets.length === 0;
    renderChoices();
  }

  /** The comparisons and values that make sense for the attribute chosen. */
  function renderChoices(): void {
    const facet = facets.find((f) => f.key === keySelect.value);
    const ops: Array<[AttributeOp, string]> = [['=', 'is'], ...(facet?.numeric ? ([['>=', 'at least'], ['<=', 'at most']] as Array<[AttributeOp, string]>) : [])];
    opSelect.replaceChildren(
      ...ops.map(([op, label]) => {
        const option = el('option', '', label);
        option.value = op;
        return option;
      }),
    );
    valueChoices.replaceChildren(
      ...(facet?.values ?? []).filter((v) => v.length <= 200).map((v) => {
        const option = el('option');
        option.value = v;
        return option;
      }),
    );
  }
  keySelect.addEventListener('change', () => {
    valueInput.value = '';
    renderChoices();
  });
  attributeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const clause: AttributeClause = { key: keySelect.value, op: opSelect.value as AttributeOp, value: valueInput.value };
    if (clause.op !== '=' && (clause.value.trim() === '' || Number.isNaN(Number(clause.value)))) {
      valueInput.setAttribute('aria-invalid', 'true');
      return;
    }
    valueInput.setAttribute('aria-invalid', 'false');
    valueInput.value = '';
    setQuery({ attributes: [...query.attributes, clause] });
  });

  function renderClauses(): void {
    const words: Record<AttributeOp, string> = { '=': '=', '>=': '≥', '<=': '≤' };
    clauseList.replaceChildren(
      ...query.attributes.map((clause) => {
        const li = el('li');
        li.dataset.clause = 'true';
        const text = `${clause.key} ${words[clause.op]} ${clause.value === '' ? '(empty)' : clause.value}`;
        const btn = el('button', 'rp-btn rg-clause', `${text.length > 120 ? `${text.slice(0, 119)}…` : text} ✕`);
        btn.type = 'button';
        btn.title = 'Remove this filter';
        btn.addEventListener('click', () => {
          setQuery({ attributes: query.attributes.filter((c) => c !== clause) });
          searchInput.focus();
        });
        li.append(btn);
        return li;
      }),
    );
    clauseList.hidden = query.attributes.length === 0;
    clearFiltersBtn.hidden = isAnyTrace(query);
  }

  /** Empties every filter and its field; the list is not asked for again. */
  function resetFilters(): void {
    query = { ...ANY_TRACE };
    searchInput.value = '';
    valueInput.value = '';
    valueInput.setAttribute('aria-invalid', 'false');
    for (const input of timeInputs) {
      input.value = '';
      input.setAttribute('aria-invalid', 'false');
    }
    timeHint.hidden = true;
    outcomeCheck.checked = false;
  }

  function clearFilters(): void {
    resetFilters();
    recomputeFilteredTraces(false);
  }

  function setQuery(part: Partial<TraceQuery>): void {
    query = { ...query, ...part };
    recomputeFilteredTraces(false);
  }

  const traceCountLine = el('div', 'rg-trace-count');
  traceCountLine.setAttribute('role', 'status');
  const traceViewport = el('div', 'rg-trace-viewport');
  traceViewport.setAttribute('role', 'region');
  traceViewport.setAttribute('aria-label', 'Trace list');
  traceViewport.tabIndex = 0;

  const topSpacer = svgEl('svg', { class: 'rg-vspace', width: 1, height: 0, 'aria-hidden': 'true' });
  const rowsHost = el('div', 'rg-trace-rows');
  const bottomSpacer = svgEl('svg', { class: 'rg-vspace', width: 1, height: 0, 'aria-hidden': 'true' });
  traceViewport.append(topSpacer, rowsHost, bottomSpacer);
  traceListSection.append(sideTraces.strip, traceHeader, filterBar, searchInput, more, clauseList, clearFiltersBtn, traceCountLine, traceViewport);
  renderFacets();
  setInspectorTab('span');
  setView('waterfall');

  function setStatus(text: string, isError = false): void {
    banner.textContent = text;
    banner.classList.toggle('is-error', isError);
    banner.setAttribute('role', isError ? 'alert' : 'status');
    // a reader of the example asked for it to be simple: its own words stand there, and of the rest only what went wrong
    banner.hidden = tour.running() && !isError;
  }

  /** What a loose file does not have is not on offer: the key, an answer, and their tabs (RG-003). */
  function updateSealedUi(): void {
    const blind = bundle !== null && !bundle.sealed ? bundle.blind : undefined;
    const noKey = (bundle !== null && !bundle.sealed) || folder?.heldOut === true;
    const loose = noKey && !blind;
    heldOutNote.hidden = !folder?.heldOut;
    unsealedNote.hidden = bundle === null || bundle.sealed || contentArea.hidden || folder?.heldOut === true;
    unsealedText.data = blind
      ? ' A blind test case: the telemetry that a tool was given, with no manifest to check it against and no answer key.'
      : ' A file on its own: there is no answer key to it, and nothing that tells whether it has been changed.';
    keySwitch.hidden = noKey;
    openAnswerItem.hidden = loose;
    openAnswerItem.disabled = bundle === null || loose || contentArea.hidden;
    tabButtons.get('key')!.hidden = noKey;
    tabButtons.get('answer')!.hidden = loose;
    tabButtons.get('signals')!.hidden = !bundle?.signals;
  }

  function updateKeySwitchUi(): void {
    keySwitch.disabled = bundle === null || contentArea.hidden;
    keySwitch.setAttribute('aria-checked', keyVisible ? 'true' : 'false');
    keyLabel.textContent = keyVisible ? 'Answer key: Shown' : 'Show answer key';
    outcomeLabel.hidden = !keyVisible;
  }

  /**
   * Draws the list for the filters in use. The worker picks the traces (RG-012); a list without a filter is drawn at once.
   * Until the answer comes the list stays as it is, and `aria-busy` says so.
   */
  function recomputeFilteredTraces(keepScroll = false): void {
    if (!bundle) {
      filteredTraces = [];
      return;
    }
    const mine = ++queryCount;
    renderFilterButtons();
    renderClauses();
    if (isAnyTrace(query)) {
      showFiltered([...bundle.traces], keepScroll);
      return;
    }
    traceViewport.setAttribute('aria-busy', 'true');
    backend.query(query).then(
      (places) => {
        if (mine !== queryCount || !bundle) return;
        const { traces } = bundle;
        showFiltered(Array.from(places, (at) => traces[at]!), keepScroll);
      },
      (err: unknown) => {
        if (mine !== queryCount) return;
        traceViewport.setAttribute('aria-busy', 'false');
        setStatus(`Filter refused: ${err instanceof Error ? err.message : 'unexpected error'}`, true);
      },
    );
  }

  function showFiltered(traces: TraceSummary[], keepScroll: boolean): void {
    filteredTraces = traces;
    traceViewport.setAttribute('aria-busy', 'false');
    if (!keepScroll) scrollListTo(0);
    renderTraceCount();
    renderVirtualTraceRows();
  }

  function renderTraceCount(): void {
    if (!bundle) return;
    const { flowCount, sharedRunCount } = bundle.meta;
    traceCountLine.textContent =
      filteredTraces.length !== bundle.traces.length
        ? `Showing ${filteredTraces.length} of ${bundle.traces.length} traces`
        : loading
          ? `${bundle.traces.length} of ${flowCount + sharedRunCount} traces so far`
          : `${filteredTraces.length} traces (${flowCount} flows, ${sharedRunCount} shared-state runs)`;
  }

  /** The next traces of a file that is coming in. Rows on the screen stay as they are, so focus and scrolling do too. */
  function addRows(batch: readonly TraceSummary[]): void {
    if (!bundle) return;
    for (const t of batch) {
      bundle.traces.push(t);
      traceById.set(t.traceId, t);
    }
    // a filter set while the traces still come is answered by the worker after the last of them
    const shownBefore = filteredTraces.length;
    if (isAnyTrace(query)) for (const t of batch) filteredTraces.push(t);
    renderTraceCount();
    if (drawnEnd >= shownBefore) renderVirtualTraceRows();
    else bottomSpacer.setAttribute('height', String((filteredTraces.length - drawnEnd) * rowHeight));
  }

  function renderFilterButtons(): void {
    filterBar.replaceChildren();
    if (!bundle) return;
    const optionsList: Array<{ kind: TraceFilterKind; label: string }> = [
      { kind: 'all', label: `All (${bundle.meta.flowCount + bundle.meta.sharedRunCount})` },
      { kind: 'flow', label: `Flows (${bundle.meta.flowCount})` },
      { kind: 'shared', label: `Shared state (${bundle.meta.sharedRunCount})` },
    ];
    if (keyVisible && key) {
      optionsList.push({ kind: 'affected', label: `Affected (${key.affected.size})` });
    }
    for (const opt of optionsList) {
      const btn = el('button', 'rp-btn', opt.label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', query.kind === opt.kind ? 'true' : 'false');
      btn.addEventListener('click', () => {
        setQuery({ kind: opt.kind });
      });
      filterBar.append(btn);
    }
  }

  const heightOfList = (): number => listHeight || traceViewport.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
  function scrollListTo(top: number): void {
    if (top === listTop) return;
    listTop = top;
    traceViewport.scrollTop = top;
  }

  /** The end of the rows that are drawn, as a place in the filtered list. */
  let drawnEnd = 0;

  function renderVirtualTraceRows(): void {
    rowsHost.replaceChildren();
    const total = filteredTraces.length;
    drawnEnd = 0;
    if (total === 0) {
      topSpacer.setAttribute('height', '0');
      bottomSpacer.setAttribute('height', '0');
      const emptyMsg = el('p', 'rg-muted', loading ? 'No traces yet.' : bundle?.traces.length === 0 ? 'This file holds no traces.' : 'No traces match the current filter.');
      rowsHost.append(emptyMsg);
      return;
    }

    const viewH = heightOfList();
    const scrollTop = listTop;
    const start = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
    const end = Math.min(total, Math.ceil((scrollTop + viewH) / rowHeight) + OVERSCAN);
    drawnEnd = end;

    topSpacer.setAttribute('height', String(start * rowHeight));
    bottomSpacer.setAttribute('height', String(Math.max(0, (total - end) * rowHeight)));

    for (let i = start; i < end; i++) {
      const t = filteredTraces[i]!;
      const row = el('button', 'rg-trace-row');
      row.type = 'button';
      row.dataset.traceId = t.traceId;
      row.setAttribute('aria-pressed', t.traceId === selectedTraceId ? 'true' : 'false');

      const topLine = el('div', 'rg-trace-row-top');
      const title = el('span', 'rg-trace-row-title', `${t.rootComponent} · ${t.rootSpanName}`);
      const badges = el('span', 'rg-badges');

      const kindBadge = el(
        'span',
        t.kind === 'shared' ? 'rg-badge rg-badge-shared' : 'rg-badge rg-badge-flow',
        t.kind === 'shared' ? 'shared state' : 'flow',
      );
      if (t.errorCount > 0) {
        badges.append(el('span', 'rg-badge rg-badge-error', `err ${t.errorCount}`));
      }

      if (keyVisible && key) {
        if (key.root_cause?.traceId === t.traceId) {
          badges.append(el('span', 'rg-badge rg-badge-cause', 'cause'));
        }
        if (key.affected.has(t.traceId)) {
          badges.append(el('span', 'rg-badge rg-badge-hop', 'affected'));
        }
        if (key.withDecoy.has(t.traceId)) {
          badges.append(el('span', 'rg-badge rg-badge-decoy', 'decoy'));
        }
      }
      // what is marked by two things is a flow, and the room goes to its name
      if (badges.childElementCount < 2) badges.prepend(kindBadge);

      topLine.append(title, badges);

      const subLine = el('div', 'rg-trace-row-sub');
      // the time is what the filter takes, so it is never cut
      const leftMeta = el('span', 'rg-trace-row-time', formatCoarse(t.startMs));
      leftMeta.title = `Trace ${t.traceId}`;
      const linkSummary =
        t.outgoingLinkCount > 0 || t.incomingLinkCount > 0
          ? ` · ${t.outgoingLinkCount}↗/${t.incomingLinkCount}↙`
          : '';
      const rightMeta = el('span', '', `${t.spanCount} ${t.spanCount === 1 ? 'span' : 'spans'} · ${formatMs(t.durationMs)}${linkSummary}`);
      if (linkSummary) rightMeta.title = `${t.outgoingLinkCount} links to other traces, ${t.incomingLinkCount} from them`;
      subLine.append(leftMeta, rightMeta);

      row.append(topLine, subLine);
      row.addEventListener('click', () => {
        void selectTraceAndSpan(t.traceId, null, false);
        setView('waterfall');
      });
      rowsHost.append(row);
    }
  }

  /** Shows which row is chosen. The rows stay as they are when it is one of them, and keep the focus. */
  function markSelectedRow(): void {
    const rows = [...rowsHost.querySelectorAll<HTMLButtonElement>('.rg-trace-row')];
    if (!rows.some((row) => row.dataset.traceId === selectedTraceId)) {
      renderVirtualTraceRows();
      return;
    }
    for (const row of rows) row.setAttribute('aria-pressed', String(row.dataset.traceId === selectedTraceId));
  }

  function scrollTraceIntoView(traceId: string): void {
    const idx = filteredTraces.findIndex((t) => t.traceId === traceId);
    if (idx < 0) return;
    const viewH = heightOfList();
    const rowTop = idx * rowHeight;
    const rowBottom = rowTop + rowHeight;
    if (rowTop < listTop) scrollListTo(rowTop);
    else if (rowBottom > listTop + viewH) scrollListTo(rowBottom - viewH);
  }

  /**
   * Opens a trace at a span, or at its first. The list shows the choice at once, and the waterfall follows when the worker has
   * given the spans. It says whether the trace is still the one chosen by then.
   */
  async function selectTraceAndSpan(traceId: string, spanId: string | null, recordHistory: boolean): Promise<boolean> {
    if (!traceById.has(traceId)) return false;
    if (recordHistory && selectedTraceId) {
      navHistory.push({ traceId: selectedTraceId, spanId: selectedSpanId });
      if (navHistory.length > 30) navHistory.shift();
    }
    selectedTraceId = traceId;
    // the worker is asked before the list is drawn, so that the two go on side by side
    const asked = openTrace?.traceId === traceId ? null : backend.trace(traceId);
    asked?.catch(() => {});

    // If a filter hides the target trace, every filter is cleared so that the jump always shows the target span.
    if (!filteredTraces.some((t) => t.traceId === traceId)) clearFilters();
    scrollTraceIntoView(traceId);
    markSelectedRow();

    const mine = ++traceCount;
    if (asked) {
      waterfallSection.setAttribute('aria-busy', 'true');
      try {
        const reply = await asked;
        if (mine !== traceCount) return false;
        openTrace = reply.trace;
        marks = reply.marks;
      } catch (err) {
        if (mine === traceCount) setStatus(`Trace not shown: ${err instanceof Error ? err.message : 'unexpected error'}`, true);
        return false;
      } finally {
        if (mine === traceCount) waterfallSection.setAttribute('aria-busy', 'false');
      }
    }
    showOpenTrace(spanId);
    return true;
  }

  /** Draws the open trace with a span of it chosen, or its first. */
  function showOpenTrace(spanId: string | null): void {
    const spans = openTrace?.spans ?? [];
    selectedSpanId = (spans.find((s) => s.spanId === spanId) ?? spans[0])?.spanId ?? null;
    renderWaterfall();
    renderSpanPanel();
  }

  /** The row of the selected span in the waterfall, if it is drawn. */
  function selectedSpanRow(): HTMLButtonElement | null {
    return (
      [...waterfallSection.querySelectorAll<HTMLButtonElement>('button[data-span-id]')].find(
        (r) => r.dataset.spanId === selectedSpanId,
      ) ?? null
    );
  }

  /** Scrolls the waterfall, and nothing else, until the selected span shows. */
  function showSelectedSpanRow(): HTMLButtonElement | null {
    const row = selectedSpanRow();
    const bay = row?.parentElement;
    if (!row || !bay) return null;
    const top = row.offsetTop - bay.offsetTop;
    if (top < bay.scrollTop) bay.scrollTop = top;
    else if (top + row.offsetHeight > bay.scrollTop + bay.clientHeight) bay.scrollTop = top + row.offsetHeight - bay.clientHeight;
    return row;
  }

  /**
   * A jump to a span from the key, an answer or a link. The waterfall shows the span; the tab the reader is on stays, so
   * that they can go on down the key. If the button they pressed went away when the span panel was drawn again, the focus
   * goes to the span's row and is not lost.
   */
  async function jumpToSpan(traceId: string, spanId: string | null, recordHistory: boolean): Promise<void> {
    setView('waterfall');
    if (!(await selectTraceAndSpan(traceId, spanId, recordHistory))) return;
    const row = showSelectedSpanRow();
    const active = document.activeElement;
    if (row && (!active || active === document.body || !active.isConnected)) row.focus({ preventScroll: true });
  }

  /** Selects a span of the trace that shows, without drawing the waterfall again, and opens its details. */
  function selectSpan(spanId: string): void {
    selectedSpanId = spanId;
    for (const r of waterfallSection.querySelectorAll<HTMLButtonElement>('button[data-span-id]')) {
      r.setAttribute('aria-pressed', r.dataset.spanId === spanId ? 'true' : 'false');
    }
    renderSpanPanel();
    setInspectorTab('span');
    setView('inspect');
  }

  function renderOverview(): void {
    overviewSection.replaceChildren();
    if (!bundle) return;
    if (!bundle.sealed) {
      const title = el('h3', 'rg-panel-title');
      title.append(renderSafeText(bundle.meta.fileName));
      const facts = el('ul', 'rg-facts');
      for (const [label, val] of [
        ['Seal', 'unsealed, checked against nothing'],
        ...(bundle.blind ? [['Bundle', bundle.blind.bundleId], ['Outcome to explain', shortText(bundle.blind.targetOutcome)]] : []),
        ['Size', formatBytes(bundle.meta.fileBytes)],
        ['Flows', String(bundle.meta.flowCount)],
        ['Shared-state runs', String(bundle.meta.sharedRunCount)],
        ['Spans', String(bundle.meta.spanCount)],
      ]) {
        const li = el('li');
        li.append(el('strong', '', `${label}: `), document.createTextNode(val!));
        facts.append(li);
      }
      overviewSection.append(title, facts);
      return;
    }

    const shown = bundle.overview.find((row) => row.name === fileShown);
    if (shown) {
      const covered = shown.name === 'manifest.json' && !keyVisible;
      overviewSection.append(
        renderFile(shown.name, shown.purpose, covered ? 'Two names in it can tell the fault, so they are hidden until you show the answer key.' : null, {
          fields: (name, path, from) => backend.fileFields(name, path, from),
          raw: (name, from) => backend.fileRaw(name, from),
          icon: (name, text, row) => info.field(name, text, row),
          back: () => showFile(null),
        }),
      );
      return;
    }

    overviewSection.append(el('h3', 'rg-panel-title', `Bundle ${bundle.meta.bundleId}`));

    const facts = el('ul', 'rg-facts');
    const factItems: Array<[string, string]> = [
      ['Template', bundle.meta.template],
      ['Annotation', bundle.meta.annotationMode],
      ['Flows', String(bundle.meta.flowCount)],
      ['Shared-state runs', String(bundle.meta.sharedRunCount)],
      ['Spans', String(bundle.meta.spanCount)],
      ['Archive size', formatBytes(bundle.meta.archiveBytes)],
      ['Generator', bundle.meta.generatorVersion],
      ['Manifest', `v${bundle.meta.manifestVersion}`],
    ];
    for (const [label, val] of factItems) {
      const li = el('li');
      const strong = el('strong', '', `${label}: `);
      li.append(strong, document.createTextNode(val));
      facts.append(li);
    }
    overviewSection.append(facts);

    overviewSection.append(el('h4', 'rg-panel-sub', `Files (${bundle.overview.length})`));
    const list = el('ul', 'rg-list-plain');
    for (const row of bundle.overview) {
      const li = el('li');
      const head = el('p', 'rg-mono rg-file-name', row.name);
      if (row.required) head.append(el('span', 'rg-badge', 'required'));
      const check =
        row.check === 'manifest' ? `the manifest itself (${shortId(row.sha256, 12)})` : `checksum verified (${shortId(row.sha256, 12)})`;
      li.append(
        head,
        el('p', '', row.purpose),
        el('p', 'rg-mono rg-muted', `${formatBytes(row.bytes)} · ${check} · schema: ${row.schema}`),
      );
      if (tellsTheAnswer(row.name) && !keyVisible) {
        li.append(el('p', 'rg-muted', 'It tells the answer. Press Show answer key to read it.'));
      } else if (/\.(json|ya?ml)$/.test(row.name)) {
        const read = el('button', 'rp-btn', 'More…');
        read.type = 'button';
        read.setAttribute('aria-label', `More… ${row.name}`);
        read.dataset.file = row.name;
        read.addEventListener('click', () => showFile(row.name));
        li.append(read);
      }
      list.append(li);
    }
    overviewSection.append(list);
  }

  /** Goes to a file of the bundle, or back to the list with the focus on the file that was read. */
  function showFile(name: string | null): void {
    const before = fileShown;
    fileShown = name;
    renderOverview();
    overviewSection.scrollTop = 0;
    const target = name === null ? [...overviewSection.querySelectorAll<HTMLButtonElement>('[data-file]')].find((b) => b.dataset.file === before) : overviewSection.querySelector('button');
    target?.focus();
  }

  function makeSpanJumpButton(label: string, traceId: string, spanId: string): HTMLButtonElement {
    const btn = el('button', 'rp-btn', label);
    btn.type = 'button';
    if (!traceById.has(traceId) && !loading) {
      btn.disabled = true;
      btn.title = 'Trace is not present in the traces file';
    } else {
      btn.addEventListener('click', () => {
        if (traceById.has(traceId)) void jumpToSpan(traceId, spanId, true);
        else setStatus(`Trace ${shortId(traceId, 12)} has not been read yet.`, false);
      });
    }
    return btn;
  }

  function renderAnswerKeySection(): void {
    keySection.replaceChildren();
    keySection.append(el('h3', 'rg-panel-title', keyVisible ? 'Answer key (shown)' : 'Answer key (hidden)'));

    if (!keyVisible || !key) {
      const note = el(
        'p',
        'rg-muted',
        'Key hidden: nothing from ground-truth.json is loaded into the page until you turn on Show answer key.',
      );
      keySection.append(note);
      return;
    }

    const gt = key;
    const isNegative = gt.root_cause === null || gt.inert === true;

    const facts = el('ul', 'rg-facts');
    const addFact = (label: string, value: string) => {
      const li = el('li');
      li.append(el('strong', '', `${label}: `), renderSafeText(value));
      facts.append(li);
    };
    addFact('Scenario', gt.scenario_name);
    addFact('Target outcome', gt.target_outcome);
    addFact('Kind', isNegative ? (gt.inert ? 'Negative control (inert)' : 'Negative control') : 'Planted cause');
    if (gt.fault_type) addFact('Fault type', gt.fault_type);
    if (gt.path_length !== undefined) addFact('Path length', String(gt.path_length));
    addFact('Affected flow traces', String(gt.affected.size));
    keySection.append(facts);

    const grid = el('div', 'rg-key-stack');

    // Origin card
    const originCard = el('div', 'rg-card');
    originCard.append(el('h4', '', 'Planted cause origin'));
    if (!gt.root_cause) {
      originCard.append(el('p', '', 'No cause was planted in this negative control.'));
    } else {
      if (gt.inert) {
        originCard.append(el('p', 'rg-muted', 'Inert negative control: the planted change had its causal effect cut.'));
      }
      const who = el('p', 'rg-mono');
      who.append(renderSafeText(gt.root_cause.origin ?? gt.root_cause.service ?? gt.root_cause.spanId));
      if (gt.root_cause.service && gt.root_cause.origin) {
        who.append(document.createTextNode(' · service '), renderSafeText(gt.root_cause.service));
      }
      const desc = el('p');
      desc.append(renderSafeText(gt.root_cause.description));
      originCard.append(
        who,
        desc,
        makeSpanJumpButton(
          `Go to origin span (${shortId(gt.root_cause.spanId, 16)})`,
          gt.root_cause.traceId,
          gt.root_cause.spanId,
        ),
      );
    }
    grid.append(originCard);

    // The path: the hops from the origin to the symptom
    const chainCard = el('div', 'rg-card');
    chainCard.append(el('h4', '', `Path (${gt.chain.length} ${gt.chain.length === 1 ? 'hop' : 'hops'})`));
    if (gt.chain.length === 0) {
      chainCard.append(el('p', 'rg-muted', 'No hops: the key gives no path.'));
    } else {
      const list = el('ul', 'rg-list-plain');
      for (const hop of gt.chain) {
        const li = el('li');
        const labelParts = [`Hop ${hop.hop}`, hop.step ?? hop.agent ?? hop.service ?? hop.spanId, `(${hop.mechanism})`];
        if (hop.cross_trace) labelParts.push('[cross-trace]');
        const head = el('p', 'rg-mono');
        head.append(renderSafeText(labelParts.join(' · ')));
        const exp = el('p');
        exp.append(renderSafeText(hop.explanation));
        li.append(head, exp, makeSpanJumpButton(`Go to hop ${hop.hop}`, hop.traceId, hop.spanId));
        list.append(li);
      }
      chainCard.append(list);
    }
    grid.append(chainCard);

    // Decoys card
    const decoyCard = el('div', 'rg-card');
    decoyCard.append(
      el('h4', '', gt.decoys.length === gt.decoySpans ? `Decoys (${gt.decoySpans})` : `Decoys (${gt.decoys.length}, in ${gt.decoySpans} spans)`),
    );
    if (gt.decoys.length === 0) {
      decoyCard.append(el('p', 'rg-muted', 'No decoys in this bundle.'));
    } else {
      const list = el('ul', 'rg-list-plain');
      for (const { decoy, spans } of gt.decoys) {
        const li = el('li');
        const head = el('p', 'rg-mono');
        head.append(
          renderSafeText(decoy.service ? `${decoy.decoy_id} · ${decoy.service}` : decoy.decoy_id),
        );
        if (spans > 1) head.append(el('span', 'rg-muted', ` · ${spans} spans`));
        li.append(head);
        if (decoy.description) {
          const d = el('p');
          d.append(renderSafeText(decoy.description));
          li.append(d);
        }
        const why = el('p');
        why.append(el('strong', '', 'Why not causal: '), renderSafeText(decoy.why_not_causal));
        li.append(why, makeSpanJumpButton(spans > 1 ? 'Go to the first decoy span' : 'Go to decoy span', decoy.traceId, decoy.spanId));
        list.append(li);
      }
      decoyCard.append(list);
    }
    grid.append(decoyCard);

    // Symptoms card
    const symptomCard = el('div', 'rg-card');
    symptomCard.append(el('h4', '', `Symptom spans (${gt.symptomCount})`));
    if (gt.symptoms.length === 0) {
      symptomCard.append(el('p', 'rg-muted', 'No symptom spans recorded.'));
    } else {
      const list = el('ul', 'rg-list-plain');
      for (const sym of gt.symptoms) {
        const li = el('li');
        const obs = el('p');
        obs.append(renderSafeText(sym.observable));
        li.append(obs, makeSpanJumpButton(`Symptom (${shortId(sym.traceId, 8)})`, sym.traceId, sym.spanId));
        list.append(li);
      }
      if (gt.symptomCount > gt.symptoms.length) {
        const more = el('li', 'rg-muted', `…and ${gt.symptomCount - gt.symptoms.length} more symptom spans marked in the trace list.`);
        list.append(more);
      }
      symptomCard.append(list);
    }
    grid.append(symptomCard);

    keySection.append(grid);
  }

  function renderToolAnswerSection(): void {
    answerSection.replaceChildren();
    clearAnswerBtn.hidden = !answer;
    answerSection.append(el('h3', 'rg-panel-title', 'Tool answer'));
    if (!answer) {
      answerSection.append(
        el('p', 'rg-muted', 'No answer open. Open the answer.json a tool wrote for this bundle to see what it named.'),
      );
      return;
    }

    const facts = el('ul', 'rg-facts');
    const addFact = (label: string, value: string) => {
      const li = el('li');
      li.append(el('strong', '', `${label}: `), renderSafeText(value));
      facts.append(li);
    };
    // an answer may be named after its bundle, and so after the fault (RG-014)
    if (answerFileName) addFact('File', answerOfCase && !keyVisible ? 'from the folder' : answerFileName);
    addFact('Tool', `${answer.tool.name} ${answer.tool.version}`);
    if (answer.adapter) addFact('Adapter', `${answer.adapter.name} ${answer.adapter.version}`);
    addFact('Status', answer.status);
    addFact('Target outcome', answer.target_outcome);
    answerSection.append(facts);

    // The answer read against the key (RG-015): only while the key shows, and by Rootproof's scoring code
    const reading = keyVisible ? answerReading : null;
    if (reading) {
      const box = el('div', 'rg-callout-key');
      box.dataset.reading = 'true';
      box.append(el('h4', '', 'Read against the key'));
      const line = (label: string, value: string) => {
        const p = el('p');
        p.append(el('strong', '', `${label}: `), document.createTextNode(value));
        box.append(p);
      };
      if (reading.other_outcome) {
        line('Counted as an error', 'the answer is about another outcome than this bundle asks for, so what it names is not scored');
        line('Outcome of the answer', shortText(answer.target_outcome));
        line('Outcome of the bundle', shortText(key!.target_outcome));
      } else if (reading.false_alarm !== null) {
        line(
          'Negative control',
          reading.false_alarm
            ? 'the answer names a suspect: a false alarm'
            : reading.first_suspect === 'error'
              ? 'the answer is an error: no false alarm, and not a pass either'
              : 'the answer names nothing, which is right',
        );
      } else {
        line('First suspect', FIRST_LABEL[reading.first_suspect]);
        line('Rank of the cause', reading.rank === null ? 'not named' : String(reading.rank));
        line("Rank of the cause or its service", reading.service_rank === null ? 'not named' : String(reading.service_rank));
      }
      const scored = currentCase()?.verdict;
      if (scored && cases.tool() !== null && answerOfCase && (scored.rank !== reading.rank || scored.serviceRank !== reading.service_rank || scored.firstSuspect !== reading.first_suspect)) {
        line('Differs from the scorecard', `its row says rank ${scored.rank ?? 'not named'} and first suspect ${FIRST_LABEL[scored.firstSuspect]}. This answer is not the one that was scored.`);
      }
      answerSection.append(box);
    } else {
      answerSection.append(
        el(
          'p',
          'rg-muted',
          bundle?.sealed
            ? 'Turn the answer key on to see how each suspect reads against it: the cause, on the path, a decoy or other.'
            : 'There is no answer key here, so the suspects are not classed.',
        ),
      );
    }

    if (answer.status === 'error' && answer.error) {
      const errBox = el('div', 'rg-banner is-error');
      errBox.append(el('strong', '', 'Tool error: '), renderSafeText(answer.error));
      answerSection.append(errBox);
    } else if (answer.status === 'nothing_found') {
      answerSection.append(el('p', 'rg-muted', 'The tool reported nothing_found (no suspects named).'));
    }

    if (answer.suspects.length > 0) {
      answerSection.append(el('h4', 'rg-panel-sub', `Suspects (${answer.suspects.length})`));
      const list = el('ol', 'rg-list-plain');
      answer.suspects.forEach((suspect, index) => {
        const li = el('li');
        const head = el('p', 'rg-mono');
        head.append(el('strong', '', `#${index + 1} `), renderSafeText(suspect.component));
        const cls = reading?.classes[index];
        if (cls) {
          const badge = el('span', CLASS_BADGE[cls], CLASS_LABEL[cls]);
          badge.dataset.suspectClass = cls;
          head.append(document.createTextNode(' '), badge);
        }
        li.append(head);

        const metaParts: string[] = [];
        if (suspect.attribute) metaParts.push(suspect.attribute);
        if (suspect.score !== undefined) metaParts.push(`score ${suspect.score}`);
        if (metaParts.length > 0) {
          const meta = el('p', 'rg-mono rg-muted');
          meta.append(renderSafeText(metaParts.join(' · ')));
          li.append(meta);
        }
        if (suspect.reason) {
          const reason = el('p');
          reason.append(renderSafeText(suspect.reason));
          li.append(reason);
        }
        if (suspect.span) {
          li.append(
            makeSpanJumpButton(
              `Go to span ${shortId(suspect.span.traceId, 8)}:${shortId(suspect.span.spanId, 8)}`,
              suspect.span.traceId,
              suspect.span.spanId,
            ),
          );
        }
        list.append(li);
      });
      answerSection.append(list);
    }
  }

  function spanAnnotations(spanId: string): SpanMarks | null {
    return (keyVisible && marks?.get(spanId)) || null;
  }

  /** How many links a span has, with what the arrow means for who points at it. */
  function linkBadge(text: string, meaning: string): HTMLElement {
    const badge = el('span', 'rg-badge', text);
    badge.title = meaning;
    return badge;
  }

  function renderWaterfall(): void {
    waterfallSection.replaceChildren();
    const header = el('div', 'rp-section-header');
    const trace = openTrace;
    const title = el(
      'h2',
      'rp-section-title',
      trace
        ? `${trace.kind === 'shared' ? 'Shared-state run' : 'Flow trace'} · ${shortId(trace.traceId, 16)}`
        : 'Trace waterfall',
    );
    header.append(title);

    if (navHistory.length > 0) {
      const backBtn = el('button', 'rp-btn', '← Back to previous span');
      backBtn.type = 'button';
      backBtn.addEventListener('click', () => {
        const prev = navHistory.pop();
        if (prev) void jumpToSpan(prev.traceId, prev.spanId, false);
      });
      header.append(backBtn);
    }
    header.append(info.section('waterfall'));
    waterfallSection.append(header);

    if (!trace) {
      waterfallSection.append(el('p', 'rg-muted', bundle?.traces.length === 0 && !loading ? 'There is no trace to show.' : 'Select a trace to inspect its span waterfall.'));
      return;
    }

    const facts = el('ul', 'rg-facts');
    const traceFacts: Array<[string, string]> = [
      ['Trace ID', trace.traceId],
      ['Kind', trace.kind === 'shared' ? 'Run of shared state' : 'Flow'],
      ['Start', `${formatClock(trace.startMs)} ${trace.startMs < 0 ? 'before' : 'after'} the first flow`.replace('−', '')],
      ['Duration', formatMs(trace.durationMs)],
      ['Spans', String(trace.spanCount)],
    ];
    for (const [k, v] of traceFacts) {
      const li = el('li');
      li.append(el('strong', '', `${k}: `), document.createTextNode(v));
      facts.append(li);
    }
    waterfallSection.append(facts);

    const bay = el('div', trace.spans.some((sp) => sp.logs?.length) ? 'rg-waterfall-bay has-logs' : 'rg-waterfall-bay');
    bay.setAttribute('role', 'region');
    bay.setAttribute('aria-label', 'Span waterfall');

    const totalDur = Math.max(trace.durationMs, 0.001);
    for (const sp of trace.spans) {
      const row = el('button', 'rg-wf-row');
      row.type = 'button';
      row.dataset.spanId = sp.spanId;
      row.setAttribute('aria-pressed', sp.spanId === selectedSpanId ? 'true' : 'false');

      const depthClass = `rg-depth-${Math.min(sp.depth, 7)}`;
      const label = el('span', `rg-wf-label ${depthClass}`);
      const nameSpan = el('span', 'rg-wf-name');
      nameSpan.append(renderSafeText(`${sp.component} · ${sp.name}`));
      label.append(nameSpan);

      if (sp.statusCode === 2) {
        label.append(el('span', 'rg-badge rg-badge-error', 'error'));
      }
      const worst = (sp.logs ?? []).reduce((top, log) => Math.max(top, log.severity), 0);
      if (worst >= 17) label.append(el('span', 'rg-badge rg-badge-error', 'log error'));
      else if (worst >= 13) label.append(el('span', 'rg-badge rg-badge-decoy', 'log warning'));
      if (sp.links.length > 0) {
        label.append(linkBadge(`${sp.links.length}↗`, `It links to ${sp.links.length} ${sp.links.length === 1 ? 'span' : 'spans'} in other traces: see Span links`));
      }
      if (sp.backLinkCount > 0) {
        label.append(linkBadge(`${sp.backLinkCount}↙`, `${sp.backLinkCount} ${sp.backLinkCount === 1 ? 'span in another trace links' : 'spans in other traces link'} to it: see Read by`));
      }

      const ann = spanAnnotations(sp.spanId);
      if (ann) {
        if (ann.rootCause) label.append(el('span', 'rg-badge rg-badge-cause', 'cause origin'));
        else if (ann.affectedOrigin) label.append(el('span', 'rg-badge rg-badge-cause', 'fault entry'));
        for (const h of ann.hops) {
          label.append(el('span', 'rg-badge rg-badge-hop', `hop ${h.hop}`));
        }
        if (ann.hops.length === 0 && ann.affectedHopIndex !== null) {
          label.append(el('span', 'rg-badge rg-badge-hop', `hop ${ann.affectedHopIndex}`));
        }
        if (ann.symptoms.length > 0 || ann.affectedSymptom) {
          label.append(el('span', 'rg-badge rg-badge-symptom', 'symptom'));
        }
        if (ann.decoys.length > 0) {
          label.append(el('span', 'rg-badge rg-badge-decoy', 'decoy'));
        }
      }

      // SVG waterfall bar (uses SVG attributes rather than inline CSS styles)
      const svg = svgEl('svg', {
        class: 'rg-bar-svg',
        viewBox: '0 0 1000 16',
        preserveAspectRatio: 'none',
        'aria-hidden': 'true',
      });
      svg.append(svgEl('rect', { class: 'rg-bar-track', x: 0, y: 2, width: 1000, height: 12, rx: 2 }));

      const x = Math.max(0, Math.min(990, Math.round((sp.startOffsetMs / totalDur) * 1000)));
      const w = Math.max(10, Math.min(1000 - x, Math.round((sp.durationMs / totalDur) * 1000)));
      let fillClass = 'rg-bar-fill';
      if (ann?.rootCause || ann?.affectedOrigin) fillClass += ' is-cause';
      else if (ann && ann.decoys.length > 0) fillClass += ' is-decoy';
      else if (sp.statusCode === 2) fillClass += ' is-error';
      else if (trace.kind === 'shared') fillClass += ' is-shared';

      svg.append(svgEl('rect', { class: fillClass, x, y: 2, width: w, height: 12, rx: 2 }));

      for (const ev of sp.events) {
        const ex = Math.max(3, Math.min(997, Math.round(((sp.startOffsetMs + ev.offsetMs) / totalDur) * 1000)));
        svg.append(svgEl('circle', { class: 'rg-bar-event', cx: ex, cy: 8, r: 2.8 }));
      }

      const dur = el('span', 'rg-wf-dur', formatMs(sp.durationMs));
      if (sp.logs && sp.logs.length > 0) dur.append(el('span', 'rg-wf-logs', ` · ${sp.logs.length} ${sp.logs.length === 1 ? 'log' : 'logs'}`));
      row.append(label, svg, dur);
      row.addEventListener('click', () => selectSpan(sp.spanId));
      bay.append(row);
    }
    waterfallSection.append(bay);

  }

  function renderSpanPanel(): void {
    spanSection.replaceChildren();
    spanPanelDue = spanSection.hidden;
    if (spanPanelDue) return;
    const trace = openTrace;
    const activeSpan = trace ? (trace.spans.find((sp) => sp.spanId === selectedSpanId) ?? trace.spans[0]) : undefined;
    if (!activeSpan) {
      spanSection.append(el('p', 'rg-muted', 'Select a span in the waterfall to see its attributes, links and events.'));
      return;
    }
    spanSection.append(renderSpanDetail(activeSpan));
  }

  function renderSpanDetail(sp: TraceSpan): HTMLElement {
    const detail = el('div', 'rg-span-detail');
    const title = el('h3', 'rg-panel-title');
    title.append(renderSafeText(`${sp.component} · ${sp.name}`));
    detail.append(title);

    const facts = el('ul', 'rg-facts');
    const items: Array<[string, string]> = [
      ['Span ID', sp.spanId],
      ['Parent', sp.parentSpanId ?? 'root'],
      ['Service', sp.service],
      ['Offset', `+${formatMs(sp.startOffsetMs)}`],
      ['Duration', formatMs(sp.durationMs)],
      ['Status', sp.statusCode === 2 ? 'ERROR (2)' : sp.statusCode === 1 ? 'OK (1)' : 'UNSET (0)'],
    ];
    for (const [k, v] of items) {
      const li = el('li');
      li.append(el('strong', '', `${k}: `), renderSafeText(v));
      facts.append(li);
    }
    detail.append(facts);

    if (sp.statusMessage) {
      const msgP = el('p');
      msgP.append(el('strong', '', 'Status message: '), renderSafeText(sp.statusMessage));
      detail.append(msgP);
    }

    // Answer key callout on this span when keyVisible is true (RG-014)
    const ann = spanAnnotations(sp.spanId);
    if (ann) {
      const hasNotes =
        ann.rootCause ||
        ann.affectedOrigin ||
        ann.hops.length > 0 ||
        ann.affectedHopIndex !== null ||
        ann.symptoms.length > 0 ||
        ann.affectedSymptom ||
        ann.decoys.length > 0;
      if (hasNotes) {
        const box = el('div', 'rg-callout-key');
        box.append(el('h4', '', 'Answer key on this span'));
        if (ann.rootCause) {
          const p = el('p');
          p.append(el('strong', '', 'Cause origin: '), renderSafeText(ann.rootCause.description));
          box.append(p);
        } else if (ann.affectedOrigin) {
          box.append(el('p', '', 'Fault entry span for this affected flow trace.'));
        }
        for (const hop of ann.hops) {
          const p = el('p');
          p.append(el('strong', '', `Hop ${hop.hop} of the path (${hop.mechanism}): `), renderSafeText(hop.explanation));
          box.append(p);
        }
        if (ann.hops.length === 0 && ann.affectedHopIndex !== null) {
          box.append(el('p', '', `Hop ${ann.affectedHopIndex} in this affected flow trace.`));
        }
        for (const sym of ann.symptoms) {
          const p = el('p');
          p.append(el('strong', '', 'Symptom: '), renderSafeText(sym.observable));
          box.append(p);
        }
        if (ann.symptoms.length === 0 && ann.affectedSymptom) {
          box.append(el('p', '', 'Symptom span of this affected flow trace.'));
        }
        for (const decoy of ann.decoys) {
          const p = el('p');
          p.append(el('strong', '', `Decoy (${decoy.decoy_id}) — why not causal: `), renderSafeText(decoy.why_not_causal));
          box.append(p);
        }
        detail.append(box);
      }
    }

    // Outgoing span links (RG-011: flow -> shared-state run)
    if (sp.links.length > 0) {
      detail.append(el('h4', '', `Span links (${sp.links.length})`));
      const list = el('ul', 'rg-list-plain');
      for (const lnk of sp.links) {
        const li = el('li');
        const kindText =
          lnk.targetKind === 'shared'
            ? 'Shared-state run'
            : lnk.targetKind === 'flow'
              ? 'Flow trace'
              : 'Missing target trace';
        const desc = el('p', 'rg-mono');
        const targetTitle = lnk.targetExists
          ? `${kindText}: ${lnk.targetService ?? ''} · ${lnk.targetSpanName ?? ''} (${shortId(lnk.traceId, 12)}:${lnk.spanId})`
          : `${kindText} (${lnk.traceId}:${lnk.spanId})`;
        desc.append(renderSafeText(targetTitle));
        li.append(desc);
        if (lnk.targetExists) {
          const jump = makeSpanJumpButton('Follow link to span →', lnk.traceId, lnk.spanId);
          li.append(jump);
        }
        list.append(li);
      }
      detail.append(list);
    }

    // Incoming back-links (RG-011: shared-state run -> flows that read it)
    if (sp.backLinkCount > 0) {
      detail.append(el('h4', '', `Read by (${sp.backLinkCount} linked spans)`));
      const list = el('ul', 'rg-list-plain');
      for (const back of sp.backLinks) {
        const li = el('li');
        const desc = el('p', 'rg-mono');
        desc.append(
          renderSafeText(
            `${back.fromTraceKind === 'shared' ? 'Shared-state run' : 'Flow'}: ${back.fromService} · ${back.fromSpanName} (${shortId(back.fromTraceId, 12)}:${back.fromSpanId})`,
          ),
        );
        li.append(desc, makeSpanJumpButton('← Follow back to reader', back.fromTraceId, back.fromSpanId));
        list.append(li);
      }
      if (sp.backLinkCount > sp.backLinks.length) {
        list.append(el('li', 'rg-muted', `…and ${sp.backLinkCount - sp.backLinks.length} more reader spans.`));
      }
      detail.append(list);
    }

    // Attributes table
    detail.append(el('h4', '', `Attributes (${sp.attributes.length})`));
    if (sp.attributes.length === 0) {
      detail.append(el('p', 'rg-muted', 'No attributes on this span.'));
    } else {
      const wrap = el('div', 'rg-table-wrap');
      const table = el('table', 'rg-table');
      const thead = el('thead');
      const htr = el('tr');
      const thKey = el('th', '', 'Key');
      thKey.scope = 'col';
      const thVal = el('th', '', 'Value');
      thVal.scope = 'col';
      htr.append(thKey, thVal);
      thead.append(htr);

      const tbody = el('tbody');
      for (const attr of sp.attributes) {
        const tr = el('tr');
        const kTd = el('td', 'rg-mono');
        kTd.append(renderSafeText(attr.key));
        const vTd = el('td', 'rg-mono');
        vTd.append(renderSafeText(attr.value));
        tr.append(kTd, vTd);
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      detail.append(wrap);
    }

    // Logs (RG-013): the number of them stands there also when it is 0, once they have been read
    if (sp.logs) {
      detail.append(el('h4', '', `Logs (${sp.logs.length})`));
      if (sp.logs.length > 0) detail.append(renderLogs(sp.logs));
    } else if (bundle?.signals && !signals) {
      detail.append(el('h4', '', 'Logs'), el('p', 'rg-muted', 'The logs are being read.'));
    }

    // Events
    if (sp.events.length > 0) {
      detail.append(el('h4', '', `Events (${sp.events.length})`));
      const list = el('ul', 'rg-list-plain');
      for (const ev of sp.events) {
        const li = el('li');
        const head = el('p', 'rg-mono');
        head.append(document.createTextNode(`+${formatMs(ev.offsetMs)} · `), renderSafeText(ev.name));
        li.append(head);
        for (const attr of ev.attributes) {
          const p = el('p', 'rg-mono rg-muted');
          p.append(renderSafeText(`${attr.key} = `), renderSafeText(attr.value));
          li.append(p);
        }
        list.append(li);
      }
      detail.append(list);
    }

    return detail;
  }

  /** Takes the page over to a file that has passed its checks: nothing of the one before it stays. */
  function showOpened(head: OpenedHead, first: TraceRecord | null, at: number | null): void {
    tour.stop();
    fileShown = null;
    bundle = { ...head, traces: [] };
    openCase = at;
    if (at === null) folder = null;
    answerOfCase = false;
    loading = true;
    traceById = new Map();
    filteredTraces = [];
    keyVisible = false;
    key = null;
    marks = null;
    answer = null;
    answerFileName = '';
    answerReading = null;
    resetFilters();
    facets = [];
    renderFacets();
    signals = null;
    renderSignalsSection();
    traceCount++;
    openTrace = first;
    selectedTraceId = first?.traceId ?? null;
    selectedSpanId = first?.spans[0]?.spanId ?? null;
    navHistory = [];

    emptyDrop.hidden = true;
    cases.section.hidden = true;
    contentArea.hidden = false;
    renderCaseNav();
    updateSealedUi();
    updateKeySwitchUi();

    renderOverview();
    renderAnswerKeySection();
    renderToolAnswerSection();
    recomputeFilteredTraces(false);
    renderWaterfall();
    renderSpanPanel();
    // a file without traces is opened for what else it holds
    setInspectorTab(first ? 'span' : 'signals');
    setView(first ? 'waterfall' : 'inspect');
  }

  /** Opens a bundle or a loose file. A file opened later takes its place. */
  async function openInto(kind: 'bundle' | 'traces', fileName: string, input: Uint8Array | Blob): Promise<boolean> {
    const done = await receive({
      reading: kind === 'bundle' ? `Reading and verifying ${fileName} against manifest.json in Web Worker…` : `Reading ${fileName} in Web Worker…`,
      refused: kind === 'bundle' ? 'Bundle' : 'File',
      at: null,
      open: (sink) => backend.open(kind, fileName, input, sink),
    });
    if (done) setStatus(openedText(fileName));
    return done;
  }

  /** Opens the bundle that comes with Rootgarden, as any other bundle, and starts the guide through it. */
  async function openExample(): Promise<void> {
    setStatus('Opening the example…');
    try {
      const bytes = await readExample();
      const opened = await receive({ reading: 'Opening the example…', refused: 'The example', at: null, open: (sink) => backend.open('bundle', 'the example', bytes, sink) });
      if (!opened || !traceById.has(EXAMPLE_TRACE)) return;
      tour.start();
      banner.hidden = true;
    } catch (err) {
      setStatus(`The example did not open: ${err instanceof Error ? err.message : 'unexpected error'}`, true);
    }
  }

  /** Shows on the screen what a step of the guide is about. The key is left to the reader. */
  async function showExampleStep(step: ExampleStep): Promise<void> {
    if (step.filter) {
      resetFilters();
      setQuery({ attributes: [step.filter] });
    } else if (!isAnyTrace(query)) {
      clearFilters();
    }
    if (step.component) {
      if (openTrace?.traceId !== EXAMPLE_TRACE && !(await selectTraceAndSpan(EXAMPLE_TRACE, null, false))) return;
      const span = openTrace?.spans.find((s) => s.component === step.component);
      if (span) selectSpan(span.spanId);
      showSelectedSpanRow();
      // the order of the guide stands near the top of the list, with the one before it
      const place = filteredTraces.findIndex((t) => t.traceId === EXAMPLE_TRACE);
      scrollListTo(Math.max(0, place - 1) * rowHeight);
      renderVirtualTraceRows();
      // a narrow screen shows one pane: the list for a filter, and otherwise what the step wrote down
      if (step.filter) setView('traces');
      sideTraces.open();
    }
    if (step.answer) {
      try {
        await loadAnswerBytes('simple-tool.answer.json', await readExampleAnswer());
      } catch (err) {
        setStatus(`The answer did not open: ${err instanceof Error ? err.message : 'unexpected error'}`, true);
      }
    }
  }

  function openedText(name: string): string {
    if (!bundle) return '';
    const { flowCount, sharedRunCount } = bundle.meta;
    const counts = `${flowCount} flows, ${sharedRunCount} shared-state runs`;
    if (bundle.sealed) return `Verified bundle ${bundle.meta.bundleId} (${bundle.overview.length} files matched manifest.json; ${counts}). Answer key is hidden.`;
    return bundle.blind ? `Opened blind test case ${bundle.blind.bundleId} (${counts}).` : `Opened ${name}: ${flowCount + sharedRunCount} ${flowCount + sharedRunCount === 1 ? 'trace' : 'traces'}.`;
  }

  /** Takes in what the worker sends of a file or a case. Its traces show as they come. It says whether it is still wanted. */
  async function receive(what: { reading: string; refused: string; at: number | null; open: (sink: OpenSink) => Promise<AttributeFacet[]> }): Promise<boolean> {
    const mine = ++openCount;
    const current = () => mine === openCount;
    setStatus(what.reading);
    try {
      const attributes = await what.open({
        progress: (bytesRead) => {
          if (current()) setStatus(`${what.reading} ${formatBytes(bytesRead)}`);
        },
        opened: (head, first) => {
          if (current()) showOpened(head, first, what.at);
        },
        rows: (batch) => {
          if (current()) addRows(batch);
        },
      });
      if (!current() || !bundle) return false;
      loading = false;
      facets = attributes;
      renderFacets();
      renderTraceCount();
      if (filteredTraces.length === 0) {
        renderVirtualTraceRows();
        renderWaterfall();
      }
      if (bundle.signals) void loadSignals(current);
      return true;
    } catch (err) {
      if (current()) setStatus(`${what.refused} refused: ${err instanceof Error ? err.message : 'could not open the file'}`, true);
      return false;
    }
  }

  function renderSignalsSection(): void {
    renderSignals(signalsSection, signals, {
      goTo: (traceId, spanId) => void jumpToSpan(traceId, spanId, true),
      logsApart: (from, count) => backend.logsApart(from, count),
    });
  }

  /** Reads the logs and metrics, when the traces are there to be used. The open trace is drawn again with its logs. */
  async function loadSignals(current: () => boolean): Promise<void> {
    try {
      const read = await backend.readSignals();
      if (!current() || !bundle) return;
      signals = read;
      renderSignalsSection();
      if (bundle.traces.length === 0 && read.logs) setStatus(`${banner.textContent} It holds ${read.logs.records} log records and no traces.`);
      const traceId = openTrace?.traceId;
      if (!traceId || !read.logs) {
        renderSpanPanel();
        return;
      }
      const reply = await backend.trace(traceId);
      if (!current() || openTrace?.traceId !== traceId) return;
      openTrace = reply.trace;
      marks = keyVisible ? reply.marks : null;
      const bay = () => waterfallSection.querySelector('.rg-waterfall-bay');
      const top = bay()?.scrollTop ?? 0;
      const focusInside = waterfallSection.contains(document.activeElement);
      renderWaterfall();
      renderSpanPanel();
      const drawn = bay();
      if (drawn) drawn.scrollTop = top;
      if (focusInside) selectedSpanRow()?.focus({ preventScroll: true });
    } catch (err) {
      if (!current()) return;
      signals = { logs: null, metrics: null, problems: [err instanceof Error ? err.message : 'unexpected error'] };
      renderSignalsSection();
    }
  }

  const currentCase = (): CaseRow | null => (openCase === null ? null : (folder?.cases[openCase] ?? null));

  /** Opens a folder, adds a scorecard to it or shows another of its scorecards, and goes to the list. */
  async function showFolder(ask: () => Promise<SetView>, reading = ''): Promise<void> {
    const mine = ++openCount;
    if (reading) setStatus(reading);
    try {
      const view = await ask();
      if (mine !== openCount) return;
      tour.stop();
      folder = view;
      // nothing of the file before it stays: the list can be of a held-out folder
      bundle = null;
      openTrace = null;
      traceById = new Map();
      filteredTraces = [];
      keyVisible = false;
      key = null;
      marks = null;
      answer = null;
      answerReading = null;
      openCase = null;
      signals = null;
      for (const part of [signalsSection, keySection, answerSection, spanSection, overviewSection, waterfallSection, rowsHost]) part.replaceChildren();
      cases.show(view);
      showCases(false);
      const card = view.card === null ? null : view.cards[view.card]!;
      setStatus(`Opened ${view.name}: ${view.cases.length} ${view.cases.length === 1 ? 'test case' : 'test cases'}${card ? ` of the scorecard of ${card.tool}` : ''}. Choose one to see its traces.`);
    } catch (err) {
      if (mine === openCount) setStatus(`Folder refused: ${err instanceof Error ? err.message : 'could not open the folder'}`, true);
    }
  }

  /** Goes to the start page. What is open stays so, and is one click away. */
  function showStart(): void {
    if (!emptyDrop.hidden) return;
    tour.stop();
    fromCases = contentArea.hidden;
    emptyDrop.hidden = false;
    contentArea.hidden = true;
    cases.section.hidden = true;
    clearAnswerBtn.hidden = true;
    returnBtn.hidden = false;
    emptyTitle.textContent = 'What do you want to open?';
    renderCaseNav();
    updateSealedUi();
    updateKeySwitchUi();
    setStatus('');
    banner.replaceChildren(...ownText(INTRO));
    returnBtn.focus();
  }

  function leaveStart(): void {
    if (fromCases) {
      showCases(true);
      return;
    }
    emptyDrop.hidden = true;
    contentArea.hidden = false;
    clearAnswerBtn.hidden = !answer;
    renderCaseNav();
    updateSealedUi();
    updateKeySwitchUi();
    setStatus(keyVisible ? 'You are back. The answer key is shown.' : 'You are back where you were.');
    homeBtn.focus();
  }

  function showCases(focus: boolean): void {
    emptyDrop.hidden = true;
    contentArea.hidden = true;
    cases.section.hidden = false;
    cases.mark(openCase);
    renderCaseNav();
    clearAnswerBtn.hidden = true;
    updateSealedUi();
    updateKeySwitchUi();
    if (focus) cases.focus(openCase);
  }

  function renderCaseNav(): void {
    caseNav.hidden = folder === null || openCase === null || contentArea.hidden;
    if (caseNav.hidden || openCase === null) return;
    prevCaseBtn.disabled = cases.beside(openCase, -1) === null;
    nextCaseBtn.disabled = cases.beside(openCase, 1) === null;
    casePlace.textContent = `${cases.place(openCase)} · ${caseName(currentCase()!, openCase)}`;
  }

  /** Opens a case of the list with the answer of the chosen tool. When its bundle is missing, nothing opens (RG-ACC-011). */
  async function openCaseAt(at: number): Promise<void> {
    const row = folder?.cases[at];
    if (!row) return;
    const name = caseName(row, at);
    const wanted = cases.tool();
    const opened = await receive({ reading: `Reading test case ${name} in Web Worker…`, refused: `Test case ${name}`, at, open: (sink) => backend.openCase(at, sink) });
    if (!opened) return;
    const mine = openCount;
    if (wanted === null) {
      setStatus(openedText(name));
      return;
    }
    const tool = folder!.tools[wanted]!.label;
    try {
      const found = await backend.caseAnswer(at, wanted);
      if (mine !== openCount) return;
      if (!found) {
        setStatus(`${openedText(name)} The folder has no answer of ${tool} to it.`);
        return;
      }
      answer = found.answer;
      answerFileName = found.fileName;
      answerOfCase = true;
      answerReading = keyVisible ? await backend.readAnswer() : null;
      renderToolAnswerSection();
      setInspectorTab('answer');
      setStatus(openedText(name));
    } catch (err) {
      if (mine === openCount) setStatus(`${openedText(name)} The answer of ${tool} is refused: ${err instanceof Error ? err.message : 'unexpected error'}`, true);
    }
  }

  async function loadAnswerBytes(fileName: string, bytes: Uint8Array): Promise<void> {
    if (!bundle || (!bundle.sealed && !bundle.blind) || contentArea.hidden) {
      setStatus('Open a bundle before opening an answer.', true);
      return;
    }
    try {
      const loaded = await backend.openAnswer(fileName, bytes);
      answer = loaded;
      answerFileName = fileName;
      answerOfCase = false;
      answerReading = await backend.readAnswer();
      renderToolAnswerSection();
      setInspectorTab('answer');
      setView('inspect');
      setStatus(
        `Loaded answer from ${loaded.tool.name} ${loaded.tool.version} for bundle ${loaded.bundle_id} (${loaded.suspects.length} suspects).`,
        false,
      );
    } catch (err) {
      const msg = err instanceof BackendError || err instanceof Error ? err.message : 'could not open answer';
      setStatus(`Answer refused: ${msg}`, true);
    }
  }

  async function setKeyVisibleState(visible: boolean): Promise<void> {
    if (!bundle?.sealed || contentArea.hidden) return;
    const { bundleId } = bundle.meta;
    try {
      const res = await backend.setKeyVisible(visible, selectedTraceId);
      keyVisible = res.visible;
      key = res.visible && res.key ? { ...res.key, affected: new Set(res.key.affectedTraceIds), withDecoy: new Set(res.key.decoyTraceIds) } : null;
      marks = res.marks;
      answerReading = res.visible && answer ? await backend.readAnswer() : null;
      updateKeySwitchUi();
      // a file that tells the answer closes with the key, and the others of the list open with it
      fileShown = null;
      renderOverview();
      renderAnswerKeySection();
      renderToolAnswerSection();
      // a filter that says something of the key goes with it, and so does the list it made (RG-014)
      if (!keyVisible && (query.outcome || query.kind === 'affected')) {
        outcomeCheck.checked = false;
        query = { ...query, outcome: false, kind: query.kind === 'affected' ? 'all' : query.kind };
        filteredTraces = [...(bundle?.traces ?? [])];
      }
      // the rows change their badges now, also when the worker still has to say which of them stay
      if (!isAnyTrace(query)) renderVirtualTraceRows();
      recomputeFilteredTraces(true);
      renderWaterfall();
      renderSpanPanel();
      if (keyVisible) {
        setInspectorTab('key');
        setView('inspect');
      } else if (inspectorTab === 'key') {
        setInspectorTab('span');
      }
      setStatus(
        keyVisible
          ? `Answer key revealed for bundle ${bundleId}.`
          : `Answer key hidden for bundle ${bundleId}.`,
        false,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'could not toggle answer key';
      setStatus(`Key error: ${msg}`, true);
    }
  }

  // Event listeners
  bundleInput.addEventListener('change', () => {
    const file = bundleInput.files?.[0];
    bundleInput.value = '';
    if (file) void openInto('bundle', file.name, file);
  });

  tracesInput.addEventListener('change', () => {
    const file = tracesInput.files?.[0];
    tracesInput.value = '';
    if (file) void openInto('traces', file.name, file);
  });

  folderInput.addEventListener('change', () => {
    const files = [...(folderInput.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
    folderInput.value = '';
    if (files.length > 0) void loadFolder(files[0]!.path.split('/')[0]!, files);
  });

  cardInput.addEventListener('change', () => {
    const file = cardInput.files?.[0];
    cardInput.value = '';
    if (file) void loadScorecard(file.name, file);
  });

  answerInput.addEventListener('change', () => {
    const file = answerInput.files?.[0];
    answerInput.value = '';
    if (!file) return;
    void file.arrayBuffer().then((buf) => loadAnswerBytes(file.name, new Uint8Array(buf)));
  });

  clearAnswerBtn.addEventListener('click', () => {
    void backend.clearAnswer().then(() => {
      answer = null;
      answerFileName = '';
      answerReading = null;
      renderToolAnswerSection();
      if (bundle?.sealed) setStatus(`Cleared tool answer for bundle ${bundle.meta.bundleId}.`, false);
    });
  });

  keySwitch.addEventListener('click', () => {
    void setKeyVisibleState(!keyVisible);
  });

  searchInput.addEventListener('input', () => {
    setQuery({ text: searchInput.value });
  });

  traceViewport.addEventListener('scroll', () => {
    listTop = traceViewport.scrollTop;
    renderVirtualTraceRows();
  });

  // the list draws only the rows that show, so a pane that changes height needs its rows drawn again
  const resizeWatch = typeof ResizeObserver === 'function' ? new ResizeObserver((seen) => {
    listHeight = seen[0]?.contentRect.height ?? 0;
    // the size of text can change with the window: the same rows stay in view
    const before = rowHeight;
    rowHeight = rowHeightNow();
    if (rowHeight !== before) {
      listTop = (listTop / before) * rowHeight;
      renderVirtualTraceRows();
    }
    // a pane that was hidden comes back at its top: the list goes on from where it was
    if (listHeight > 0 && traceViewport.scrollTop !== listTop) traceViewport.scrollTop = listTop;
    renderVirtualTraceRows();
  }) : null;
  resizeWatch?.observe(traceViewport);

  traceViewport.addEventListener('keydown', (e) => {
    if (filteredTraces.length === 0) return;
    const currentIdx = filteredTraces.findIndex((t) => t.traceId === selectedTraceId);
    let nextIdx = currentIdx >= 0 ? currentIdx : 0;
    if (e.key === 'ArrowDown') nextIdx = Math.min(filteredTraces.length - 1, nextIdx + 1);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, nextIdx - 1);
    else if (e.key === 'PageDown') nextIdx = Math.min(filteredTraces.length - 1, nextIdx + 10);
    else if (e.key === 'PageUp') nextIdx = Math.max(0, nextIdx - 10);
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = filteredTraces.length - 1;
    else return;

    e.preventDefault();
    const target = filteredTraces[nextIdx];
    if (target) void selectTraceAndSpan(target.traceId, null, false);
  });

  const loadFolder = (name: string, files: SetFile[]): Promise<void> => showFolder(() => backend.openSet(name, files), `Reading the folder ${name} in Web Worker…`);
  const loadScorecard = (fileName: string, file: Uint8Array | Blob): Promise<void> => showFolder(() => backend.addCard(fileName, file), `Reading ${fileName} in Web Worker…`);

  /** Opens a file that was dropped as what it is. A .json says so itself: its name can be anything. */
  async function openDropped(file: File): Promise<void> {
    const name = file.name.toLowerCase();
    if (!/\.jsonl?$/.test(name)) {
      await openInto('bundle', file.name, file);
      return;
    }
    const start = await file.slice(0, 64 * 1024).text();
    if (start.includes('"scorecard_version"')) await loadScorecard(file.name, file);
    else if (start.includes('"answer_version"')) await loadAnswerBytes(file.name, new Uint8Array(await file.arrayBuffer()));
    else await openInto('traces', file.name, file);
  }

  // Drag and drop on the chassis, wherever the reader is in the app
  chassis.addEventListener('dragover', (e) => {
    e.preventDefault();
    chassis.classList.add('is-drag-over');
  });
  chassis.addEventListener('dragleave', (e) => {
    // moving on to something inside the page is not leaving it
    if (!chassis.contains(e.relatedTarget as Node | null)) chassis.classList.remove('is-drag-over');
  });
  chassis.addEventListener('drop', (e) => {
    e.preventDefault();
    chassis.classList.remove('is-drag-over');
    const dropped = e.dataTransfer?.items?.[0]?.webkitGetAsEntry?.() ?? null;
    if (dropped?.isDirectory) {
      void filesUnder(dropped as FileSystemDirectoryEntry).then((files) => loadFolder(dropped.name, files));
      return;
    }
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    void openDropped(file);
  });

  return {
    loadBundleBytes: async (fileName, bytes) => void (await openInto('bundle', fileName, bytes)),
    loadTracesBytes: async (fileName, bytes) => void (await openInto('traces', fileName, bytes)),
    loadAnswerBytes,
    loadFolder,
    loadScorecard,
    setKeyVisible: setKeyVisibleState,
    showAbout,
    dispose: () => {
      info.dispose();
      opener.dispose();
      resizeWatch?.disconnect();
      backend.dispose();
    },
  };
}

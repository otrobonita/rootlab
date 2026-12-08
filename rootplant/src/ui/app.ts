/**
 * Rootplant Main Front-Panel & Responsive List-View Application (RP-ARC-005, RP-UX-001..055).
 *
 * Mountable into any host container (`mountRootplant(container, options)`) or as `<rootplant-panel>`
 * custom element so Rootplant runs standalone today and can be embedded later without changing core code.
 */

import { formatDurationHuman, formatMinutesAsIsoDuration, tryParseIsoDurationMs } from '../core/duration.ts';
import {
  commitPatchToScenario,
  parseScenarioYaml,
  pointerToSection,
  serializeScenarioYaml,
  validateScenario,
} from '../core/scenario.ts';
import {
  ALL_INDUSTRIES,
  ALL_TEMPLATE_SLOTS,
  BUILTIN_PATCHES,
  createDefaultScenario,
  getIndustryForScenario,
  getMinFlowSpans,
  getOfferedPathLengths,
  getPresetsForIndustry,
  getRequiredAgentCount,
  mustGetTemplate,
  TEMPLATE_PURPOSE,
} from '../core/templates.ts';
import type {
  FaultType,
  IndustryId,
  JsonPatchOp,
  Scenario,
  SectionId,
  SemconvVersion,
  TemplateId,
  ValidationFinding,
  ValidationReport,
} from '../core/types.ts';
import type { PlantResultPayload } from '../worker/protocol.ts';
import { RootplantWorkerClient } from '../worker/client.ts';
import { QUOTES, sessionQuoteIndex } from './quote';
import {
  AboutModalController,
  markAboutShownThisSession,
  readAboutHiddenPreference,
  readAboutShownThisSession,
} from './about-modal.ts';
import { HelpModalController } from './help-modal.ts';
import { TemplateModalController } from './template-modal.ts';
import { connectHost, type HostId, type HostLink } from './host-link.ts';
import { isSoundEnabled, setSoundEnabled, unlockSound } from './sound.ts';
import { createBundleZip } from '../core/bundle.ts';
import { REALISM_PRESET } from '../core/realism.ts';
import { causalModelOf } from '../core/fault-catalogue.ts';
import { addTraceExports, TRACE_FORMATS, type TraceFormatId } from '../core/trace-formats.ts';
import { InspectorController, type GraphStageLoader } from './inspector.ts';
import { PreviewSummaryController } from './preview-summary.ts';
import {
  createDetentedSwitch,
  createDualFader,
  createRadioSelector,
  createRotaryKnob,
  createSafetyCoverModeSwitch,
  createSectionHeader,
  createToggleSwitch,
  HelpPopoverManager,
} from './controls.ts';
import {
  ANALYSIS_TARGETS,
  getAnalysisTarget,
  normaliseEndpoint,
  normaliseOpenUrl,
  readAnalysisSettings,
  sendFileName,
  sendToAnalysisTarget,
  writeAnalysisSettings,
  type AnalysisSendRequest,
  type AnalysisSendResult,
  type AnalysisTargetId,
} from './analysis-targets.ts';
import { readAdvancedPreference, writeAdvancedPreference } from './view-mode.ts';
import { el } from './dom.ts';

export { ROOTPLANT_VERSION } from '../core/version.ts';
import { ROOTPLANT_VERSION, displayVersion } from '../core/version.ts';

/** How long the Generate button shows its busy spinner after the work is done (RP-UX-070). */
const PLANT_BUSY_HOLD_MS = 1500;

export interface EjectEventPayload {
  filename: string;
  zipBytes: Uint8Array;
  report: ValidationReport;
  scenario: Scenario;
}

export interface MountRootplantOptions {
  initialScenario?: Scenario;
  storage?: Storage | null;
  forceInProcessWorker?: boolean;
  viewportWidthOverride?: number;
  /** Default endpoint per Send target; a saved endpoint in storage wins over these */
  analysisEndpoints?: Partial<Record<AnalysisTargetId, string>>;
  /** Replaces the network call behind Send (tests, embedding hosts) */
  sendForAnalysis?: (req: AnalysisSendRequest) => Promise<AnalysisSendResult>;
  /** Embedded in a host's frame (RP-ARC-008): no Send to a local service, sounds off until switched on, a link to the host */
  host?: HostId;
  /** Shows the full panel (true) or the simple view (false); overrides the saved choice */
  advanced?: boolean;
  /** Replaces the WebGL drawing of the Inspector's trace graphs (tests) */
  loadGraphStage?: GraphStageLoader;
  onEject?: (payload: EjectEventPayload) => void;
}

export interface RootplantAppInstance {
  getScenario: () => Scenario;
  getLastPlanted: () => PlantResultPayload | null;
  setViewportWidth: (widthPx: number) => void;
  openAboutModal: () => void;
  dispose: () => void;
}

const FAULT_OPTIONS: ReadonlyArray<{ value: FaultType; label: string }> = [
  { value: 'poisoned_data', label: 'POISONED DATA' },
  { value: 'stale_cache', label: 'STALE CACHE' },
  { value: 'tool_timeout', label: 'TOOL TIMEOUT' },
  { value: 'model_drift', label: 'MODEL DRIFT' },
  { value: 'policy_misconfig', label: 'POLICY MISCONFIG' },
  { value: 'prompt_injection', label: 'PROMPT INJECTION' },
  { value: 'slow_dependency', label: 'SLOW DEPENDENCY' },
  { value: 'context_bleed', label: 'CONTEXT BLEED' },
  { value: 'duplicate_effect', label: 'DUPLICATE EFFECT' },
  { value: 'handoff_race', label: 'HANDOFF RACE' },
  { value: 'lossy_handoff', label: 'LOSSY HANDOFF' },
  { value: 'contract_mismatch', label: 'CONTRACT MISMATCH' },
  { value: 'misrouted_call', label: 'MISROUTED CALL' },
  { value: 'crossed_fields', label: 'CROSSED FIELDS' },
  { value: 'partial_refresh', label: 'PARTIAL REFRESH' },
  { value: 'short_circuit', label: 'SHORT CIRCUIT' },
  { value: 'hot_swap', label: 'HOT SWAP' },
  { value: 'stand_in', label: 'STAND IN' },
  { value: 'renamed_setting', label: 'RENAMED SETTING' },
  { value: 'silent_refusal', label: 'SILENT REFUSAL' },
  { value: 'reversed_grades', label: 'REVERSED GRADES' },
  { value: 'complement_ratio', label: 'COMPLEMENT RATIO' },
  { value: 'paired_trigger', label: 'PAIRED TRIGGER' },
  { value: 'clipped_answer', label: 'CLIPPED ANSWER' },
];

const WINDOW_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'PT1H', label: '1H' },
  { value: 'PT6H', label: '6H' },
  { value: 'PT12H', label: '12H' },
  { value: 'PT24H', label: '24H' },
];

export function mountRootplant(
  container: HTMLElement,
  options: MountRootplantOptions = {},
): RootplantAppInstance {
  let scenario: Scenario = options.initialScenario
    ? structuredClone(options.initialScenario)
    : createDefaultScenario('credit', 4217);

  let selectedIndustryId: IndustryId = getIndustryForScenario(scenario);

  let templateLatched = true;
  let customSetup = false;
  let safetyCoverOpen = scenario.annotation_mode === 'annotated';
  let includeTwin = false;
  let showFindingsDrawer = false;


  // Viewport & layout mode (RP-UX-043): the width decides, there is no manual switch.
  // Panel from 1200 px, List below.
  const getCurrentWidth = () =>
    options.viewportWidthOverride ??
    (typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1360);

  const isListViewActive = (): boolean => getCurrentWidth() < 1200;

  // Worker & Validation state
  const workerClient = new RootplantWorkerClient({
    forceInProcess: options.forceInProcessWorker,
  });
  let isPlanting = false;
  let isGeneratingTests = false;
  let isSendingForAnalysis = false;
  // Send target, its endpoints, and the split button's menu / endpoint editor (RP-UX-070)
  let analysisSettings = readAnalysisSettings(options.storage, options.analysisEndpoints);
  let sendMenuOpen = false;
  let endpointEditorOpen = false;
  let endpointDrafts: Record<AnalysisTargetId, string> = { ...analysisSettings.endpoints };
  // The token of the gateway's receiver: typed for this page, kept in memory, never saved (specs/analysis-targets.md)
  let gatewayToken = '';
  let gatewayTokenDraft = '';
  let endpointError = '';
  // Simple view or full panel (RP-UX-072): display only, never changes the scenario
  let advanced = options.advanced ?? readAdvancedPreference(options.storage);

  // Embedded in a host (RP-ARC-008). The sound is off until the user switches it on, and that choice is not stored.
  const embedded = options.host !== undefined;
  let hostCanAnalyse = false;
  let hostLink: HostLink | null = null;
  if (embedded) setSoundEnabled(false);

  // What Download writes besides the OTLP files (RP-OUT-008, RP-UX-074). Not remembered.
  type ExportChoice = 'otlp' | 'all' | TraceFormatId;
  let exportChoice: ExportChoice = 'otlp';
  let lastPlanted: PlantResultPayload | null = null;
  let standaloneValidationReport: ValidationReport | null = null;
  let statusBannerMessage = '';


  container.replaceChildren();
  const rootEl = document.createElement('div');
  rootEl.className = 'rp-root';
  container.appendChild(rootEl);

  const popoverManager = new HelpPopoverManager(rootEl);
  const aboutModal = new AboutModalController(rootEl, ROOTPLANT_VERSION, options.storage);
  let scenarioNameFocused = false;
  const helpModal = new HelpModalController(rootEl);
  const templateModal = new TemplateModalController(rootEl);
  const previewSummary = new PreviewSummaryController(rootEl);
  // The Inspector keeps one element across renders, so a drawn graph survives the panel being rebuilt (RP-UX-073)
  const inspector = new InspectorController(options.loadGraphStage);

  // Hidden file inputs for YAML import & standalone validator
  const yamlFileInput = document.createElement('input');
  yamlFileInput.type = 'file';
  yamlFileInput.accept = '.yaml,.yml';
  yamlFileInput.className = 'rp-sr-only';
  yamlFileInput.tabIndex = -1;
  yamlFileInput.setAttribute('aria-hidden', 'true');

  const bundleFileInput = document.createElement('input');
  bundleFileInput.type = 'file';
  bundleFileInput.accept = '.zip,.json,.yaml,.yml';
  bundleFileInput.multiple = true;
  bundleFileInput.className = 'rp-sr-only';
  bundleFileInput.tabIndex = -1;
  bundleFileInput.setAttribute('aria-hidden', 'true');

  // Helper to apply user parameter edit & record history
  const updateScenarioByUser = (ops: JsonPatchOp[]) => {
    try {
      scenario = commitPatchToScenario(scenario, ops, 'user');
      lastPlanted = null;
      standaloneValidationReport = null;
      statusBannerMessage = '';
      render();
    } catch (err) {
      statusBannerMessage = err instanceof Error ? err.message : String(err);
      render();
    }
  };

  // Trigger generation (generation + automatic validation in Web Worker)
  const handlePlant = async () => {
    const scnFindings = validateScenario(scenario, { enforceUiTraceFloor: false });
    if (scnFindings.some((f) => f.severity === 'error')) {
      statusBannerMessage = 'Cannot generate while scenario has validation errors.';
      showFindingsDrawer = true;
      render();
      return;
    }

    isPlanting = true;
    statusBannerMessage = 'Generating synthetic OTLP traces in worker...';
    render();

    try {
      const result = await workerClient.plant(
        scenario,
        scenario.seed,
        ROOTPLANT_VERSION,
        includeTwin,
      );
      lastPlanted = result;
      standaloneValidationReport = null;
      const errCount = result.validation.findings.filter((f) => f.severity === 'error').length;
      const warnCount = result.validation.findings.filter((f) => f.severity === 'warning').length;
      const zipName = result.bundle.bundleName;
      if (errCount > 0) {
        statusBannerMessage = `Validation blocked download: ${errCount} error(s).`;
        showFindingsDrawer = true;
      } else if (warnCount > 0) {
        statusBannerMessage = `Generated ${zipName} (${warnCount} warning — review before download).`;
      } else {
        statusBannerMessage = `Generated ${zipName} — L1 & L2 PASS. Ready to download.`;
      }
    } catch (err) {
      statusBannerMessage = `Generation error: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      // Keep the busy look a little longer, so the user can see that work was done (RP-UX-070)
      await new Promise((resolve) => setTimeout(resolve, PLANT_BUSY_HOLD_MS));
      isPlanting = false;
      render();
    }
  };

  // Trigger download (.zip download, RP-OUT-001, RP-VAL-002)
  const saveZip = (zipName: string, zipBytes: Uint8Array) => {
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    if (
      !isJsdom &&
      typeof document !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      try {
        const copyBuf = new Uint8Array(zipBytes);
        const blob = new Blob([copyBuf], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = zipName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        // Ignore Blob URL restrictions in headless test environments
      }
    }
  };

  // Generate Tests (RP-TST-001): a deterministic suite.
  const handleGenerateTests = async () => {
    isGeneratingTests = true;
    statusBannerMessage = 'Generating the test suite in the worker. This can take a few minutes.';
    render();
    try {
      const suite = await workerClient.generateTests(scenario, ROOTPLANT_VERSION);
      saveZip(suite.name, suite.zipBytes);
      statusBannerMessage = suite.passedChecks
        ? `Saved ${suite.name}: ${suite.bundles} datasets. All data checks passed.`
        : `Saved ${suite.name}: ${suite.bundles} datasets. Data checks failed, so its results cannot be judged.`;
    } catch (err) {
      statusBannerMessage = `Could not generate tests: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      isGeneratingTests = false;
      render();
    }
  };

  /** The zip that Download writes: the bundle as generated, or with the chosen trace formats added (RP-OUT-008). */
  const exportedZip = (planted: PlantResultPayload): { bytes: Uint8Array; formats: string[] } => {
    const ids = exportChoice === 'otlp' ? [] : exportChoice === 'all' ? TRACE_FORMATS.map((t) => t.id) : [exportChoice];
    if (ids.length === 0) return { bytes: planted.zipBytes, formats: [] };
    return {
      bytes: createBundleZip(addTraceExports(planted.bundle, ids)),
      formats: TRACE_FORMATS.filter((t) => ids.includes(t.id)).map((t) => t.label),
    };
  };

  const handleEject = () => {
    if (!lastPlanted) return;
    // RP-VAL-002: Blocked on error, warned on warning
    if (!lastPlanted.validation.valid) {
      statusBannerMessage = 'Download blocked: bundle has validation errors.';
      showFindingsDrawer = true;
      render();
      return;
    }

    const zipName = lastPlanted.bundle.bundleName;
    const exported = exportedZip(lastPlanted);
    if (options.onEject) {
      options.onEject({
        filename: zipName,
        zipBytes: exported.bytes,
        report: lastPlanted.validation,
        scenario: structuredClone(scenario),
      });
    }

    saveZip(zipName, exported.bytes);

    const warnCount = lastPlanted.validation.findings.filter((f) => f.severity === 'warning').length;
    const withFormats = exported.formats.length > 0 ? ` with ${exported.formats.join(', ')} traces` : '';
    statusBannerMessage =
      warnCount > 0
        ? `Downloaded ${zipName}${withFormats} (with ${warnCount} validation warning).`
        : `Downloaded ${zipName}${withFormats}.`;
    render();
  };

  // YAML Import & Export handlers (RP-SCN-034)
  yamlFileInput.addEventListener('change', async () => {
    const file = yamlFileInput.files?.[0];
    yamlFileInput.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseScenarioYaml(text);
    if (parsed.scenario && parsed.findings.every((f) => f.severity !== 'error')) {
      scenario = parsed.scenario;
      templateLatched = true;
      safetyCoverOpen = scenario.annotation_mode === 'annotated';
      lastPlanted = null;
      statusBannerMessage = `Imported scenario "${scenario.name}".`;
    } else {
      statusBannerMessage = `YAML import rejected: ${parsed.findings[0]?.message ?? 'Invalid scenario'}`;
      showFindingsDrawer = true;
    }
    render();
  });

  // Standalone bundle / file validator handler (RP-ARC-003, RP-VAL-001)
  bundleFileInput.addEventListener('change', async () => {
    const fileList = bundleFileInput.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    bundleFileInput.value = '';

    try {
      if (files.length === 1 && files[0].name.endsWith('.zip')) {
        const buf = new Uint8Array(await files[0].arrayBuffer());
        standaloneValidationReport = await workerClient.validateZip(buf);
      } else {
        const map: Record<string, string> = {};
        for (const f of files) {
          map[f.name] = await f.text();
        }
        standaloneValidationReport = await workerClient.validateFiles(map);
      }
      showFindingsDrawer = true;
      statusBannerMessage = standaloneValidationReport.valid
        ? `Standalone validation PASS (${standaloneValidationReport.findings.length} warning(s)).`
        : `Standalone validation FAIL (${standaloneValidationReport.findings.filter((x) => x.severity === 'error').length} error(s)).`;
    } catch (err) {
      statusBannerMessage = `Validator error: ${err instanceof Error ? err.message : String(err)}`;
    }
    render();
  });

  const handleExportYaml = () => {
    const yamlText = serializeScenarioYaml(scenario);
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([yamlText], { type: 'application/yaml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${scenario.name}.scenario.yaml`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        // Ignore in jsdom
      }
    }
    statusBannerMessage = `Exported ${scenario.name}.scenario.yaml.`;
    render();
  };

  const focusByKey = (key: string): void => {
    rootEl.querySelector<HTMLElement>(`[data-focus-key="${key}"]`)?.focus();
  };

  const saveAnalysisSettings = (): void => {
    writeAnalysisSettings(analysisSettings, options.storage);
  };

  // Send the generated bundle to the chosen target (RP-UX-070). A gateway gets the traces only, as an agent would send them.
  const handleSend = (): void => {
    if (!lastPlanted || !lastPlanted.validation.valid || isSendingForAnalysis) return;
    const target = getAnalysisTarget(analysisSettings.target);
    const endpoint = analysisSettings.endpoints[target.id];
    const req: AnalysisSendRequest = {
      target: target.id,
      endpoint,
      // Named by the bundle id: the download's name holds the scenario name, which often names the fault
      filename: sendFileName(lastPlanted.bundle.manifest.bundle_id),
      zipBytes: lastPlanted.zipBytes,
      seed: scenario.seed,
      ...(target.id === 'gateway' && gatewayToken ? { token: gatewayToken } : {}),
    };
    const send = options.sendForAnalysis ?? ((r: AnalysisSendRequest) => sendToAnalysisTarget(r));
    isSendingForAnalysis = true;
    sendMenuOpen = false;
    statusBannerMessage = `Sending ${req.filename} to ${target.label}…`;
    render();

    void (async () => {
      try {
        const result = await send(req);
        statusBannerMessage = `Sent ${req.filename} to ${target.label}${result.detail ? ` (${result.detail})` : ''}.`;
        const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
        // Checked again here: an embedding host's own transport (sendForAnalysis) does not pass sendToAnalysisTarget
        const openUrl = normaliseOpenUrl(result.openUrl);
        if (openUrl && !isJsdom && typeof window !== 'undefined' && typeof window.open === 'function') {
          window.open(openUrl, result.windowName ?? '_blank', 'noopener,noreferrer');
        }
      } catch (err) {
        const reason = err instanceof Error && err.message ? ` (${err.message})` : '';
        statusBannerMessage = `Could not reach ${target.label} at ${endpoint}${reason}. Start it, or change the endpoint, and try again.`;
      } finally {
        isSendingForAnalysis = false;
        render();
      }
    })();
  };

  /**
   * Hands the dataset to the host (RP-ARC-008). The zip is the one that Download would write, named by the bundle id as
   * Send names it: the download's name holds the scenario name, which often names the fault.
   */
  const handleAnalyseInHost = (): void => {
    if (!lastPlanted || !lastPlanted.validation.valid || !hostLink) return;
    const filename = sendFileName(lastPlanted.bundle.manifest.bundle_id);
    const sent = hostLink.sendBundle(filename, exportedZip(lastPlanted).bytes);
    statusBannerMessage = sent ? `Sent ${filename} to Ordinance for analysis.` : 'Ordinance is not ready to take a dataset.';
    render();
  };

  /** In a host's frame: Analyse in Ordinance, shown only once the host says that it takes datasets (RP-ARC-008). */
  const buildHostControl = (): HTMLElement[] => {
    if (!embedded || !hostCanAnalyse) return [];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rp-btn rp-btn-export';
    btn.dataset.focusKey = 'analyse-in-host';
    btn.textContent = 'Analyse in Ordinance';
    btn.disabled = !lastPlanted || !lastPlanted.validation.valid;
    btn.title = lastPlanted ? 'Hands this dataset to Ordinance, which stays in your browser' : 'Generate a dataset first';
    btn.addEventListener('click', handleAnalyseInHost);
    return [btn];
  };

  /** The split Send button, its target menu and the endpoint editor. */
  const buildSendControl = (): HTMLElement[] => {
    // Send goes to a service on this computer, which a host's page does not allow (RP-ARC-008)
    if (embedded) return [];
    const target = getAnalysisTarget(analysisSettings.target);
    const canSend = !!lastPlanted && lastPlanted.validation.valid && !isSendingForAnalysis;
    const out: HTMLElement[] = [];

    const split = document.createElement('div');
    split.className = 'rp-split rp-export-btn';
    split.setAttribute('role', 'group');
    split.setAttribute('aria-label', 'Send dataset');

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'rp-btn rp-btn-export rp-split-main';
    sendBtn.dataset.focusKey = 'send-main';
    sendBtn.textContent = `Send to ${target.label}`;
    sendBtn.disabled = !canSend;
    sendBtn.setAttribute('aria-busy', String(isSendingForAnalysis));
    sendBtn.title = lastPlanted ? target.description : 'Generate a dataset first';
    sendBtn.addEventListener('click', handleSend);

    const caret = document.createElement('button');
    caret.type = 'button';
    caret.className = 'rp-btn rp-btn-export rp-split-caret';
    caret.dataset.focusKey = 'send-caret';
    caret.setAttribute('aria-label', 'Choose where to send');
    caret.setAttribute('aria-haspopup', 'menu');
    caret.setAttribute('aria-expanded', String(sendMenuOpen));
    caret.textContent = '▾';
    // Choosing a target needs no dataset, so the caret stays live
    caret.disabled = isSendingForAnalysis;
    caret.addEventListener('click', () => {
      sendMenuOpen = !sendMenuOpen;
      render();
      if (sendMenuOpen) focusByKey(`send-target-${analysisSettings.target}`);
      else focusByKey('send-caret');
    });

    split.append(sendBtn, caret);
    out.push(split);

    if (sendMenuOpen) {
      const menu = document.createElement('div');
      menu.className = 'rp-send-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', 'Send target');

      const closeMenu = () => {
        sendMenuOpen = false;
        render();
        focusByKey('send-caret');
      };

      for (const t of ANALYSIS_TARGETS) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'rp-send-menu-item';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(t.id === analysisSettings.target));
        item.dataset.focusKey = `send-target-${t.id}`;
        const name = document.createElement('span');
        name.className = 'rp-send-menu-name';
        name.textContent = t.label;
        const where = document.createElement('span');
        where.className = 'rp-send-menu-endpoint';
        where.textContent = analysisSettings.endpoints[t.id];
        item.append(name, where);
        item.addEventListener('click', () => {
          analysisSettings = { ...analysisSettings, target: t.id };
          saveAnalysisSettings();
          closeMenu();
        });
        menu.appendChild(item);
      }

      const editItem = document.createElement('button');
      editItem.type = 'button';
      editItem.className = 'rp-send-menu-item rp-send-menu-edit';
      editItem.setAttribute('role', 'menuitem');
      editItem.dataset.focusKey = 'send-edit-endpoints';
      editItem.textContent = 'Endpoints…';
      editItem.addEventListener('click', () => {
        sendMenuOpen = false;
        endpointEditorOpen = true;
        endpointDrafts = { ...analysisSettings.endpoints };
        gatewayTokenDraft = gatewayToken;
        endpointError = '';
        render();
        focusByKey(`endpoint-${ANALYSIS_TARGETS[0]!.id}`);
      });
      menu.appendChild(editItem);

      // Up/Down move through the items; Escape closes and returns to the caret
      menu.addEventListener('keydown', (ev) => {
        const items = Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
        const idx = items.indexOf(document.activeElement as HTMLElement);
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          const step = ev.key === 'ArrowDown' ? 1 : -1;
          items[(idx + step + items.length) % items.length]?.focus();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          closeMenu();
        }
      });
      out.push(menu);
    }

    if (endpointEditorOpen) {
      const editor = document.createElement('form');
      editor.className = 'rp-endpoint-editor';
      editor.setAttribute('aria-label', 'Send endpoints');
      editor.noValidate = true;

      for (const t of ANALYSIS_TARGETS) {
        const label = document.createElement('label');
        label.className = 'rp-endpoint-row';
        const caption = document.createElement('span');
        caption.textContent = t.label;
        const input = document.createElement('input');
        input.type = 'url';
        input.className = 'rp-name-input rp-endpoint-input';
        input.dataset.focusKey = `endpoint-${t.id}`;
        input.value = endpointDrafts[t.id];
        input.placeholder = t.defaultEndpoint;
        input.spellcheck = false;
        input.addEventListener('input', () => {
          endpointDrafts = { ...endpointDrafts, [t.id]: input.value };
        });
        label.append(caption, input);
        editor.appendChild(label);
      }

      const tokenLabel = document.createElement('label');
      tokenLabel.className = 'rp-endpoint-row';
      const tokenCaption = document.createElement('span');
      tokenCaption.textContent = 'Gateway token';
      const tokenInput = document.createElement('input');
      tokenInput.type = 'password';
      tokenInput.className = 'rp-name-input rp-endpoint-input';
      tokenInput.dataset.focusKey = 'gateway-token';
      tokenInput.value = gatewayTokenDraft;
      tokenInput.autocomplete = 'off';
      tokenInput.spellcheck = false;
      tokenInput.addEventListener('input', () => {
        gatewayTokenDraft = tokenInput.value;
      });
      tokenLabel.append(tokenCaption, tokenInput);
      editor.appendChild(tokenLabel);

      if (endpointError) {
        const err = document.createElement('div');
        err.className = 'rp-fader-forbidden-note';
        err.setAttribute('role', 'alert');
        err.textContent = endpointError;
        editor.appendChild(err);
      }

      const note = document.createElement('p');
      note.className = 'rp-endpoint-note';
      note.textContent = 'An http address on this computer (127.0.0.1 or localhost), with no user name, password or query. Saved in this browser only. The gateway token is kept until you close this page, and is never saved.';
      editor.appendChild(note);

      const buttons = document.createElement('div');
      buttons.className = 'rp-endpoint-buttons';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'rp-btn';
      saveBtn.textContent = 'Save';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'rp-btn';
      cancelBtn.textContent = 'Cancel';
      const closeEditor = () => {
        endpointEditorOpen = false;
        endpointError = '';
        render();
        focusByKey('send-caret');
      };
      cancelBtn.addEventListener('click', closeEditor);
      editor.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeEditor();
        }
      });
      editor.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const next = { ...analysisSettings.endpoints };
        for (const t of ANALYSIS_TARGETS) {
          const draft = endpointDrafts[t.id].trim();
          const clean = draft ? normaliseEndpoint(draft) : t.defaultEndpoint;
          if (!clean) {
            endpointError = `${t.label}: "${draft}" is not an http address on this computer.`;
            render();
            focusByKey(`endpoint-${t.id}`);
            return;
          }
          next[t.id] = clean;
        }
        analysisSettings = { ...analysisSettings, endpoints: next };
        saveAnalysisSettings();
        gatewayToken = gatewayTokenDraft.trim();
        statusBannerMessage = 'Send endpoints saved.';
        closeEditor();
      });
      buttons.append(saveBtn, cancelBtn);
      editor.appendChild(buttons);
      out.push(editor);
    }

    return out;
  };

  // Sections the simple view shows (RP-UX-072); the fault section shows its type only
  const SIMPLE_VIEW_SECTIONS: ReadonlySet<SectionId> = new Set<SectionId>([
    'patch',
    'validation_lights',
    'scope',
    'fault',
    'seed',
    'plant_eject',
  ]);

  /** The section a finding points at when the simple view hides its control, else null. */
  const hiddenSectionOf = (f: ValidationFinding): SectionId | null => {
    const pointer = f.location.pointer;
    const sec = f.section ?? (pointer ? pointerToSection(pointer) : null);
    if (!sec) return null;
    if (!SIMPLE_VIEW_SECTIONS.has(sec)) return sec;
    if (sec === 'fault' && pointer && !pointer.startsWith('/fault/type') && !pointer.startsWith('/fault/origin')) return sec;
    return null;
  };

  const setAdvanced = (on: boolean, focusSection?: SectionId): void => {
    advanced = on;
    writeAdvancedPreference(on, options.storage);
    render();
    if (focusSection) {
      const target = rootEl.querySelector<HTMLElement>(`[data-section="${focusSection}"]`);
      if (target) {
        target.tabIndex = -1;
        target.focus();
        target.scrollIntoView?.({ block: 'center' });
      }
    }
  };

  // Main DOM render function
  const render = () => {
    popoverManager.close(false);

    // Keep chassis aria-hidden synced if About modal is currently open
    const modalOpen =
      aboutModal.isOpen() || helpModal.isOpen() || templateModal.isOpen() || previewSummary.isOpen();

    const scenarioFindings = validateScenario(scenario, { enforceUiTraceFloor: false });
    const activeReport = standaloneValidationReport ?? lastPlanted?.validation ?? null;
    const allFindings: ValidationFinding[] = [
      ...scenarioFindings,
      ...(activeReport ? activeReport.findings : []),
    ];

    const findingsForSection = (sec: SectionId): ValidationFinding[] =>
      allFindings.filter((f) => {
        if (f.section) return f.section === sec;
        if (sec === 'validation_lights') return f.severity === 'error';
        return pointerToSection(f.location.pointer) === sec;
      });

    const tpl = mustGetTemplate(scenario.template);
    const minFlowSpans = getMinFlowSpans(tpl, scenario.fault.type);
    const offeredPathLengths = getOfferedPathLengths(tpl, scenario.fault.type);
    const minAgents = getRequiredAgentCount(tpl);
    const listMode = isListViewActive();

    // Re-rendering replaces every control, so remember which one had keyboard focus.
    const focusedEl = document.activeElement as HTMLElement | null;
    const focusedLabel = focusedEl?.dataset.focusKey ?? focusedEl?.getAttribute('aria-label') ?? null;
    const existingChassis = rootEl.querySelector('.rp-chassis');
    if (existingChassis) existingChassis.remove();

    const chassis = document.createElement('div');
    chassis.className = `rp-chassis ${listMode ? 'is-list-view' : 'is-panel-view'}${advanced ? '' : ' is-basic'}`;
    chassis.dataset.layoutMode = listMode ? 'list' : 'panel';
    chassis.dataset.view = advanced ? 'advanced' : 'simple';
    if (modalOpen) {
      chassis.setAttribute('aria-hidden', 'true');
    }

    // -----------------------------------------------------------------------
    // 1. Header Faceplate (Wordmark, About Link, Help)
    // -----------------------------------------------------------------------
    const header = document.createElement('header');
    header.className = 'rp-topbar';

    const brandGroup = document.createElement('div');
    brandGroup.className = 'rp-brand-group';

    const h1 = document.createElement('h1');
    h1.className = 'rp-wordmark';
    h1.textContent = 'ROOTPLANT';

    const tagline = document.createElement('span');
    tagline.className = 'rp-tagline';
    tagline.textContent = 'Causal traces with ground truth attached';

    brandGroup.append(h1, tagline);

    const topRight = document.createElement('div');
    topRight.className = 'rp-topbar-right';

    const headerAboutBtn = document.createElement('button');
    headerAboutBtn.type = 'button';
    headerAboutBtn.className = 'rp-btn rp-header-about-btn';
    headerAboutBtn.textContent = 'About';
    headerAboutBtn.addEventListener('click', () => aboutModal.open(headerAboutBtn));

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'rp-btn rp-header-help-btn';
    helpBtn.setAttribute('aria-label', 'Help');
    helpBtn.textContent = 'Help';
    helpBtn.addEventListener('click', () => helpModal.open(helpBtn));

    // Simple view or full panel (RP-UX-072): display only, the scenario is never changed by it
    const advancedSwitch = createToggleSwitch({
      label: 'Advanced',
      checked: advanced,
      onChange: (on) => setAdvanced(on),
    });
    advancedSwitch.classList.add('rp-advanced-switch');

    // In a host's frame the sound is off until the user switches it on (RP-ARC-008)
    const soundSwitch = embedded
      ? createToggleSwitch({
          label: 'Sound',
          checked: isSoundEnabled(),
          onChange: (on) => {
            setSoundEnabled(on);
            if (on) unlockSound();
          },
        })
      : null;
    if (soundSwitch) topRight.append(soundSwitch);
    topRight.append(advancedSwitch, headerAboutBtn, helpBtn);
    header.append(brandGroup, topRight);

    // -----------------------------------------------------------------------
    // 2. Upper Deck: [PATCH] + [VALIDATION LIGHTS]
    // -----------------------------------------------------------------------
    const main = document.createElement('main');
    main.className = 'rp-main';

    const upperDeck = document.createElement('div');
    upperDeck.className = 'rp-upper-deck';

    // Section 1: Patch
    const patchModule = document.createElement('section');
    patchModule.className = 'rp-module';
    patchModule.dataset.section = 'patch';
    patchModule.appendChild(
      createSectionHeader({
        sectionId: 'patch',
        findings: findingsForSection('patch'),
        popoverManager,
      }),
    );

    const currentScenarioIndustry = getIndustryForScenario(scenario);
    const currentIndObj = ALL_INDUSTRIES.find((i) => i.id === selectedIndustryId);
    if (!currentIndObj || currentIndObj.templateId !== scenario.template) {
      selectedIndustryId = currentScenarioIndustry;
    }

    const patchBody = document.createElement('div');
    patchBody.className = 'rp-patch-body';

    const selectorsRow = document.createElement('div');
    selectorsRow.className = 'rp-patch-selectors';

    // 1. Industry selector (shared taxonomy + Defence & Other)
    const industrySelect = document.createElement('select');
    industrySelect.className = 'rp-select rp-industry-select';
    industrySelect.setAttribute('aria-label', 'Select industry');
    for (const ind of ALL_INDUSTRIES) {
      const opt = document.createElement('option');
      opt.value = ind.id;
      opt.textContent = ind.label;
      if (!customSetup && ind.id === selectedIndustryId) opt.selected = true;
      industrySelect.appendChild(opt);
    }
    const customOption = document.createElement('option');
    customOption.value = 'custom';
    customOption.textContent = 'Custom setup';
    customOption.selected = customSetup;
    // A custom setup needs the controls the simple view hides, so it is offered in Advanced only
    if (advanced || customSetup) industrySelect.appendChild(customOption);
    industrySelect.addEventListener('change', () => {
      if (industrySelect.value === 'custom') {
        customSetup = true;
        render();
        return;
      }
      customSetup = false;
      selectedIndustryId = industrySelect.value as IndustryId;
      const targetIndustry = ALL_INDUSTRIES.find((i) => i.id === selectedIndustryId);
      const industryPresets = getPresetsForIndustry(selectedIndustryId);
      const firstPreset = industryPresets[0];
      if (firstPreset) {
        scenario = structuredClone(firstPreset.scenario);
        safetyCoverOpen = scenario.annotation_mode === 'annotated';
        templateLatched = true;
        lastPlanted = null;
        statusBannerMessage = `Switched industry to "${targetIndustry?.label ?? selectedIndustryId}". Loaded preset "${firstPreset.shortLabel ?? firstPreset.label}".`;
      }
      render();
    });

    // 2. Preset selector (filtered by industry, clean short names)
    const presetSelect = document.createElement('select');
    presetSelect.className = 'rp-select rp-preset-select';
    presetSelect.setAttribute('aria-label', 'Built-in scenario preset');
    const placeholderOpt = document.createElement('option');
    placeholderOpt.value = '';
    placeholderOpt.textContent = 'Select built-in scenario...';
    presetSelect.appendChild(placeholderOpt);

    const relevantPresets = getPresetsForIndustry(selectedIndustryId);
    let matchedPreset = relevantPresets.find((p) => p.scenario.name === scenario.name);
    if (!matchedPreset) {
      matchedPreset = BUILTIN_PATCHES.find((p) => p.scenario.name === scenario.name);
    }

    for (const p of relevantPresets) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.shortLabel ?? p.label;
      if (p.scenario.name === scenario.name) opt.selected = true;
      presetSelect.appendChild(opt);
    }
    presetSelect.addEventListener('change', () => {
      customSetup = false;
      const picked = BUILTIN_PATCHES.find((b) => b.id === presetSelect.value);
      if (picked) {
        scenario = structuredClone(picked.scenario);
        safetyCoverOpen = scenario.annotation_mode === 'annotated';
        templateLatched = true;
        lastPlanted = null;
        statusBannerMessage = `Loaded scenario "${picked.shortLabel ?? picked.label}".`;
        render();
      }
    });

    selectorsRow.append(industrySelect, presetSelect);

    // 3. Scenario Details Card (narrative + technical badges)
    const detailsCard = document.createElement('div');
    detailsCard.className = 'rp-scenario-card';

    const cardHeader = document.createElement('div');
    cardHeader.className = 'rp-scenario-card-header';
    const cardTitle = document.createElement('span');
    cardTitle.className = 'rp-scenario-card-title';
    cardTitle.textContent = matchedPreset ? (matchedPreset.shortLabel ?? matchedPreset.label) : customSetup ? 'Custom setup' : 'Custom Scenario (' + scenario.name + ')';

    const indObj = ALL_INDUSTRIES.find((i) => i.id === selectedIndustryId);
    const cardIndustryTag = document.createElement('span');
    cardIndustryTag.className = 'rp-scenario-card-industry';
    cardIndustryTag.textContent = customSetup && !matchedPreset ? 'CUSTOM' : indObj ? indObj.label.toUpperCase() : scenario.template.toUpperCase();
    cardHeader.append(cardTitle, cardIndustryTag);

    // Lead with the human reason to use this scenario; the technical line sits underneath
    const cardNarrative = document.createElement('p');
    cardNarrative.className = 'rp-scenario-card-narrative';
    cardNarrative.textContent = matchedPreset
      ? matchedPreset.purpose
      : (TEMPLATE_PURPOSE[scenario.template] ??
        `Synthetic OTLP trace scenario based on ${scenario.template.toUpperCase()} with ${scenario.fault.type} planted at ${scenario.fault.origin}.`);


    if (customSetup && !matchedPreset) cardNarrative.textContent = '';
    detailsCard.append(cardHeader, cardNarrative);

    // 4. Action Row (Scenario name + Export/Import/Latch buttons)
    const actionRow = document.createElement('div');
    actionRow.className = 'rp-controls-cluster rp-patch-actions';

    // A labelled field, so it reads as an input and not as a button
    const nameField = document.createElement('div');
    nameField.className = 'rp-name-field';
    const nameLabel = document.createElement('label');
    nameLabel.className = 'rp-control-label';
    nameLabel.htmlFor = 'rp-scenario-name';
    nameLabel.textContent = 'Scenario name';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.id = 'rp-scenario-name';
    nameInput.className = 'rp-name-input';
    nameInput.value = scenario.name;
    nameInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') nameInput.blur();
    });
    const nameHint = document.createElement('div');
    nameHint.className = 'rp-name-hint';
    const nameValid = /^[a-z0-9-]{3,}$/.test(scenario.name);
    nameHint.textContent = nameValid
      ? 'Lowercase letters, numbers and dashes. At least 3 characters. Enter saves.'
      : 'Name the scenario to generate or export it. Lowercase letters, numbers and dashes, at least 3 characters.';
    nameField.append(nameLabel, nameInput, nameHint);

    // Autofocus once, on the first render. Skipped while the About window is open, so it keeps the focus.
    // The live element is looked up because every render replaces the input.
    if (!scenarioNameFocused) {
      scenarioNameFocused = true;
      requestAnimationFrame(() => {
        if (!aboutModal.isOpen()) document.getElementById('rp-scenario-name')?.focus();
      });
    }
    nameInput.addEventListener('change', () => {
      const cleaned = nameInput.value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (cleaned.length >= 3) {
        updateScenarioByUser([{ op: 'replace', path: '/name', value: cleaned }]);
      } else {
        render();
      }
    });

    const exportYamlBtn = document.createElement('button');
    exportYamlBtn.type = 'button';
    exportYamlBtn.className = 'rp-btn';
    exportYamlBtn.textContent = 'Export YAML';
    exportYamlBtn.addEventListener('click', handleExportYaml);
    exportYamlBtn.disabled = !nameValid;

    const importYamlBtn = document.createElement('button');
    importYamlBtn.type = 'button';
    importYamlBtn.className = 'rp-btn';
    importYamlBtn.textContent = 'Import YAML';
    importYamlBtn.addEventListener('click', () => yamlFileInput.click());

    const newScnBtn = document.createElement('button');
    newScnBtn.type = 'button';
    newScnBtn.className = 'rp-btn';
    newScnBtn.textContent = 'New Scenario';
    newScnBtn.addEventListener('click', () => {
      customSetup = true;
      scenario = { ...createDefaultScenario('credit', scenario.seed), name: '' };
      safetyCoverOpen = false;
      templateLatched = true;
      lastPlanted = null;
      statusBannerMessage = 'New scenario. Name it to generate or export it.';
      render();
    });

    // The three buttons stack on the right, apart from the name field, at their own widths
    const actionStack = document.createElement('div');
    actionStack.className = 'rp-patch-action-stack';
    actionStack.append(exportYamlBtn, importYamlBtn, newScnBtn);
    if (advanced) actionRow.append(nameField, actionStack);
    else if (!nameValid) actionRow.append(nameField);
    patchBody.append(selectorsRow, detailsCard);
    if (actionRow.childElementCount > 0) patchBody.append(actionRow);
    patchModule.appendChild(patchBody);

    // Section 2: Validation Lights (L1, L2 + Standalone Validator)
    const valModule = document.createElement('section');
    valModule.className = 'rp-module';
    valModule.dataset.section = 'validation_lights';

    // Quote above the heading: it pushes the whole section down
    const quoteIndex = sessionQuoteIndex();
    const quote = document.createElement('figure');
    quote.className = 'rp-valid-quote';
    const quoteText = document.createElement('blockquote');
    quoteText.textContent = '“' + QUOTES[quoteIndex].text + '”';
    const quoteBy = document.createElement('figcaption');
    quoteBy.textContent = '— ' + QUOTES[quoteIndex].by;
    quote.append(quoteText, quoteBy);
    if (advanced) valModule.appendChild(quote);
    const valHeader = createSectionHeader({
        sectionId: 'validation_lights',
        findings: findingsForSection('validation_lights'),
        popoverManager,
    });

    const valRow = document.createElement('div');
    valRow.className = 'rp-val-lamps';

    const l1State = activeReport
      ? activeReport.l1Status
      : scenarioFindings.some((f) => f.severity === 'error')
        ? 'fail'
        : 'pass';
    const l2State = activeReport
      ? activeReport.l2Status
      : scenarioFindings.some((f) => f.severity === 'error')
        ? 'fail'
        : scenarioFindings.some((f) => f.severity === 'warning')
          ? 'warn'
          : 'pass';

    const makeLamp = (code: string, state: 'pass' | 'warn' | 'fail') => {
      const lamp = document.createElement('span');
      lamp.className = `rp-val-lamp is-${state}`;
      lamp.append(el('span', { className: 'rp-val-bulb', attrs: { 'aria-hidden': 'true' } }), el('span', {}, `${code}: ${state.toUpperCase()}`));
      return lamp;
    };

    const findingsBtn = document.createElement('button');
    findingsBtn.type = 'button';
    findingsBtn.className = 'rp-btn';
    findingsBtn.setAttribute('aria-expanded', showFindingsDrawer ? 'true' : 'false');
    findingsBtn.textContent = `Findings (${allFindings.length})`;
    findingsBtn.addEventListener('click', () => {
      showFindingsDrawer = !showFindingsDrawer;
      render();
    });

    const validateUploadBtn = document.createElement('button');
    validateUploadBtn.type = 'button';
    validateUploadBtn.className = 'rp-btn';
    validateUploadBtn.textContent = 'Update files for validation';
    validateUploadBtn.addEventListener('click', () => bundleFileInput.click());

    valRow.append(makeLamp('L1 OTLP', l1State), makeLamp('L2 COMPAT', l2State), findingsBtn);
    if (advanced) valRow.append(validateUploadBtn);
    // Heading and lamps share one bottom group, so the heading sits with the buttons
    const valFoot = document.createElement('div');
    valFoot.className = 'rp-val-foot';
    valFoot.append(valHeader, valRow);
    valModule.appendChild(valFoot);

    if (showFindingsDrawer) {
      const drawer = document.createElement('div');
      drawer.className = 'rp-findings-drawer';
      if (allFindings.length === 0) {
        drawer.textContent = 'Zero validation findings. Scenario and bundle rules pass.';
      } else {
        for (const f of allFindings) {
          const item = document.createElement('div');
          item.textContent = `[${f.severity.toUpperCase()}] ${f.ruleId} (${f.location.file} ${f.location.pointer}): ${f.message}`;
          // A finding about a control the simple view hides gets a way to it
          const hiddenSection = advanced ? null : hiddenSectionOf(f);
          if (hiddenSection) {
            const showBtn = document.createElement('button');
            showBtn.type = 'button';
            showBtn.className = 'rp-link-btn rp-finding-show-btn';
            showBtn.textContent = 'Show in Advanced';
            showBtn.addEventListener('click', () => setAdvanced(true, hiddenSection));
            item.append(' ', showBtn);
          }
          drawer.appendChild(item);
        }
      }
      valModule.appendChild(drawer);
    }

    upperDeck.append(patchModule, valModule);

    // -----------------------------------------------------------------------
    // 3. Main Instrument Grid
    // -----------------------------------------------------------------------
    const mainGrid = document.createElement('div');
    mainGrid.className = 'rp-main-grid';

    // Section 3: Spans per trace (Dual Fader)
    const spansModule = document.createElement('section');
    spansModule.className = 'rp-module';
    spansModule.dataset.section = 'spans_per_trace';
    spansModule.appendChild(
      createSectionHeader({
        sectionId: 'spans_per_trace',
        findings: findingsForSection('spans_per_trace'),
        popoverManager,
      }),
    );
    const spanRange = tpl.span_range;
    const spansAuto = scenario.spans_per_trace.auto === true;
    spansModule.appendChild(
      createToggleSwitch({
        label: 'Auto',
        checked: spansAuto,
        onChange: (on) => {
          // Auto (RP-SCN-041): on sets min and max to the template range; off keeps the current values
          updateScenarioByUser([
            {
              op: 'replace',
              path: '/spans_per_trace',
              value: on
                ? { min: spanRange.min, max: spanRange.max, auto: true }
                : { min: scenario.spans_per_trace.min, max: scenario.spans_per_trace.max, auto: false },
            },
          ]);
        },
      }),
    );
    spansModule.appendChild(
      createDualFader({
        minVal: scenario.spans_per_trace.min,
        maxVal: scenario.spans_per_trace.max,
        rangeMin: spanRange.min,
        rangeMax: spanRange.max,
        auto: spansAuto,
        templateMinRequired: minFlowSpans,
        onChange: (nextMin, nextMax) => {
          updateScenarioByUser([
            { op: 'replace', path: '/spans_per_trace/min', value: nextMin },
            { op: 'replace', path: '/spans_per_trace/max', value: nextMax },
          ]);
        },
      }),
    );

    // Center Rack: [SCOPE] + 4 Core Modules ([FAULT], [PROPAGATION], [NOISE], [SIZE])
    const centerRack = document.createElement('div');
    centerRack.className = 'rp-center-rack';

    // Section 4: Scope
    const scopeModule = document.createElement('section');
    scopeModule.className = 'rp-module';
    scopeModule.dataset.section = 'scope';
    scopeModule.appendChild(
      createSectionHeader({
        sectionId: 'scope',
        findings: findingsForSection('scope'),
        popoverManager,
      }),
    );
    inspector.update(scenario, lastPlanted?.bundle ?? null);
    scopeModule.appendChild(inspector.element);


    const modulesRow = document.createElement('div');
    modulesRow.className = 'rp-modules-row';

    // Section 5: Fault
    const faultModule = document.createElement('section');
    faultModule.className = 'rp-module';
    faultModule.dataset.section = 'fault';
    faultModule.appendChild(
      createSectionHeader({
        sectionId: 'fault',
        findings: findingsForSection('fault'),
        popoverManager,
      }),
    );
    const faultControls = document.createElement('div');
    faultControls.className = 'rp-controls-cluster';

    faultControls.appendChild(
      createRadioSelector<FaultType>({
        label: 'Fault type',
        options: FAULT_OPTIONS,
        value: scenario.fault.type,
        onChange: (nextType) => {
          const def = tpl.faults[nextType];
          const nextPathLengths = getOfferedPathLengths(tpl, nextType);
          const nextDist = nextPathLengths.includes(scenario.path_length)
            ? scenario.path_length
            : nextPathLengths[0];
          const nextMinReq = getMinFlowSpans(tpl, nextType);
          const ops: JsonPatchOp[] = [
            { op: 'replace', path: '/fault/type', value: nextType },
            { op: 'replace', path: '/fault/origin', value: def.root.origin },
            { op: 'replace', path: '/path_length', value: nextDist },
          ];
          if (scenario.spans_per_trace.max < nextMinReq) {
            ops.push({ op: 'replace', path: '/spans_per_trace/max', value: nextMinReq });
          }
          updateScenarioByUser(ops);
        },
      }),
    );

    const originBadge = document.createElement('div');
    originBadge.className = 'rp-fixed-readout rp-origin-badge';
    originBadge.textContent = `Where it starts: ${scenario.fault.origin}`;
    faultControls.appendChild(originBadge);

    // In a causal world who is affected and how long the chain is are measured by replay (RP-SCN-058), so no control sets them.
    const causalWorld = Boolean(causalModelOf(scenario));
    if (advanced && causalWorld) {
      const measured = document.createElement('span');
      measured.className = 'rp-fixed-readout';
      measured.textContent = 'Who is affected: measured by replay';
      faultControls.appendChild(measured);
    }
    if (advanced && !causalWorld) faultControls.appendChild(
      createRotaryKnob({
        label: 'Blast radius',
        min: 0.01,
        max: 1.0,
        step: 0.05,
        fineStep: 0.01,
        value: scenario.fault.blast_radius,
        formatValue: (v) => `${Math.round(v * 100)}%`,
        onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/fault/blast_radius', value: v }]),
      }),
    );

    const windowMinutes = Math.max(60, Math.round((tryParseIsoDurationMs(scenario.size.window) ?? 43200_000) / 60_000));
    const currentFaultMinutes =
      scenario.fault.at === 'auto'
        ? 0
        : Math.round((tryParseIsoDurationMs(scenario.fault.at) ?? 0) / 60_000);

    if (advanced) faultControls.appendChild(
      createRotaryKnob({
        label: 'Fault onset',
        min: 0,
        max: Math.max(15, windowMinutes - 20),
        step: 15,
        fineStep: 5,
        value: Math.min(Math.max(15, windowMinutes - 20), currentFaultMinutes),
        formatValue: (v) => (v <= 0 ? 'AUTO' : formatDurationHuman(formatMinutesAsIsoDuration(v))),
        onChange: (v) =>
          updateScenarioByUser([
            {
              op: 'replace',
              path: '/fault/at',
              value: v <= 0 ? 'auto' : formatMinutesAsIsoDuration(v),
            },
          ]),
      }),
    );
    faultModule.appendChild(faultControls);

    // Section 6: Propagation
    const propModule = document.createElement('section');
    propModule.className = 'rp-module';
    propModule.dataset.section = 'propagation';
    propModule.appendChild(
      createSectionHeader({
        sectionId: 'propagation',
        findings: findingsForSection('propagation'),
        popoverManager,
      }),
    );
    const propControls = document.createElement('div');
    propControls.className = 'rp-controls-cluster';

    if (causalWorld) {
      const measuredSteps = document.createElement('span');
      measuredSteps.className = 'rp-fixed-readout';
      measuredSteps.textContent = 'Path length: measured by replay';
      propControls.appendChild(measuredSteps);
    } else {
      propControls.appendChild(
        createDetentedSwitch({
          label: 'Path length',
          steps: offeredPathLengths,
          value: scenario.path_length,
          unit: 'hops',
          onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/path_length', value: v }]),
        }),
      );
    }

    const propMinMinutes = Number(((tryParseIsoDurationMs(scenario.propagation_delay.min) ?? 60_000) / 60_000).toFixed(1));
    const propMaxMinutes = Number(((tryParseIsoDurationMs(scenario.propagation_delay.max) ?? 900_000) / 60_000).toFixed(1));

    // Min and max delay sit side by side in one row
    const knobRow = document.createElement('div');
    knobRow.className = 'rp-knob-row';
    propControls.appendChild(knobRow);

    knobRow.appendChild(
      createRotaryKnob({
        label: 'Min hop delay',
        min: 0.5,
        max: 30,
        step: 1,
        fineStep: 0.5,
        value: propMinMinutes,
        formatValue: (v) => `${v}m`,
        onChange: (v) => {
          const nextMinIso = formatMinutesAsIsoDuration(v);
          const ops: JsonPatchOp[] = [{ op: 'replace', path: '/propagation_delay/min', value: nextMinIso }];
          if (v > propMaxMinutes) {
            ops.push({ op: 'replace', path: '/propagation_delay/max', value: nextMinIso });
          }
          updateScenarioByUser(ops);
        },
      }),
    );

    knobRow.appendChild(
      createRotaryKnob({
        label: 'Max hop delay',
        min: 1,
        max: 60,
        step: 5,
        fineStep: 1,
        value: propMaxMinutes,
        formatValue: (v) => `${v}m`,
        onChange: (v) => {
          const nextMaxIso = formatMinutesAsIsoDuration(v);
          const ops: JsonPatchOp[] = [{ op: 'replace', path: '/propagation_delay/max', value: nextMaxIso }];
          if (v < propMinMinutes) {
            ops.push({ op: 'replace', path: '/propagation_delay/min', value: nextMaxIso });
          }
          updateScenarioByUser(ops);
        },
      }),
    );
    propModule.appendChild(propControls);

    // Section 7: Noise
    const noiseModule = document.createElement('section');
    noiseModule.className = 'rp-module';
    noiseModule.dataset.section = 'noise';
    noiseModule.appendChild(
      createSectionHeader({
        sectionId: 'noise',
        findings: findingsForSection('noise'),
        popoverManager,
      }),
    );
    const noiseControls = document.createElement('div');
    noiseControls.className = 'rp-controls-cluster';

    noiseControls.appendChild(
      createRotaryKnob({
        label: 'Benign errors',
        min: 0,
        max: 0.3,
        step: 0.02,
        fineStep: 0.005,
        value: scenario.noise.benign_errors,
        formatValue: (v) => `${(v * 100).toFixed(1)}%`,
        onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/noise/benign_errors', value: v }]),
      }),
    );

    noiseControls.appendChild(
      createDetentedSwitch({
        label: 'Active decoys',
        steps: [0, 1, 2, 3, 4],
        value: scenario.noise.decoys,
        onChange: (v) => {
          const pickedIds = tpl.decoys.slice(0, v).map((d) => d.id);
          updateScenarioByUser([
            { op: 'replace', path: '/noise/decoys', value: v },
            { op: 'add', path: '/noise/decoy_ids', value: pickedIds },
          ]);
        },
      }),
    );
    noiseModule.appendChild(noiseControls);

    // Section 8: Size
    const sizeModule = document.createElement('section');
    sizeModule.className = 'rp-module';
    sizeModule.dataset.section = 'size';
    sizeModule.appendChild(
      createSectionHeader({
        sectionId: 'size',
        findings: findingsForSection('size'),
        popoverManager,
      }),
    );
    const sizeControls = document.createElement('div');
    sizeControls.className = 'rp-controls-cluster';

    sizeControls.appendChild(
      createDetentedSwitch({
        label: 'Active agents',
        steps: [minAgents, minAgents + 1, minAgents + 2],
        value: scenario.size.agents,
        onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/size/agents', value: v }]),
      }),
    );

    sizeControls.appendChild(
      createDetentedSwitch({
        label: 'Max call depth',
        steps: [2, 3, 4],
        value: scenario.max_depth,
        onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/max_depth', value: v }]),
      }),
    );

    sizeControls.appendChild(
      createRotaryKnob({
        label: 'Flow traces',
        min: 50,
        max: 2000,
        step: 50,
        fineStep: 10,
        value: scenario.size.traces,
        formatValue: (v) => `${Math.round(v)}`,
        onChange: (v) =>
          updateScenarioByUser([{ op: 'replace', path: '/size/traces', value: Math.round(v) }]),
      }),
    );

    sizeControls.appendChild(
      createRadioSelector<string>({
        label: 'Time window',
        options: WINDOW_OPTIONS,
        value: WINDOW_OPTIONS.some((w) => w.value === scenario.size.window)
          ? scenario.size.window
          : 'PT12H',
        onChange: (nextWin) => {
          const nextWinMs = tryParseIsoDurationMs(nextWin) ?? 43200_000;
          const curFaultMs =
            scenario.fault.at === 'auto' ? 0 : (tryParseIsoDurationMs(scenario.fault.at) ?? 0);
          const ops: JsonPatchOp[] = [{ op: 'replace', path: '/size/window', value: nextWin }];
          if (scenario.fault.at !== 'auto' && curFaultMs >= nextWinMs - 20 * 60_000) {
            ops.push({ op: 'replace', path: '/fault/at', value: 'auto' });
          }
          updateScenarioByUser(ops);
        },
      }),
    );
    sizeModule.appendChild(sizeControls);

    const propNoiseStack = document.createElement('div');
    propNoiseStack.className = 'rp-rack-stack';
    propNoiseStack.append(propModule, noiseModule);

    modulesRow.append(faultModule, propNoiseStack, sizeModule);
    centerRack.append(modulesRow);

    // Right Rack: [MODE]
    const rightRack = document.createElement('div');
    rightRack.className = 'rp-right-rack';

    // Section 10: Mode (Safety Cover + Blind/Annotated Switch, RP-UX-017)
    const modeModule = document.createElement('section');
    modeModule.className = 'rp-module';
    modeModule.dataset.section = 'mode';
    modeModule.appendChild(
      createSectionHeader({
        sectionId: 'mode',
        findings: findingsForSection('mode'),
        popoverManager,
      }),
    );
    modeModule.appendChild(
      createSafetyCoverModeSwitch({
        mode: scenario.annotation_mode,
        coverOpen: safetyCoverOpen,
        onToggleCover: (open) => {
          safetyCoverOpen = open;
          render();
        },
        onChangeMode: (nextMode) => {
          updateScenarioByUser([{ op: 'replace', path: '/annotation_mode', value: nextMode }]);
        },
      }),
    );

    rightRack.append(modeModule);
    // The timeline takes the top row across all columns; spans and the knob cards sit below it
    if (advanced) mainGrid.append(scopeModule, spansModule, centerRack, rightRack);

    // -----------------------------------------------------------------------
    // 4. Bottom Strip: [TEMPLATE] [SEED] [SIGNALS] [ORDINANCE PROFILE] [PLANT / EJECT]
    // -----------------------------------------------------------------------
    const bottomStrip = document.createElement('div');
    bottomStrip.className = 'rp-bottom-strip';

    // Section 11: Template Cartridge + Sealed Locked Fields Plate (RP-UX-013, RP-UX-016)
    const templateModule = document.createElement('section');
    templateModule.className = 'rp-module';
    templateModule.dataset.section = 'template';
    templateModule.appendChild(
      createSectionHeader({
        sectionId: 'template',
        findings: findingsForSection('template'),
        popoverManager,
      }),
    );

    if (templateLatched) {
      const slot = document.createElement('div');
      slot.className = 'rp-cartridge-slot';
      const primaryIndustry: Record<string, string> = { credit: 'banking', logistics: 'logistics', healthcare: 'healthcare' };
      const industryName: Record<string, string> = { credit: 'Banking', logistics: 'Logistics', healthcare: 'Healthcare' };
      const sharedTemplate = selectedIndustryId !== primaryIndustry[scenario.template];
      slot.textContent = sharedTemplate && currentIndObj
        ? `${currentIndObj.label} · ${scenario.template} template`
        : `${industryName[scenario.template] ?? scenario.template} · ${tpl.name}`;
      templateModule.appendChild(slot);
      const templatePurpose = sharedTemplate && currentIndObj
        ? `Uses the "${scenario.template}" pipeline template (${tpl.name.toLowerCase()}) with ${currentIndObj.label} risk metadata.`
        : TEMPLATE_PURPOSE[scenario.template];
      if (templatePurpose) {
        const purposeText = document.createElement('p');
        purposeText.className = 'rp-cartridge-purpose';
        purposeText.textContent = templatePurpose;
        templateModule.appendChild(purposeText);
      }
    } else {
      const tplSelect = document.createElement('select');
      tplSelect.className = 'rp-select rp-template-select';
      tplSelect.setAttribute('aria-label', 'Select industry template cartridge');
      for (const slot of ALL_TEMPLATE_SLOTS) {
        const opt = document.createElement('option');
        opt.value = slot.id;
        opt.disabled = !slot.installed;
        opt.selected = slot.id === scenario.template;
        opt.textContent = slot.label;
        tplSelect.appendChild(opt);
      }
      tplSelect.addEventListener('change', () => {
        const nextId = tplSelect.value as TemplateId;
        scenario = createDefaultScenario(nextId, scenario.seed);
        lastPlanted = null;
        render();
      });
      templateModule.appendChild(tplSelect);
    }

    const templateBtn = document.createElement('button');
    templateBtn.type = 'button';
    templateBtn.className = 'rp-btn rp-template-btn';
    templateBtn.textContent = 'Read the template';
    templateBtn.setAttribute('aria-label', 'Read the template of this scenario');
    templateBtn.addEventListener('click', () => templateModal.open(scenario.template, templateBtn));
    templateModule.appendChild(templateBtn);

    const semconvWrap = document.createElement('div');
    semconvWrap.className = 'rp-semconv-wrap';
    semconvWrap.appendChild(
      createRadioSelector<SemconvVersion>({
        label: 'OTel GenAI semconv',
        options: [
          { value: '1.37.0', label: '1.37.0' },
          { value: '1.40.0', label: '1.40.0' },
        ],
        value: scenario.semconv_version,
        onChange: (v) => updateScenarioByUser([{ op: 'replace', path: '/semconv_version', value: v }]),
      }),
    );
    templateModule.appendChild(semconvWrap);

    const sealedPlate = document.createElement('div');
    sealedPlate.className = 'rp-sealed-plate';
    sealedPlate.setAttribute('aria-label', 'Sealed structural constants');
    sealedPlate.append(
      el('div', { className: 'rp-sealed-plate-title' }, el('span', {}, '⊕ SEALED SPEC LOCK'), el('span', {}, '⊕')),
      el('div', {}, `SCHEMA ${scenario.schema_version} · RISK ${scenario.risk_class.toUpperCase()}`),
    );
    templateModule.appendChild(sealedPlate);

    const latchBtn = document.createElement('button');
    latchBtn.type = 'button';
    latchBtn.className = 'rp-btn rp-template-latch';
    latchBtn.textContent = templateLatched ? 'Unlock template' : 'Lock template';
    latchBtn.addEventListener('click', () => {
      templateLatched = !templateLatched;
      render();
    });
    templateModule.appendChild(latchBtn);

    // Section 12: Seed LCD + Dice Button (RP-UX-014)
    const seedModule = document.createElement('section');
    seedModule.className = 'rp-module';
    seedModule.dataset.section = 'seed';
    seedModule.appendChild(
      createSectionHeader({
        sectionId: 'seed',
        findings: findingsForSection('seed'),
        popoverManager,
      }),
    );

    const lcdBox = document.createElement('div');
    lcdBox.className = 'rp-lcd-box';

    const seedInput = document.createElement('input');
    seedInput.type = 'number';
    seedInput.className = 'rp-lcd-input';
    seedInput.setAttribute('aria-label', 'Scenario PRNG seed');
    seedInput.min = '1';
    seedInput.max = String(Number.MAX_SAFE_INTEGER);
    seedInput.value = String(scenario.seed);
    seedInput.addEventListener('change', () => {
      const parsed = Math.floor(Number(seedInput.value));
      if (Number.isSafeInteger(parsed) && parsed >= 1) {
        updateScenarioByUser([{ op: 'replace', path: '/seed', value: parsed }]);
      } else {
        render();
      }
    });

    // Full-width button under the seed display; its visible text is its accessible name
    const diceBtn = document.createElement('button');
    diceBtn.type = 'button';
    diceBtn.className = 'rp-btn rp-seed-roll';
    diceBtn.textContent = 'GENERATE RANDOM SEED';
    diceBtn.addEventListener('click', () => {
      const nextSeed = ((scenario.seed * 1664525 + 1013904223) >>> 0) || 4217;
      updateScenarioByUser([{ op: 'replace', path: '/seed', value: nextSeed }]);
    });

    lcdBox.append(seedInput);
    seedModule.append(lcdBox, diceBtn);

    // Section 13: Signals (Traces locked ON, Logs & Metrics toggles, RP-UX-015, RP-SCN-020)
    const signalsModule = document.createElement('section');
    signalsModule.className = 'rp-module';
    signalsModule.dataset.section = 'signals';
    signalsModule.appendChild(
      createSectionHeader({
        sectionId: 'signals',
        findings: findingsForSection('signals'),
        popoverManager,
      }),
    );

    const sigStack = document.createElement('div');
    sigStack.className = 'rp-signal-stack';

    sigStack.appendChild(
      createToggleSwitch({
        label: 'Traces',
        checked: true,
        disabled: true,
        onText: 'ALWAYS ON',
        onChange: () => {},
      }),
    );

    const toggleSignal = (sig: 'logs' | 'metrics', enabled: boolean) => {
      const set = new Set(scenario.signals);
      set.add('traces');
      if (enabled) set.add(sig);
      else set.delete(sig);
      updateScenarioByUser([{ op: 'replace', path: '/signals', value: Array.from(set) }]);
    };

    sigStack.appendChild(
      createToggleSwitch({
        label: 'Logs',
        checked: scenario.signals.includes('logs'),
        onChange: (on) => toggleSignal('logs', on),
      }),
    );
    sigStack.appendChild(
      createToggleSwitch({
        label: 'Metrics',
        checked: scenario.signals.includes('metrics'),
        onChange: (on) => toggleSignal('metrics', on),
      }),
    );
    signalsModule.appendChild(sigStack);

    // Section 14: Models (Fictional Model Mix, RP-UX-015, RP-SCN-005)
    const modelsModule = document.createElement('section');
    modelsModule.className = 'rp-module';
    modelsModule.dataset.section = 'models';
    modelsModule.appendChild(
      createSectionHeader({
        sectionId: 'models',
        findings: findingsForSection('models'),
        popoverManager,
      }),
    );

    const primaryModel = scenario.models[0];
    const secondaryModel = scenario.models[1];
    if (primaryModel && secondaryModel) {
      modelsModule.appendChild(
        createRotaryKnob({
          label: `${primaryModel.id} share`,
          min: 0.1,
          max: 0.95,
          step: 0.05,
          fineStep: 0.01,
          value: primaryModel.weight,
          formatValue: (v) =>
            `${primaryModel.id} ${Math.round(v * 100)}% / ${secondaryModel.id} ${Math.round((1 - v) * 100)}%`,
          onChange: (w1) => {
            const w2 = Number((1 - w1).toFixed(3));
            const nextModels = [
              { ...primaryModel, weight: Number(w1.toFixed(3)) },
              { ...secondaryModel, weight: w2 },
            ];
            updateScenarioByUser([{ op: 'replace', path: '/models', value: nextModels }]);
          },
        }),
      );
    }

    // Section 15: Profile Switch (RP-UX-018)
    const ordinanceModule = document.createElement('section');
    ordinanceModule.className = 'rp-module';
    ordinanceModule.dataset.section = 'ordinance_profile';
    ordinanceModule.appendChild(
      createSectionHeader({
        sectionId: 'ordinance_profile',
        findings: findingsForSection('ordinance_profile'),
        popoverManager,
      }),
    );
    ordinanceModule.appendChild(
      createToggleSwitch({
        label: 'Ordinance profile',
        checked: scenario.ordinance_profile,
        onChange: (on) => updateScenarioByUser([{ op: 'replace', path: '/ordinance_profile', value: on }]),
      }),
    );
    // The causal world (RP-SCN-058): on by default; Advanced can switch to the legacy generation, which the scenario file then names
    if (advanced) ordinanceModule.appendChild(
      createToggleSwitch({
        label: 'Causal world',
        checked: scenario.generation !== 'legacy',
        onChange: (on) =>
          updateScenarioByUser(
            on ? [{ op: 'remove', path: '/generation' }] : [{ op: 'add', path: '/generation', value: 'legacy' }],
          ),
      }),
    );
    // Real-world noise (specs/realism-spec.md, RP-SCN-060): one switch with a preset; the scenario file holds the shares
    ordinanceModule.appendChild(
      createToggleSwitch({
        label: 'Real-world noise',
        checked: Boolean(scenario.realism),
        onChange: (on) =>
          updateScenarioByUser(
            on ? [{ op: 'add', path: '/realism', value: { ...REALISM_PRESET } }] : [{ op: 'remove', path: '/realism' }],
          ),
      }),
    );

    // Section 16: Plant / Eject (RP-UX-022)
    const plantModule = document.createElement('section');
    plantModule.className = 'rp-module';
    plantModule.dataset.section = 'plant_eject';
    plantModule.appendChild(
      createSectionHeader({
        sectionId: 'plant_eject',
        findings: findingsForSection('plant_eject'),
        popoverManager,
      }),
    );

    const plantStack = document.createElement('div');
    plantStack.className = 'rp-plant-stack';

    if (advanced) plantStack.appendChild(
      createToggleSwitch({
        label: 'Counterfactual twin',
        checked: includeTwin,
        onChange: (on) => {
          includeTwin = on;
          lastPlanted = null;
          render();
        },
      }),
    );

    const actionButtons = document.createElement('div');

    const plantBtn = document.createElement('button');
    plantBtn.type = 'button';
    plantBtn.className = 'rp-btn-primary rp-btn-go';
    // Once a dataset is generated, Generate is off until the scenario changes (lastPlanted is cleared then)
    plantBtn.disabled =
      isPlanting || !!lastPlanted || !nameValid || scenarioFindings.some((f) => f.severity === 'error');
    // The label never changes, so the button keeps its width; while busy a spinner shows in its place (RP-UX-070)
    plantBtn.textContent = 'Generate dataset';
    plantBtn.classList.toggle('is-busy', isPlanting);
    plantBtn.setAttribute('aria-busy', String(isPlanting));
    plantBtn.addEventListener('click', () => {
      void handlePlant();
    });

    const ejectBtn = document.createElement('button');
    ejectBtn.type = 'button';
    ejectBtn.className = 'rp-btn-eject rp-btn-go';
    ejectBtn.disabled = !lastPlanted || !lastPlanted.validation.valid;
    ejectBtn.textContent = 'Download dataset';
    ejectBtn.addEventListener('click', handleEject);

    actionButtons.classList.add('rp-action-grid');
    actionButtons.append(plantBtn, ejectBtn);
    plantStack.appendChild(actionButtons);

    // Which trace formats Download writes besides OTLP (RP-UX-074)
    const formatRow = document.createElement('label');
    formatRow.className = 'rp-format-row';
    const formatText = document.createElement('span');
    formatText.className = 'rp-format-label';
    formatText.textContent = 'Trace format';
    const formatSelect = document.createElement('select');
    formatSelect.className = 'rp-select rp-format-select';
    const formatChoices: ReadonlyArray<{ value: ExportChoice; label: string }> = [
      { value: 'otlp', label: 'OTLP only' },
      ...TRACE_FORMATS.map((t) => ({ value: t.id as ExportChoice, label: t.label })),
      { value: 'all', label: 'All formats' },
    ];
    for (const c of formatChoices) {
      const opt = document.createElement('option');
      opt.value = c.value;
      opt.textContent = c.label;
      opt.selected = c.value === exportChoice;
      formatSelect.appendChild(opt);
    }
    formatSelect.title = 'The OTLP files are always in the zip. A chosen format is added in exports/, with the same trace and span ids.';
    formatSelect.addEventListener('change', () => {
      exportChoice = formatSelect.value as ExportChoice;
      render();
    });
    formatRow.append(formatText, formatSelect);
    plantStack.appendChild(formatRow);

    // Summary of the download's contents, opened before anything is downloaded or exported
    const summaryBtn = document.createElement('button');
    summaryBtn.type = 'button';
    summaryBtn.className = 'rp-btn rp-summary-btn';
    summaryBtn.textContent = 'Preview Summary';
    summaryBtn.disabled = !lastPlanted;
    summaryBtn.title = lastPlanted ? 'Read-only summary of what the download contains' : 'Generate a dataset first';
    summaryBtn.addEventListener('click', () => previewSummary.open(lastPlanted?.bundle ?? null, summaryBtn));
    plantStack.appendChild(summaryBtn);


    const testsBtn = document.createElement('button');
    testsBtn.type = 'button';
    testsBtn.className = 'rp-btn rp-summary-btn';
    testsBtn.textContent = 'Generate Tests';
    testsBtn.disabled = isGeneratingTests || isPlanting || !nameValid;
    testsBtn.setAttribute('aria-busy', String(isGeneratingTests));
    testsBtn.title = 'Saves a zip with datasets, negative controls, checks, baselines and expectations for judging an analysis engine';
    testsBtn.addEventListener('click', () => {
      void handleGenerateTests();
    });
    if (advanced) plantStack.appendChild(testsBtn);

    plantStack.append(...buildSendControl(), ...buildHostControl());

    if (statusBannerMessage) {
      const statusNote = document.createElement('div');
      statusNote.className = 'rp-fader-forbidden-note';
      statusNote.setAttribute('role', 'status');
      statusNote.textContent = statusBannerMessage;
      plantStack.appendChild(statusNote);
    }

    plantModule.appendChild(plantStack);

    // Signals and profile specifics are small, so they share one column
    const signalsStack = document.createElement('div');
    signalsStack.className = 'rp-bottom-stack';
    signalsStack.append(signalsModule, ordinanceModule);
    if (advanced) {
      bottomStrip.append(templateModule, seedModule, signalsStack, plantModule);
      // Telemetry models has a knob, so it sits with the other knob cards at the top right
      rightRack.prepend(modelsModule);
      main.append(upperDeck, mainGrid, bottomStrip);
    } else {
      // Simple view (RP-UX-072): the scope on the left; fault type, seed and the dataset actions on the right
      const basicStack = document.createElement('div');
      basicStack.className = 'rp-basic-stack';
      basicStack.append(faultModule, seedModule, plantModule);
      mainGrid.append(scopeModule, basicStack);
      main.append(upperDeck, mainGrid);
    }

    // -----------------------------------------------------------------------
    // 5. Footer Attribution & Secondary About Link (RP-UX-001, RP-UX-053)
    // -----------------------------------------------------------------------
    const footer = document.createElement('footer');
    footer.className = 'rp-footer';

    const attrSpan = document.createElement('span');
    attrSpan.textContent = `Rootplant ${displayVersion()} · Browser-local OTLP generator & validator`;

    const footerLinks = document.createElement('span');
    footerLinks.className = 'rp-footer-links';

    const githubLink = document.createElement('a');
    githubLink.className = 'rp-link-btn';
    githubLink.href = 'https://github.com/otrobonita/rootlab';
    githubLink.target = '_blank';
    githubLink.rel = 'noopener noreferrer';
    githubLink.textContent = 'Visit Rootplant at GitHub';

    const footerAboutBtn = document.createElement('button');
    footerAboutBtn.type = 'button';
    footerAboutBtn.className = 'rp-link-btn rp-footer-about-btn';
    footerAboutBtn.textContent = 'About Rootplant';
    footerAboutBtn.addEventListener('click', () => aboutModal.open(footerAboutBtn));

    footerLinks.append(githubLink, footerAboutBtn);
    footer.append(attrSpan, footerLinks);

    chassis.append(header, main, footer, yamlFileInput, bundleFileInput);
    rootEl.prepend(chassis);

    if (focusedLabel) {
      const restored = Array.from(container.querySelectorAll<HTMLElement>('[data-focus-key], [aria-label]')).find(
        (el) => (el.dataset.focusKey ?? el.getAttribute('aria-label')) === focusedLabel,
      );
      restored?.focus();
    }
  };

  // Responsive listener: re-render so the layout follows the window width (RP-UX-043)
  const onResize = () => {
    render();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onResize);
  }

  // Initial render
  render();

  // In a host's frame: announce Rootplant, and show Analyse in Ordinance once the host says that it takes datasets
  if (embedded) {
    hostLink = connectHost(window, ROOTPLANT_VERSION, () => {
      hostCanAnalyse = true;
      render();
    });
  }

  // RP-UX-050: Show About on startup unless the user chose "Don't show", and at most once per browser session.
  // In a host's frame the panel opens at once (RP-ARC-008 e): the host has its own page around it, and About stays in the header.
  if (!embedded && !readAboutHiddenPreference(options.storage) && !readAboutShownThisSession()) {
    markAboutShownThisSession();
    aboutModal.open(null);
  }

  return {
    getScenario: () => structuredClone(scenario),
    getLastPlanted: () => lastPlanted,
    setViewportWidth: (widthPx: number) => {
      options.viewportWidthOverride = widthPx;
      render();
    },
    openAboutModal: () => aboutModal.open(null),
    dispose: () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onResize);
      }
      hostLink?.dispose();
      if (embedded) setSoundEnabled(true);
      popoverManager.dispose();
      aboutModal.dispose();
      helpModal.dispose();
      templateModal.dispose();
      previewSummary.dispose();
      inspector.dispose();
      workerClient.dispose();
      container.replaceChildren();
    },
  };
}

/**
 * Custom Element wrapper `<rootplant-panel>` for zero-coupling embedding (RP-ARC-005).
 */
export class RootplantPanelElement extends HTMLElement {
  private instance: RootplantAppInstance | null = null;

  connectedCallback(): void {
    if (!this.instance) {
      this.instance = mountRootplant(this);
    }
  }

  disconnectedCallback(): void {
    this.instance?.dispose();
    this.instance = null;
  }
}

export function registerRootplantElement(tagName = 'rootplant-panel'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, RootplantPanelElement);
  }
}

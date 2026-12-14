/**
 * Pure session state for an open bundle in Rootgarden (RG-001, RG-005, RG-010, RG-014, RG-015).
 *
 * Keeps `groundTruth` sealed inside the session (normally inside the Web Worker) until `setKeyVisible(true)` is called,
 * so `openBundle` never returns a single field of `ground-truth.json` (RG-ACC-001).
 */

import { parseToolAnswer } from './answer.ts';
import { BROWSER_LIMITS, CheckError, checkBundle, type ArchiveLimits } from './archive.ts';
import { buildFileOverview } from './overview.ts';
import { parseTracesOtlp } from './traces.ts';
import type { BundleViewData, GroundTruth, PublicBundleMeta, ToolAnswer } from './types.ts';

export class BundleSession {
  private bundleId: string | null = null;
  private groundTruth: GroundTruth | null = null;
  private keyVisible = false;
  private readonly limits: ArchiveLimits;

  constructor(limits: ArchiveLimits = BROWSER_LIMITS) {
    this.limits = limits;
  }

  openBundle(fileName: string, bytes: Uint8Array): BundleViewData {
    const checked = checkBundle(fileName, bytes, this.limits);
    const traces = parseTracesOtlp(checked.files.get('traces.otlp.json')!);
    const overview = buildFileOverview(checked);

    let flowCount = 0;
    let sharedRunCount = 0;
    let spanCount = 0;
    for (const t of traces) {
      if (t.kind === 'shared') sharedRunCount++;
      else flowCount++;
      spanCount += t.spanCount;
    }

    const m = checked.manifest;
    const meta: PublicBundleMeta = {
      archiveBytes: checked.archiveBytes,
      bundleId: checked.bundleId,
      manifestVersion: typeof m.manifest_version === 'string' ? m.manifest_version : 'unknown',
      generatorVersion:
        typeof m.rootplant_version === 'string'
          ? m.rootplant_version
          : typeof m.generator_version === 'string'
            ? m.generator_version
            : 'unknown',
      template: typeof m.template === 'string' ? m.template : 'unknown',
      organization: typeof m.organization === 'string' ? m.organization : '',
      seed: typeof m.seed === 'number' ? m.seed : null,
      semconvVersion: typeof m.semconv_version === 'string' ? m.semconv_version : '',
      annotationMode: typeof m.annotation_mode === 'string' ? m.annotation_mode : 'blind',
      generatedAt: typeof m.generated_at === 'string' ? m.generated_at : '',
      manifestSha256: checked.manifestSha256,
      flowCount,
      sharedRunCount,
      spanCount,
    };

    this.bundleId = checked.bundleId;
    this.groundTruth = checked.groundTruth;
    this.keyVisible = false;

    return { meta, overview, traces };
  }

  setKeyVisible(visible: boolean): { visible: boolean; groundTruth: GroundTruth | null } {
    if (!this.bundleId || !this.groundTruth) {
      throw new CheckError('invalid_bundle', 'open a bundle first');
    }
    this.keyVisible = Boolean(visible);
    return {
      visible: this.keyVisible,
      groundTruth: this.keyVisible ? this.groundTruth : null,
    };
  }

  openAnswer(bytes: Uint8Array): ToolAnswer {
    if (!this.bundleId) {
      throw new CheckError('invalid_answer', 'open a bundle before loading an answer');
    }
    return parseToolAnswer(bytes, this.bundleId);
  }
}

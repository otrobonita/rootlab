/**
 * Pure session state for an open bundle in Rootgarden (RG-001, RG-005, RG-010, RG-014, RG-015).
 *
 * Uses Rootproof's archive reader and manifest checker unchanged (`RG-001`), then validates required bundle files and
 * keeps `groundTruth` sealed inside the session until `setKeyVisible(true)` is called (`RG-ACC-001`).
 */

import { BROWSER_LIMITS, CheckError, checkBundle, type ArchiveLimits } from '../../../rootproof/src/core/archive.ts';
import { nameSet, nameSets, rankAnswer } from '../../../rootproof/src/core/name-sets.ts';
import type { GroundTruth as ScoringKey } from '../../../rootproof/src/core/types.ts';
import validateGroundTruth from '../generated/ground-truth-schema.validate.js';
import { parseToolAnswer } from './answer.ts';
import { buildFileOverview } from './overview.ts';
import { parseTracesOtlp } from './traces.ts';
import type { AnswerReading, BundleViewData, GroundTruth, Manifest, PublicBundleMeta, ToolAnswer } from './types.ts';
import { decodeUtf8NoBom, GardenError } from './utf8.ts';

const REQUIRED_BUNDLE_FILES = ['manifest.json', 'traces.otlp.json', 'ground-truth.json', 'scenario.yaml'] as const;

export class BundleSession {
  private bundleId: string | null = null;
  private groundTruth: GroundTruth | null = null;
  private keyVisible = false;
  private answer: ToolAnswer | null = null;
  private readonly limits: ArchiveLimits;

  constructor(limits: ArchiveLimits = BROWSER_LIMITS) {
    this.limits = limits;
  }

  openBundle(fileName: string, bytes: Uint8Array): BundleViewData {
    const checked = checkBundle(fileName, bytes, this.limits);
    for (const requiredName of REQUIRED_BUNDLE_FILES) {
      if (!checked.files.has(requiredName)) {
        throw new CheckError('invalid_bundle', `required bundle file ${requiredName} is missing`, fileName);
      }
    }

    decodeUtf8NoBom(checked.files.get('manifest.json')!, 'manifest.json');
    decodeUtf8NoBom(checked.files.get('scenario.yaml')!, 'scenario.yaml');

    const gtText = decodeUtf8NoBom(checked.files.get('ground-truth.json')!, 'ground-truth.json');
    let parsedGt: unknown;
    try {
      parsedGt = JSON.parse(gtText);
    } catch {
      throw new CheckError('invalid_bundle', 'ground-truth.json is not valid JSON', fileName);
    }
    if (!validateGroundTruth(parsedGt)) {
      const first = validateGroundTruth.errors?.[0];
      const where = first?.instancePath ? ` at ${first.instancePath}` : '';
      const detail = first?.message ? `: ${first.message}` : '';
      throw new CheckError('invalid_bundle', `ground-truth.json failed schema check${where}${detail}`, fileName);
    }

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

    const m = checked.manifest as Manifest;
    const meta: PublicBundleMeta = {
      archiveBytes: bytes.length,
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
    this.groundTruth = parsedGt as GroundTruth;
    this.keyVisible = false;
    this.answer = null;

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
      throw new GardenError('invalid_answer', 'open a bundle before loading an answer');
    }
    this.answer = parseToolAnswer(bytes, this.bundleId);
    return this.answer;
  }

  clearAnswer(): void {
    this.answer = null;
  }

  /**
   * The open answer read against the key, by the code Rootproof scores with, so that Rootgarden and a scorecard never
   * disagree (RG-015). It is null while the key is hidden: a class of a suspect is a part of the key.
   */
  readAnswer(): AnswerReading | null {
    if (!this.keyVisible || !this.groundTruth || !this.answer) return null;
    const key = this.groundTruth as unknown as ScoringKey;
    const answer = this.answer;
    const suspects = answer.status === 'found' ? answer.suspects : [];
    if (key.root_cause === null || key.inert === true) {
      return {
        classes: suspects.map(() => 'false_alarm'),
        rank: null,
        service_rank: null,
        first_suspect: null,
        false_alarm: answer.status === 'found' && suspects.length > 0,
      };
    }
    const sets = nameSets(key);
    const ranked = rankAnswer(sets, { status: answer.status, suspects: answer.suspects.map((s) => ({ component: s.component })) });
    return {
      classes: suspects.map((s) => nameSet(sets, s.component)),
      rank: ranked.rank,
      service_rank: ranked.service_rank,
      first_suspect: ranked.first_suspect,
      false_alarm: null,
    };
  }
}

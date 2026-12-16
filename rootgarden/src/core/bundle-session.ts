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
import type { CaseSet } from './case-set.ts';
import { buildFileOverview } from './overview.ts';
import type { AttributeFacet, TraceQuery } from './query.ts';
import { TraceIndex } from './trace-index.ts';
import { collectTraces, TraceCollector } from './traces.ts';
import type { AnswerReading, BlindHead, BundleHead, BundleViewData, GroundTruth, LooseHead, Manifest, PublicBundleMeta, ToolAnswer, TraceRecord } from './types.ts';
import { decodeUtf8NoBom, GardenError } from './utf8.ts';

const REQUIRED_BUNDLE_FILES = ['manifest.json', 'traces.otlp.json', 'ground-truth.json', 'scenario.yaml'] as const;

export class BundleSession {
  private bundleId: string | null = null;
  private groundTruth: GroundTruth | null = null;
  private keyVisible = false;
  private answer: ToolAnswer | null = null;
  /** A loose file is open, so there is no key to show and nothing to answer (RG-003). */
  private loose = false;
  /** The index of the open file, which holds its traces. */
  private index: TraceIndex | null = null;
  /** The folder that is open, if one is. A file opened by itself closes it. */
  set: CaseSet | null = null;
  private readonly limits: ArchiveLimits;

  constructor(limits: ArchiveLimits = BROWSER_LIMITS) {
    this.limits = limits;
  }

  /** Refuses an archive over the limit by its size alone, before a byte of it is read (RG-001). */
  checkArchiveSize(fileName: string, size: number): void {
    const max = this.limits.maxArchiveBytes;
    if (size > max) throw new CheckError('invalid_archive', `the archive is ${size} bytes, more than ${max}`, fileName);
  }

  /** A whole bundle at once. */
  openBundle(fileName: string, bytes: Uint8Array): BundleViewData {
    const { head, index } = this.readBundle(fileName, bytes);
    index.build();
    return { ...head, traces: index.rows(0, index.length).map((row) => index.trace(row.traceId)!) };
  }

  /**
   * Opens a bundle and leaves its index to build, so that the rows can go out first. Every file has matched
   * `manifest.json` before this returns: no trace of a bundle that fails a check is ever given (RG-001). `expected` is the
   * bundle that the file has to be, when a folder says so.
   */
  readBundle(fileName: string, bytes: Uint8Array, expected: string | null = null): { head: BundleHead; index: TraceIndex } {
    const checked = checkBundle(fileName, bytes, this.limits);
    if (expected !== null && checked.bundleId !== expected) {
      throw new GardenError('invalid_folder', `the file holds bundle ${checked.bundleId}, and not ${expected} as its name or the scorecard says`);
    }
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

    const traces = collectTraces(checked.files.get('traces.otlp.json')!);
    const overview = buildFileOverview(checked);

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
      flowCount: traces.flowCount,
      sharedRunCount: traces.sharedRunCount,
      spanCount: traces.spanCount,
    };

    this.bundleId = checked.bundleId;
    this.groundTruth = parsedGt as GroundTruth;
    this.keyVisible = false;
    this.answer = null;
    this.loose = false;

    return { head: { sealed: true, meta, overview }, index: (this.index = new TraceIndex(traces)) };
  }

  /**
   * Opens a loose file of traces from a stream: each line is parsed as it comes and the file is never held as a whole
   * (RG-002, RG-004). It may be as large as the files of a bundle may be together, counted while it is read.
   */
  async openTraces(
    fileName: string,
    chunks: AsyncIterable<Uint8Array>,
    onRead: (bytesRead: number) => void = () => {},
    blind: BlindHead['blind'] | null = null,
  ): Promise<{ head: LooseHead | BlindHead; index: TraceIndex }> {
    const refuse = (why: string) => new GardenError('invalid_traces', why);
    const collector = new TraceCollector({ label: 'the traces file', refuse });
    const max = this.limits.maxInflatedBytes;
    let fileBytes = 0;
    for await (const chunk of chunks) {
      fileBytes += chunk.length;
      if (fileBytes > max) throw refuse(`the traces file is more than ${max} bytes`);
      collector.push(chunk);
      onRead(fileBytes);
    }
    const traces = collector.finish();
    if (collector.nothingFound) throw refuse(collector.nothingFound);

    // an answer to a blind case can be looked at, and there is no key to read it against
    this.bundleId = blind?.bundleId ?? null;
    this.groundTruth = null;
    this.keyVisible = false;
    this.answer = null;
    this.loose = true;

    const { flowCount, sharedRunCount, spanCount } = traces;
    const meta = { fileName, fileBytes, flowCount, sharedRunCount, spanCount };
    return { head: blind ? { sealed: false, blind, meta } : { sealed: false, meta }, index: (this.index = new TraceIndex(traces)) };
  }

  private get openIndex(): TraceIndex {
    if (!this.index) throw new GardenError('invalid_query', 'open a file before filtering its traces');
    return this.index;
  }

  /** One trace of the open file with its spans. */
  trace(traceId: string): TraceRecord {
    const trace = this.openIndex.trace(traceId);
    if (!trace) throw new GardenError('invalid_query', 'the open file does not hold this trace');
    return trace;
  }

  /** The attributes of the open file that can be filtered on. */
  attributes(): AttributeFacet[] {
    return this.openIndex.facets();
  }

  /** The places in the list of the traces that a query keeps (RG-012). What it asks of the key is refused while it is hidden. */
  query(query: TraceQuery): Uint32Array {
    const key = this.keyVisible ? this.groundTruth : null;
    if (!key && (query.outcome || query.kind === 'affected')) {
      throw new GardenError('invalid_query', 'this filter is a part of the answer key, which is hidden');
    }
    return this.openIndex.match(query, { targetOutcome: key?.target_outcome ?? null, affected: key?.affected_trace_ids ?? [] });
  }

  setKeyVisible(visible: boolean): { visible: boolean; groundTruth: GroundTruth | null } {
    if (this.loose) throw new GardenError('invalid_traces', 'a loose traces file or a blind case has no answer key');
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
      throw new GardenError('invalid_answer', 'open a bundle before loading an answer: a loose traces file has nothing to score');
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
    const withCause = key.root_cause !== null && key.inert !== true;
    // An answer about another outcome than the key's is an error, whatever it names (scoring.md section 1)
    const otherOutcome = this.answer.target_outcome !== this.groundTruth.target_outcome;
    const answer = otherOutcome ? null : this.answer;
    const suspects = answer?.status === 'found' ? answer.suspects : [];
    if (!withCause) {
      const status = answer?.status ?? 'error';
      return {
        classes: suspects.map(() => 'false_alarm'),
        rank: null,
        service_rank: null,
        first_suspect: status === 'found' ? 'other' : status,
        false_alarm: status === 'found',
        other_outcome: otherOutcome,
      };
    }
    const sets = nameSets(key);
    return {
      classes: suspects.map((s) => nameSet(sets, s.component)),
      ...rankAnswer(sets, answer && { status: answer.status, suspects: suspects.map(({ component }) => ({ component })) }),
      false_alarm: null,
      other_outcome: otherOutcome,
    };
  }
}

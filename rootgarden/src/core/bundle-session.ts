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
import { BundleFile, type FieldPath } from './bundle-files.ts';
import type { CaseSet } from './case-set.ts';
import { tellsTheAnswer } from './key-files.ts';
import { keyViewOf, marksOf } from './key-view.ts';
import { buildFileOverview } from './overview.ts';
import type { AttributeFacet, TraceQuery } from './query.ts';
import { readSignals, SignalStore, takeRequest } from './signals.ts';
import { TraceIndex } from './trace-index.ts';
import { collectTraces, TraceCollector, type TracesSource } from './traces.ts';
import { Twin } from './twin.ts';
import type { AnswerReading, BlindHead, BundleHead, BundleViewData, Comparison, FieldPart, GroundTruth, GuessReply, KeyView, LogRecord, LooseHead, Manifest, PublicBundleMeta, RawPart, SignalsSummary, SpanMarks, ToolAnswer, TraceRecord } from './types.ts';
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
  /** The files of logs and metrics of the open file that are still to be read. */
  private unread: Array<{ label: string; bytes: () => Promise<Uint8Array> }> = [];
  /** What has been read of them, and that once it is tied to the traces. */
  private store = new SignalStore();
  private signals: SignalStore | null = null;
  /** The files of the open bundle, to be read by a person, and those that are ready for it. The key decides what the manifest shows. */
  private files: ReadonlyMap<string, Uint8Array> | null = null;
  private ready = new Map<string, BundleFile>();
  /** The twin of the open bundle and what it comes to, worked out once; undefined until asked for. */
  private compared: { twin: Twin | null; summary: Comparison | null } | undefined;
  /** The folder that is open, if one is. A file opened by itself closes it. */
  set: CaseSet | null = null;
  private readonly limits: ArchiveLimits;

  constructor(limits: ArchiveLimits = BROWSER_LIMITS) {
    this.limits = limits;
  }

  /** Refuses the files of an unzipped bundle when they are more than a bundle may hold (RG-001). */
  checkInflatedSize(size: number): void {
    const max = this.limits.maxInflatedBytes;
    if (size > max) throw new CheckError('invalid_archive', `the files are ${size} bytes, more than ${max}`);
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

    this.files = checked.files;
    this.ready = new Map();
    this.compared = undefined;
    this.bundleId = checked.bundleId;
    this.groundTruth = parsedGt as GroundTruth;
    this.keyVisible = false;
    this.answer = null;
    this.loose = false;
    this.signals = null;
    this.store = new SignalStore();
    // the bytes have matched the manifest with the rest
    this.unread = ['logs.otlp.json', 'metrics.otlp.json'].flatMap((label) => {
      const found = checked.files.get(label);
      return found ? [{ label, bytes: () => Promise.resolve(found) }] : [];
    });

    return { head: { sealed: true, signals: this.unread.length > 0, meta, overview }, index: (this.index = new TraceIndex(traces)) };
  }

  /**
   * Opens a loose file of traces, logs or metrics, or of all three, from a stream: each line is parsed as it comes and the file is never held as a whole
   * (RG-002, RG-004). It may be as large as the files of a bundle may be together, counted while it is read.
   */
  async openTraces(
    fileName: string,
    chunks: AsyncIterable<Uint8Array>,
    onRead: (bytesRead: number) => void = () => {},
    blind: BlindHead['blind'] | null = null,
    beside: Array<{ label: string; bytes: () => Promise<Uint8Array> }> = [],
  ): Promise<{ head: LooseHead | BlindHead; index: TraceIndex }> {
    const refuse = (why: string) => new GardenError('invalid_traces', why);
    const source = { label: 'the file', refuse, anyLayout: blind === null };
    const store = new SignalStore();
    const collector = new TraceCollector(source, (request, lineNo) => takeRequest(request, lineNo, source, store));
    const max = this.limits.maxInflatedBytes;
    let fileBytes = 0;
    for await (const chunk of chunks) {
      fileBytes += chunk.length;
      if (fileBytes > max) throw refuse(`the file is more than ${max} bytes`);
      collector.push(chunk);
      onRead(fileBytes);
    }
    const traces = collector.finish();
    if (traces.spanCount === 0 && store.empty) throw refuse('the file holds no spans, logs or metrics, so it is not an OTLP/JSON file');

    // an answer to a blind case can be looked at, and there is no key to read it against
    this.files = null;
    this.ready = new Map();
    this.compared = undefined;
    this.bundleId = blind?.bundleId ?? null;
    this.groundTruth = null;
    this.keyVisible = false;
    this.answer = null;
    this.loose = true;
    this.signals = null;
    this.store = store;
    this.unread = beside;

    const { flowCount, sharedRunCount, spanCount } = traces;
    const meta = { fileName, fileBytes, flowCount, sharedRunCount, spanCount };
    const signals = beside.length > 0 || !store.empty;
    return { head: blind ? { sealed: false, signals, blind, meta } : { sealed: false, signals, meta }, index: (this.index = new TraceIndex(traces)) };
  }

  private get openIndex(): TraceIndex {
    if (!this.index) throw new GardenError('invalid_query', 'open a file before filtering its traces');
    return this.index;
  }

  /** One trace of the open file with its spans. */
  trace(traceId: string): TraceRecord {
    const trace = this.openIndex.trace(traceId);
    if (!trace) throw new GardenError('invalid_query', 'the open file does not hold this trace');
    return this.signals?.withLogs(trace) ?? trace;
  }

  /**
   * Reads the logs and metrics of the open file (RG-013). From then on a trace has the log records of its spans. `turn` is
   * waited for between two pieces; when another file has been opened by then, this one is given up.
   */
  async readSignals(turn: () => Promise<void> = () => Promise.resolve()): Promise<SignalsSummary> {
    const index = this.openIndex;
    const { unread, store } = this;
    const still = async () => {
      await turn();
      if (this.index !== index) throw new GardenError('superseded', 'another file was opened');
    };
    const problems: string[] = [];
    let whole = store;
    for (const { label, bytes } of unread) {
      // a file that cannot be read leaves nothing of itself behind, and the other one stays
      const source: TracesSource = { label, refuse: (why) => new GardenError('invalid_signals', why) };
      const part = new SignalStore();
      try {
        await readSignals(await bytes(), source, part, still);
        whole = whole.empty ? part : whole.join(part);
      } catch (err) {
        if (!(err instanceof GardenError) || err.code !== 'invalid_signals') throw err;
        problems.push(err.message);
      }
    }
    await still();
    this.unread = [];
    this.store = whole;
    const summary = whole.tie({ hasSpan: (t, s) => index.hasSpan(t, s), zero: index.zero });
    this.signals = whole;
    return { ...summary, problems };
  }

  /** The log records that are under no span, a part at a time. */
  logsApart(from: number, count: number): { total: number; records: LogRecord[] } {
    return this.signals?.logsApart(from, count) ?? { total: 0, records: [] };
  }

  /** A file of the open bundle. What tells the answer stays closed while the key is hidden, here and not in the page (RG-014). */
  private bundleFile(name: string): BundleFile {
    if (!this.files) throw new GardenError('invalid_query', 'open a bundle to read its files');
    if (!this.keyVisible && tellsTheAnswer(name)) throw new GardenError('key_hidden', `${name} tells the answer: show the answer key to read it`);
    const ready = this.ready.get(name);
    if (ready) return ready;
    const bytes = this.files.get(name);
    if (!bytes) throw new GardenError('invalid_query', 'the bundle has no such file');
    const file = new BundleFile(name, bytes, !this.keyVisible);
    this.ready.set(name, file);
    return file;
  }

  /** The fields of a file of the bundle under a path, a part at a time, each with what its schema says of it (RG-006). */
  fileFields(name: string, path: FieldPath, from: number): FieldPart {
    return this.bundleFile(name).fields(path, from);
  }

  /** The text of a file of the bundle, a part at a time (RG-006). */
  fileRaw(name: string, from: number): RawPart {
    return this.bundleFile(name).raw(from);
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

  private causeIsSilent({ root_cause: cause }: GroundTruth): boolean {
    const span = cause && this.index?.trace(cause.traceId)?.spans.find((s) => s.spanId === cause.spanId);
    return Boolean(span) && span!.statusCode !== 2;
  }

  /** The bundle beside its twin (RG-024). A part of the key: nothing of it goes out while the key is hidden. */
  private comparison(): { twin: Twin | null; summary: Comparison | null } {
    if (this.compared) return this.compared;
    const bytes = this.files?.get('twin/traces.otlp.json');
    if (!bytes || !this.index || !this.groundTruth) return { twin: null, summary: null };
    try {
      const twin = new Twin(bytes);
      this.compared = { twin, summary: twin.compare(this.index, this.groundTruth) };
    } catch (err) {
      // a twin that cannot be read takes the comparison with it, and nothing else
      if (!(err instanceof GardenError) && !(err instanceof CheckError)) throw err;
      this.compared = { twin: null, summary: { traces: 0, of: 0, steps: [], more: 0, problem: err.message } };
    }
    return this.compared;
  }

  /** Turns the key on or off. With it on, the view of it goes out, with the marks on the spans of one trace. */
  setKeyVisible(visible: boolean, traceId: string | null = null): { visible: boolean; key: KeyView | null; marks: Map<string, SpanMarks> | null } {
    if (this.loose) throw new GardenError('invalid_traces', 'a loose traces file or a blind case has no answer key');
    if (!this.bundleId || !this.groundTruth) {
      throw new CheckError('invalid_bundle', 'open a bundle first');
    }
    this.keyVisible = Boolean(visible);
    this.ready.delete('manifest.json');
    return {
      visible: this.keyVisible,
      key: this.keyVisible ? keyViewOf(this.groundTruth, this.causeIsSilent(this.groundTruth), this.comparison().summary) : null,
      marks: traceId === null ? null : this.marks(traceId),
    };
  }

  /**
   * Works out ahead, when there is time, what the filter on the outcome needs of the key, and the files of the bundle for a
   * person to read. It all stays here.
   */
  getReady(): void {
    if (this.groundTruth) this.index?.outcome(this.groundTruth.target_outcome);
    this.comparison();
    for (const [name, bytes] of this.files ?? []) {
      // the copies in other formats are large and seldom read
      if (name === 'manifest.json' || name.startsWith('exports/') || this.ready.has(name)) continue;
      const file = new BundleFile(name, bytes, false);
      file.getReady();
      this.ready.set(name, file);
    }
  }

  /** What the key says of the spans of a trace; null while it is hidden. */
  marks(traceId: string): Map<string, SpanMarks> | null {
    if (!this.keyVisible || !this.groundTruth) return null;
    const { twin } = this.comparison();
    const trace = twin && this.index?.trace(traceId);
    return marksOf(this.groundTruth, traceId, trace ? twin.changes(trace) : undefined);
  }

  /**
   * How a reader's guess reads against the key, by the code that classes a tool's suspect (RG-022). It answers while the key is
   * hidden, because the reader asks, and it says nothing of the key but that.
   */
  guess(traceId: string | null, spanId: string | null): GuessReply {
    const key = this.groundTruth;
    if (this.loose || !key) throw new GardenError('invalid_query', 'there is no answer key to read a guess against');
    const withCause = key.root_cause !== null && key.inert !== true;
    if (traceId === null) return { kind: withCause ? 'nothing_wrong' : 'nothing_right', error: false };
    const span = this.trace(traceId).spans.find((s) => s.spanId === spanId);
    if (!span) throw new GardenError('invalid_query', 'the trace does not hold this span');
    const error = span.statusCode === 2;
    if (!withCause) return { kind: 'false_alarm', error };
    const sets = nameSets(key as unknown as ScoringKey);
    const found = nameSet(sets, span.component);
    if (found === 'cause') return { kind: traceId === key.root_cause!.traceId || key.affected_trace_ids.includes(traceId) ? 'cause' : 'elsewhere', error };
    // a span has a service too: another part of the agent that went wrong is close. An agent and its service can share a name.
    if (found === 'other' && ['cause', 'cause_service'].includes(nameSet(sets, span.service))) return { kind: 'cause_service', error };
    return { kind: found, error };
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

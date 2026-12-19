import type { NegativeFigures, Row, WithCauseFigures } from '../../../rootproof/src/core/types.ts';
import type { AttributeFacet, TraceQuery } from './query.ts';

export interface ManifestFileEntry {
  sha256: string;
  bytes: number;
  format?: string;
}

export interface ManifestCounts {
  flow_traces?: number;
  flow_spans?: number;
  shared_state_traces?: number;
  shared_state_spans?: number;
  traces_id?: string;
}

export interface Manifest {
  manifest_version: string;
  rootplant_version?: string;
  generator_version?: string;
  bundle_name?: string;
  bundle_id: string;
  scenario_name?: string;
  template?: string;
  organization?: string;
  seed?: number;
  semconv_version?: string;
  annotation_mode?: 'blind' | 'annotated' | string;
  generated_at?: string;
  counts?: ManifestCounts;
  files: Record<string, ManifestFileEntry>;
}

/** Safe summary of a bundle's manifest shown even while the answer key is hidden. */
export interface PublicBundleMeta {
  archiveBytes: number;
  bundleId: string;
  manifestVersion: string;
  generatorVersion: string;
  template: string;
  organization: string;
  seed: number | null;
  semconvVersion: string;
  annotationMode: string;
  generatedAt: string;
  manifestSha256: string;
  flowCount: number;
  sharedRunCount: number;
  spanCount: number;
}

/** One row in the ZIP overview table (RG-005, bundle-format.md §1). */
export interface FileOverviewRow {
  name: string;
  required: boolean;
  purpose: string;
  schema: string;
  bytes: number;
  sha256: string;
  check: 'manifest' | 'verified';
}

/** A field of a file, or an item of a list in it, as a person reads it (RG-006). */
export interface FieldEntry {
  key: string | number;
  label: string;
  kind: 'value' | 'object' | 'list';
  /** The value, when it is a single one. */
  text: string | null;
  /** How many fields or items are in it; null when it has to be opened to know. */
  size: number | null;
  /** What the schema says the field is. */
  help: string | null;
}

export interface FieldPart {
  total: number;
  entries: FieldEntry[];
}

/** A part of the text of a file; `next` is where the next one starts. */
export interface RawPart {
  text: string;
  next: number | null;
  size: number;
}

export interface SpanAttribute {
  key: string;
  value: string;
  kind: 'string' | 'number' | 'boolean' | 'complex';
}

export interface SpanEvent {
  name: string;
  timeNano: string;
  offsetMs: number;
  attributes: SpanAttribute[];
}

export interface SpanLink {
  traceId: string;
  spanId: string;
  attributes: SpanAttribute[];
  targetExists: boolean;
  targetKind: 'flow' | 'shared' | 'missing';
  targetService: string | null;
  targetSpanName: string | null;
}

export interface SpanBackLink {
  fromTraceId: string;
  fromSpanId: string;
  fromTraceKind: 'flow' | 'shared';
  fromService: string;
  fromSpanName: string;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  depth: number;
  name: string;
  service: string;
  component: string;
  startNano: string;
  endNano: string;
  /** Offset from the start of this trace, in milliseconds. */
  startOffsetMs: number;
  durationMs: number;
  statusCode: 0 | 1 | 2;
  statusMessage: string;
  attributes: SpanAttribute[];
  events: SpanEvent[];
  links: SpanLink[];
  /** The spans that link to this one: the first of them, and how many there are. */
  backLinks: SpanBackLink[];
  backLinkCount: number;
  /** The log records of the span by time, once the logs of the file have been read; absent when it has none or before that. */
  logs?: LogRecord[];
}

/** A log record as the page shows it (RG-013). */
export interface LogRecord {
  /** Milliseconds after the first flow, or after the first record of a file without traces; null when it has no time. */
  ms: number | null;
  /** Milliseconds after the start of its span. */
  offsetMs: number | null;
  /** The severity number of OpenTelemetry: 17 and above is an error, 13 to 16 a warning; 0 when it has none. */
  severity: number;
  severityText: string;
  event: string | null;
  body: string;
  attributes: SpanAttribute[];
  service: string;
  traceId: string | null;
  spanId: string | null;
  /** Why it is under no span, when it is under none. */
  apart?: 'no span' | 'span not there';
}

export interface Exemplar {
  value: string;
  ms: number | null;
  traceId: string | null;
  spanId: string | null;
  /** Its span is in the open traces. */
  found: boolean;
}

/** One data point of a metric. What a kind of metric does not have is null or empty. */
export interface MetricPoint {
  attributes: SpanAttribute[];
  startMs: number | null;
  endMs: number | null;
  value: string | null;
  count: string | null;
  sum: number | null;
  min: number | null;
  max: number | null;
  /** `from` is left out of a bucket and `to` is in it; null is no bound. */
  buckets: Array<{ from: number | null; to: number | null; count: number }>;
  quantiles: Array<{ quantile: number; value: number }>;
  exemplars: Exemplar[];
}

export interface MetricView {
  name: string;
  service: string;
  unit: string;
  description: string;
  kind: 'gauge' | 'sum' | 'histogram' | 'exponential histogram' | 'summary';
  points: MetricPoint[];
}

/** What the logs and metrics of the open file hold. */
export interface SignalsSummary {
  logs: { records: number; underSpans: number; withoutSpan: number; lost: number; errors: number } | null;
  metrics: MetricView[] | null;
  /** Why a file of them could not be read. */
  problems: string[];
}

/** One row of the trace list: what the page holds of every trace. The spans stay in the worker until a trace is opened. */
export interface TraceSummary {
  traceId: string;
  kind: 'flow' | 'shared';
  rootSpanName: string;
  rootService: string;
  rootComponent: string;
  startNano: string;
  endNano: string;
  /** The start of its root span in whole milliseconds after the first flow: below 0 for a run from before it. */
  startMs: number;
  durationMs: number;
  spanCount: number;
  errorCount: number;
  outgoingLinkCount: number;
  incomingLinkCount: number;
}

/** A whole trace, as the waterfall shows it. */
export interface TraceRecord extends TraceSummary {
  spans: TraceSpan[];
}

export interface SignalCarrier {
  attributes?: Record<string, unknown>;
  duration_ms?: number;
  status_code?: 1 | 2;
}

export interface GroundTruthRootCause {
  traceId: string;
  spanId: string;
  service?: string;
  origin?: string;
  signal: SignalCarrier;
  event_name: string | null;
  timestamp_unix_nano: string;
  timestamp_iso?: string;
  description: string;
}

export interface GroundTruthHop {
  hop: number;
  step?: string;
  agent?: string;
  service?: string;
  cross_trace?: boolean;
  traceId: string;
  spanId: string;
  mechanism: 'data' | 'state' | 'message' | 'config' | 'model';
  signal: SignalCarrier;
  explanation: string;
}

export interface GroundTruthSymptom {
  traceId: string;
  spanId: string;
  step?: string;
  service?: string;
  signal?: SignalCarrier;
  observable: string;
}

export interface GroundTruthDecoy {
  decoy_id: string;
  traceId: string;
  spanId: string;
  service?: string;
  description?: string;
  why_not_causal: string;
}

export interface GroundTruthAffectedTrace {
  traceId: string;
  origin_span_id: string;
  hop_span_ids: string[];
  symptom_span_id: string;
}

export interface GroundTruth {
  schema_version: string;
  scenario_name: string;
  template: string;
  seed: number;
  fault_type?: string;
  path_length?: number;
  target_outcome: string;
  root_cause: GroundTruthRootCause | null;
  chain: GroundTruthHop[];
  symptoms: GroundTruthSymptom[];
  decoys: GroundTruthDecoy[];
  affected_trace_ids: string[];
  affected_traces?: GroundTruthAffectedTrace[];
  inert?: boolean;
}

/** One value of a step that differs from the same step without the fault (RG-024). */
export interface Change {
  field: string;
  was: string;
  without: string;
}

/** A bundle beside its twin. With a twin that cannot be read, only `problem` says so. */
export interface Comparison {
  /** Traces in which something differs, of so many. */
  traces: number;
  of: number;
  /** The changed steps that tell the story, and how many more there are. */
  steps: Array<{ traceId: string; spanId: string; who: string; changes: Change[] }>;
  more: number;
  problem?: string;
}

/** What the answer key says of one span. */
export interface SpanMarks {
  rootCause: GroundTruthRootCause | null;
  hops: GroundTruthHop[];
  symptoms: GroundTruthSymptom[];
  decoys: GroundTruthDecoy[];
  affectedOrigin: boolean;
  affectedHopIndex: number | null;
  affectedSymptom: boolean;
  /** What differs from the same step without the fault; empty when the bundle has no twin. */
  changes: Change[];
}

/** The answer key as the page shows it: it goes over each time the key is turned on, so lists that can be long are cut. */
export interface KeyView
  extends Pick<GroundTruth, 'scenario_name' | 'target_outcome' | 'fault_type' | 'path_length' | 'root_cause' | 'chain' | 'inert'> {
  /** One for each decoy and service, with the first span that shows it and how many do. */
  decoys: Array<{ decoy: GroundTruthDecoy; spans: number }>;
  decoySpans: number;
  symptoms: GroundTruthSymptom[];
  symptomCount: number;
  affectedTraceIds: string[];
  decoyTraceIds: string[];
  /** The step where the fault began reported no error, so nothing in the telemetry points at it. */
  causeSilent: boolean;
  /** Null when the bundle has no twin (RG-024). */
  compare: Comparison | null;
}

export interface AnswerSuspectSpan {
  traceId: string;
  spanId: string;
}

export interface AnswerSuspect {
  component: string;
  score?: number;
  attribute?: string;
  span?: AnswerSuspectSpan;
  reason?: string;
}

export interface ToolAnswer {
  answer_version: string;
  bundle_id: string;
  target_outcome: string;
  tool: {
    name: string;
    version: string;
    settings?: Record<string, unknown>;
  };
  adapter?: {
    name: string;
    version: string;
    settings?: Record<string, unknown>;
  };
  status: 'found' | 'nothing_found' | 'error';
  suspects: AnswerSuspect[];
  chain?: string[];
  error?: string;
  extensions?: Record<string, unknown>;
}

/** A bundle that passed its checks, before its traces. */
export interface BundleHead {
  sealed: true;
  /** It has logs or metrics, which are read after the traces have shown. */
  signals: boolean;
  meta: PublicBundleMeta;
  overview: FileOverviewRow[];
}

/** A loose file of traces: no manifest to check it against, no answer key and nothing to score (RG-003). */
export interface LooseHead {
  sealed: false;
  signals: boolean;
  blind?: undefined;
  meta: {
    fileName: string;
    fileBytes: number;
    flowCount: number;
    sharedRunCount: number;
    spanCount: number;
  };
}

/** A case of a blind folder: the telemetry a tool was given, and no answer key (RG-017). */
export interface BlindHead {
  sealed: false;
  signals: boolean;
  blind: { bundleId: string; targetOutcome: string; heldOut: boolean };
  meta: LooseHead['meta'];
}

/** What is known of an opened file before its first trace reaches the page: the counts are of the whole file. */
export type OpenedHead = BundleHead | LooseHead | BlindHead;

export interface BundleViewData extends BundleHead {
  traces: TraceRecord[];
}

/** How a suspect reads against the key: the sets of scoring.md section 3, or `false_alarm` on a negative control. */
export type SuspectClass = 'cause' | 'cause_service' | 'path' | 'decoy' | 'other' | 'false_alarm';

/** An answer read against the key of its bundle, by Rootproof's scoring code (RG-015). It exists only while the key shows. */
export interface AnswerReading {
  /** One class per suspect, in the order of the answer; none when the answer is an error. */
  classes: SuspectClass[];
  /** Scoring.md section 4, for a bundle with a cause; null on a negative control. */
  rank: number | null;
  service_rank: number | null;
  /** As the row of the scorecard has it: on a negative control `other` for any suspect. */
  first_suspect: 'cause' | 'cause_service' | 'path' | 'decoy' | 'other' | 'nothing_found' | 'error';
  /** On a negative control: whether the answer names a suspect, which scoring counts as a false alarm. */
  false_alarm: boolean | null;
  /** The answer explains another outcome than the key's, so scoring counts it as an error (scoring.md section 1). */
  other_outcome: boolean;
}

/** A file of a folder, with its path in it. */
export interface SetFile {
  path: string;
  file: Uint8Array | Blob;
}

/** One line of the list of cases. It names no file: a file name can name the fault (RG-014). */
export interface CaseRow {
  bundleId: string | null;
  hasBundle: boolean;
  /** The row of the scorecard, when one shows. */
  verdict: { kind: Row['kind']; rank: number | null; serviceRank: number | null; firstSuspect: Row['first_suspect'] } | null;
  /** The tools that answered this case, by their place in `tools`. */
  answers: number[];
}

export interface CardView {
  /** Where the scorecard lies in the folder. */
  label: string;
  tool: string;
  adapter: string | null;
  set: string | null;
  heldOut: boolean;
  scoringVersion: string;
  scorer: string;
  totals: { with_cause: WithCauseFigures; negative_controls: NegativeFigures };
  rows: number;
}

/** What the page holds of an opened folder. */
export interface SetView {
  name: string;
  kind: 'bundles' | 'blind';
  heldOut: boolean;
  cases: CaseRow[];
  tools: Array<{ label: string; adapter: string | null }>;
  cards: CardView[];
  /** The scorecard that shows, and the tool it is of when the folder has answers of it. */
  card: number | null;
  cardTool: number | null;
  notes: string[];
}

export type WorkerRequest =
  | { id: number; type: 'read_signals' }
  | { id: number; type: 'guess'; traceId: string | null; spanId: string | null }
  | { id: number; type: 'file_fields'; name: string; path: Array<string | number>; from: number }
  | { id: number; type: 'file_raw'; name: string; from: number }
  | { id: number; type: 'logs_apart'; from: number; count: number }
  | { id: number; type: 'open_case'; at: number }
  | { id: number; type: 'open_set'; name: string; files: SetFile[] }
  | { id: number; type: 'open_unzipped'; name: string; files: SetFile[] }
  | { id: number; type: 'add_card'; fileName: string; file: Uint8Array | Blob }
  | { id: number; type: 'view_set'; card: number | null }
  | { id: number; type: 'case_answer'; at: number; tool: number }
  | { id: number; type: 'open'; kind: 'bundle' | 'traces'; fileName: string; input: Uint8Array | Blob }
  | { id: number; type: 'query'; query: TraceQuery }
  | { id: number; type: 'get_trace'; traceId: string }
  | { id: number; type: 'set_key_visible'; visible: boolean; traceId: string | null }
  | { id: number; type: 'open_answer'; fileName: string; bytes: Uint8Array }
  | { id: number; type: 'read_answer' }
  | { id: number; type: 'clear_answer' };

/**
 * How a reader's guess reads against the key: by the sets of scoring.md section 3, as a tool's suspect does. `elsewhere` is the
 * right step in a trace where it did nothing wrong. A reader can also say that there is nothing to find.
 */
export interface GuessReply {
  kind: 'cause' | 'elsewhere' | 'cause_service' | 'path' | 'decoy' | 'other' | 'false_alarm' | 'nothing_right' | 'nothing_wrong';
  /** The step reported an error, which is what draws most readers to it. */
  error: boolean;
}

/** What a failed request was about. */
export type Scope = 'file' | 'bundle' | 'answer' | 'key' | 'query' | 'set' | 'signals';

export type WorkerResponse =
  | { id: number; type: 'progress'; bytesRead: number }
  | { id: number; type: 'opened'; head: OpenedHead; first: TraceRecord | null }
  | { id: number; type: 'rows'; rows: TraceSummary[] }
  | { id: number; type: 'open_done'; attributes: AttributeFacet[] }
  | { id: number; type: 'matches'; places: Uint32Array }
  | { id: number; type: 'file_fields'; part: FieldPart }
  | { id: number; type: 'file_raw'; part: RawPart }
  | { id: number; type: 'guess'; reply: GuessReply }
  | { id: number; type: 'signals'; signals: SignalsSummary }
  | { id: number; type: 'logs_apart'; total: number; records: LogRecord[] }
  | { id: number; type: 'set'; view: SetView }
  | { id: number; type: 'case_answer'; found: { fileName: string; answer: ToolAnswer } | null }
  | { id: number; type: 'trace'; trace: TraceRecord; marks: Map<string, SpanMarks> | null }
  | { id: number; type: 'key_visibility'; visible: boolean; key: KeyView | null; marks: Map<string, SpanMarks> | null }
  | { id: number; type: 'answer_loaded'; fileName: string; answer: ToolAnswer }
  | { id: number; type: 'answer_reading'; reading: AnswerReading | null }
  | { id: number; type: 'answer_cleared' }
  | { id: number; type: 'error'; scope: Scope; code: string; message: string };

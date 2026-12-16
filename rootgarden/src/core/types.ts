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
  backLinks: SpanBackLink[];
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
  meta: PublicBundleMeta;
  overview: FileOverviewRow[];
}

/** A loose file of traces: no manifest to check it against, no answer key and nothing to score (RG-003). */
export interface LooseHead {
  sealed: false;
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
  | { id: number; type: 'open_case'; at: number }
  | { id: number; type: 'open_set'; name: string; files: SetFile[] }
  | { id: number; type: 'add_card'; fileName: string; file: Uint8Array | Blob }
  | { id: number; type: 'view_set'; card: number | null }
  | { id: number; type: 'case_answer'; at: number; tool: number }
  | { id: number; type: 'open'; kind: 'bundle' | 'traces'; fileName: string; input: Uint8Array | Blob }
  | { id: number; type: 'query'; query: TraceQuery }
  | { id: number; type: 'get_trace'; traceId: string }
  | { id: number; type: 'set_key_visible'; visible: boolean }
  | { id: number; type: 'open_answer'; fileName: string; bytes: Uint8Array }
  | { id: number; type: 'read_answer' }
  | { id: number; type: 'clear_answer' };

/** What a failed request was about. */
export type Scope = 'bundle' | 'answer' | 'key' | 'query' | 'set';

export type WorkerResponse =
  | { id: number; type: 'progress'; bytesRead: number }
  | { id: number; type: 'opened'; head: OpenedHead; first: TraceRecord | null }
  | { id: number; type: 'rows'; rows: TraceSummary[] }
  | { id: number; type: 'open_done'; attributes: AttributeFacet[] }
  | { id: number; type: 'matches'; places: Uint32Array }
  | { id: number; type: 'set'; view: SetView }
  | { id: number; type: 'case_answer'; found: { fileName: string; answer: ToolAnswer } | null }
  | { id: number; type: 'trace'; trace: TraceRecord }
  | { id: number; type: 'key_visibility'; visible: boolean; groundTruth: GroundTruth | null }
  | { id: number; type: 'answer_loaded'; fileName: string; answer: ToolAnswer }
  | { id: number; type: 'answer_reading'; reading: AnswerReading | null }
  | { id: number; type: 'answer_cleared' }
  | { id: number; type: 'error'; scope: Scope; code: string; message: string };

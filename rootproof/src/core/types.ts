/**
 * The shapes Rootproof reads and writes. The formats are defined in ../schema/; these types say only what the code uses of
 * them. Every value read from a file is checked before it is trusted (archive.ts, scorer.ts).
 */

/** A function compiled from a schema (scripts/compile-schemas.mjs): true when the value is valid, with the errors when not. */
export type Validator = ((data: unknown) => boolean) & {
  errors?: Array<{ instancePath: string; keyword: string; message?: string }> | null;
};

/** The validators the core is handed, so that the command and a Web Worker give it the same ones. */
export interface Validators {
  answer: Validator;
  scorecard: Validator;
  comparison: Validator;
  groundTruth: Validator;
  bundleIndex: Validator;
  tabular: Validator;
}

/** `manifest.json` (bundle-format.md section 3), as far as it is used. */
export interface Manifest {
  manifest_version?: string;
  rootplant_version?: string;
  generator_version?: string;
  bundle_id: string;
  annotation_mode?: string;
  counts?: { flow_traces?: number };
  files: Record<string, { sha256: string; bytes: number; format?: string }>;
}

/** One bundle of `index.json` (bundle-index.schema.json). */
export interface IndexEntry {
  file: string;
  sha256: string;
  bytes: number;
  template: string;
  fault: string | null;
  negative: false | 'inert' | 'shuffled';
  seed: number;
  traces: number;
  [key: string]: unknown;
}

export interface BundleIndex {
  index_version: string;
  tool: string;
  version: string;
  args: string[];
  bundles: IndexEntry[];
  [key: string]: unknown;
}

/** `ground-truth.json` (ground-truth.schema.json), as far as scoring uses it. */
export interface GroundTruth {
  template: string;
  fault_type?: string;
  path_length?: number;
  target_outcome: string;
  root_cause: { service?: string; origin?: string } | null;
  chain: Array<{ step?: string; agent?: string; service?: string }>;
  decoys: Array<{ decoy_id: string; service?: string }>;
  inert?: boolean;
}

export interface Suspect {
  component: string;
  [key: string]: unknown;
}

/** An answer (answer.schema.json 0.1), as far as scoring uses it. */
export interface Answer {
  answer_version: string;
  bundle_id: string;
  target_outcome: string;
  tool: { name: string; version: string; settings?: Record<string, unknown> };
  adapter?: { name: string; version: string; settings?: Record<string, unknown> };
  status: 'found' | 'nothing_found' | 'error';
  suspects: Suspect[];
  [key: string]: unknown;
}

export type FirstSuspect = 'cause' | 'cause_service' | 'path' | 'decoy' | 'other' | 'nothing_found' | 'error';

/** A share with its count and 95 % Wilson interval, or null over no bundles (scoring.md section 5). */
export type Share = { count: number; total: number; share: number; wilson_95: [number, number] } | null;

export interface WithCauseFigures {
  n: number;
  ac_at_1: Share;
  ac_at_3: Share;
  mrr: number | null;
  service_ac_at_1: Share;
  service_ac_at_3: Share;
  service_mrr: number | null;
  on_the_path: Share;
  misled: Share;
  other: Share;
  nothing_found: Share;
  error: Share;
}

export interface NegativeFigures {
  n: number;
  false_alarms: Share;
  error: Share;
}

export interface SplitFigures {
  with_cause: WithCauseFigures;
  negative_controls: { all: NegativeFigures; by_arm: Record<string, NegativeFigures> };
}

export interface Named {
  name: string;
  version: string;
  settings?: Record<string, unknown>;
}

export interface Row {
  file: string;
  bundle_id: string;
  kind: 'with_cause' | 'negative_control';
  negative_arm: string | null;
  rank: number | null;
  service_rank: number | null;
  first_suspect: FirstSuspect;
}

/** A scorecard (scorecard.schema.json 0.1). */
export interface Scorecard {
  scorecard_version: '0.1';
  scoring_version: '0.3';
  answer_version: '0.1';
  tool: Named;
  adapter: Named | null;
  scorer: { name: string; version: string };
  bundles_provenance: {
    bundle_count: number;
    bundles_sha256: string;
    generator_versions: string[];
    index_version: string | null;
    index_args?: string[] | null;
  };
  dataset: { name: string | null; kind: 'public' | 'private' | 'held-out'; fair_test_assumed: true };
  unseen_faults?: string[] | null;
  totals: SplitFigures;
  splits?: Record<string, Record<string, SplitFigures>>;
  issues?: {
    missing_answers: string[];
    invalid_answers: Array<{ file: string; bundle_id: string | null; reason: string }>;
    ignored_extra_answers: string[];
  };
  rows?: Row[];
}

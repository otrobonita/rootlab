/**
 * Known causal vulnerabilities for a setup (draft). Pure data and rules; no UI.
 *
 * The catalog lists failure modes of AI agents. A Rootplant scenario plants one fault type. Each fault type is
 * mapped to the catalog item it is closest to, so the module can say which known vulnerability the scenario
 * exercises. The mapping is a stand-in, not an identity: the catalog item and the planted fault differ.
 */

import catalogData from '../content/agentic-faults.json';
import type { Scenario } from './types.ts';

export interface CatalogFault {
  id: string;
  group: string;
  failure: string;
  mechanism: string;
  signal: string;
  engine_view: string;
  pilot: boolean;
}

export interface CatalogSummary {
  total: number;
  planted: CatalogFault[];
  notPlanted: number;
}

/** Rootplant fault type -> catalog item it stands in for. */
export const PLANTED_AS: Readonly<Record<string, string>> = {
  poisoned_data: 'B-08',
  stale_cache: 'B-09',
  tool_timeout: 'F-28',
  model_drift: 'G-33',
  policy_misconfig: 'D-15',
  prompt_injection: 'C-11',
  slow_dependency: 'I-45',
  context_bleed: 'E-23',
  duplicate_effect: 'M-61',
  handoff_race: 'M-62',
  lossy_handoff: 'A-03',
  contract_mismatch: 'H-36',
  misrouted_call: 'B-06',
  crossed_fields: 'C-12',
  partial_refresh: 'B-06',
  short_circuit: 'I-45',
  hot_swap: 'D-15',
  stand_in: 'E-23',
  renamed_setting: 'H-36',
  silent_refusal: 'C-12',
  reversed_grades: 'G-33',
  complement_ratio: 'I-42',
  paired_trigger: 'D-15',
  clipped_answer: 'C-12',
};

export function allCatalogFaults(): CatalogFault[] {
  return (catalogData as { faults: CatalogFault[] }).faults;
}

export function summarizeCatalog(scenario: Scenario): CatalogSummary {
  const faults = allCatalogFaults();
  const plantedId = PLANTED_AS[scenario.fault.type];
  const planted = faults.filter((fault) => fault.id === plantedId);
  return { total: faults.length, planted, notPlanted: faults.length - planted.length };
}

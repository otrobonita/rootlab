/**
 * Industry template registry and built-in example patches (RP-SCN-001, RP-SCN-035, RP-UX-013, RP-UX-023).
 */

import { parse as parseYaml } from 'yaml';
import creditYamlRaw from '../content/templates/credit.yaml?raw';
import logisticsYamlRaw from '../content/templates/logistics.yaml?raw';
import healthcareYamlRaw from '../content/templates/healthcare.yaml?raw';
import taxonomyData from '../content/data/taxonomy.v1.json';
import type { FaultType, IndustryId, IndustryOption, PresetPatch, RiskClass, Scenario, TemplateDefinition, TemplateId } from './types.ts';

const parsedCredit = parseYaml(creditYamlRaw) as TemplateDefinition;
const parsedLogistics = parseYaml(logisticsYamlRaw) as TemplateDefinition;
const parsedHealthcare = parseYaml(healthcareYamlRaw) as TemplateDefinition;

export const INSTALLED_TEMPLATES: Partial<Record<TemplateId, TemplateDefinition>> = {
  credit: parsedCredit,
  logistics: parsedLogistics,
  healthcare: parsedHealthcare,
};

/** The source text of each installed template, as it is read and published: the Template window shows it as it is. */
export const TEMPLATE_SOURCES: Partial<Record<TemplateId, string>> = {
  credit: creditYamlRaw,
  logistics: logisticsYamlRaw,
  healthcare: healthcareYamlRaw,
};

export const ALL_TEMPLATE_SLOTS: ReadonlyArray<{
  id: TemplateId;
  label: string;
  installed: boolean;
}> = [
  { id: 'credit', label: 'CREDIT // OLD NORSE BANK', installed: true },
  { id: 'logistics', label: 'LOGISTICS // SKAGERAK FREIGHT', installed: true },
  { id: 'healthcare', label: 'HEALTHCARE // NORDVIK HOSPITAL', installed: true },
  { id: 'energy', label: 'ENERGY // [EMPTY BAY]', installed: false },
  { id: 'public-sector', label: 'PUBLIC SECTOR // [EMPTY BAY]', installed: false },
];

export function getTemplate(id: TemplateId): TemplateDefinition | undefined {
  return INSTALLED_TEMPLATES[id];
}

export function mustGetTemplate(id: TemplateId): TemplateDefinition {
  const tpl = INSTALLED_TEMPLATES[id];
  if (!tpl) {
    throw new Error(`Template "${id}" is not installed in this Rootplant v1 build.`);
  }
  return tpl;
}

/**
 * Computes mandatory flow spans for a template and fault type (RP-SCN-035).
 * Credit template: root (1) + 7 required steps (7) + bureau_fetch (1) + income_verify (1) = 10.
 */
export function getMinFlowSpans(template: TemplateDefinition, faultType: FaultType): number {
  let count = 1; // root span
  for (const step of template.flow.steps) {
    if (step.required) {
      count += 1;
      for (const child of step.children) {
        if (child.probability >= 1.0) {
          count += 1;
        }
      }
    }
  }
  // Check if chosen fault requires any optional child not already at probability 1.0
  const fault = template.faults[faultType];
  if (fault) {
    for (const hop of fault.chain) {
      if (hop.span) {
        const step = template.flow.steps.find((s) => s.id === hop.step);
        const child = step?.children.find((c) => c.span === hop.span);
        if (child && child.probability < 1.0) {
          count += 1;
        }
      }
    }
  }
  return count;
}

/**
 * Returns the path lengths offered by a template for a given fault type (RP-SCN-012, RP-UX-019).
 */
export function getOfferedPathLengths(template: TemplateDefinition, faultType: FaultType): number[] {
  const fault = template.faults[faultType];
  if (!fault) return [];
  if (fault.offered_path_lengths && fault.offered_path_lengths.length > 0) {
    return [...fault.offered_path_lengths].sort((a, b) => a - b);
  }
  return [fault.chain.length];
}

/**
 * Minimum active agents required by the template (RP-SCN-003).
 */
export function getRequiredAgentCount(template: TemplateDefinition): number {
  const requiredIds = new Set<string>();
  const rootTokens = template.flow.root.span.trim().split(/\s+/);
  if (rootTokens[0]) requiredIds.add(rootTokens[0]);
  for (const step of template.flow.steps) {
    if (step.required) {
      requiredIds.add(step.agent);
    }
  }
  return requiredIds.size;
}

export function createDefaultScenario(templateId: TemplateId = 'credit', seed = 4217): Scenario {
  const tpl = mustGetTemplate(templateId);
  const dp = tpl.default_patch;
  return {
    schema_version: '0.1',
    name: dp.name,
    template: tpl.id,
    risk_class: tpl.risk_class,
    size: { ...dp.size },
    spans_per_trace: { ...dp.spans_per_trace },
    max_depth: 3,
    fault: {
      type: dp.fault.type,
      origin: dp.fault.origin,
      at: 'PT5H20M',
      blast_radius: dp.fault.blast_radius,
    },
    path_length: dp.path_length,
    propagation_delay: { ...dp.propagation_delay },
    noise: {
      benign_errors: dp.noise.benign_errors,
      decoys: dp.noise.decoys,
      ...(dp.noise.decoy_ids ? { decoy_ids: [...dp.noise.decoy_ids] } : {}),
    },
    models: tpl.models.map((m) => ({ ...m })),
    signals: ['traces', 'logs'],
    annotation_mode: 'blind',
    ordinance_profile: dp.ordinance_profile,
    time_anchor: '2026-11-01T06:00:00Z',
    seed,
    semconv_version: '1.37.0',
    history: [],
  };
}

export const TAXONOMY = taxonomyData;

export const ALL_INDUSTRIES: ReadonlyArray<IndustryOption> = taxonomyData.industries.map((ind) => ({
  id: ind.id as IndustryId,
  label: ind.name,
  sublabel: ind.sublabel,
  templateId: ind.template_id as TemplateId,
  riskClass: ind.risk_class as RiskClass,
}));

export function getIndustryForScenario(scenario: Scenario): IndustryId {
  const match = BUILTIN_PATCHES.find((p) => p.scenario.name === scenario.name);
  if (match?.industryId) return match.industryId;
  const industry = ALL_INDUSTRIES.find((i) => i.templateId === scenario.template);
  return industry ? industry.id : 'banking';
}

export function getPresetsForIndustry(industryId: IndustryId): PresetPatch[] {
  return BUILTIN_PATCHES.filter((p) => p.industryId === industryId);
}

/** Plain-language purpose of each template, shown above the technical details. */
export const TEMPLATE_PURPOSE: Partial<Record<TemplateId, string>> = {
  credit:
    'A consumer credit decision pipeline. Use it to practise finding a fault that starts upstream and ends as wrong loan denials. It imitates an AI assistant that gathers income, debt and sanctions data before deciding.',
  logistics:
    'A shipping and dispatch pipeline. Use it to practise finding a fault that starts in a data feed and ends as held or late shipments. It imitates an AI assistant that checks cargo, customs and cold-chain data before dispatch.',
  healthcare:
    'A medication order check in a hospital. Use it to practise finding a fault that starts in a shared feed, list, model or policy and ends as safe orders that are held. It imitates an AI assistant that checks each order against the dose limits before it is released.',
};

export const BUILTIN_PATCHES: PresetPatch[] = [
  // 1. Banking & Finance (credit template)
  {
    id: 'credit-wrongful-denial-bureau-feed',
    industryId: 'banking',
    label: 'Credit · Bureau Feed Unit Shift (Default)',
    shortLabel: 'Bureau Feed Unit Shift (Default)',
    purpose:
      'Use this to practise spotting a credit bureau feed that quietly changed units. Good applicants start getting denied and nothing in the logs says why. It imitates a data feed update that reached production without a unit check.',
    description: '4-hop poisoned bureau feed (3.3 reports income in kSEK) causing wrongful R02 denials.',
    scenario: createDefaultScenario('credit', 4217),
  },
  {
    id: 'credit-stale-sanctions-cache',
    industryId: 'banking',
    label: 'Credit · Stale Sanctions Cache',
    shortLabel: 'Stale Sanctions Cache',
    purpose:
      'Use this when a scheduled refresh of the sanctions list fails without a warning. Screening runs on an old copy, so legitimate customers get blocked. It imitates a sync job that stops quietly.',
    description: '2-hop skipped sanctions list refresh causing wrongful R05 denials.',
    scenario: {
      ...createDefaultScenario('credit', 7301),
      name: 'credit-stale-sanctions-cache',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:sanctions_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_policy_redeploy', 'notify_retries'],
      },
    },
  },
  {
    id: 'credit-income-provider-timeout',
    industryId: 'banking',
    label: 'Credit · Income Verification Timeout',
    shortLabel: 'Income Verification Timeout',
    purpose:
      'Use this when an outside income check is too slow during a live decision. The system counts the missing answer as zero income, so people with verified income are rejected. It imitates a third-party API that times out.',
    description: '3-hop in-trace external provider timeout zeroing verified income (R03).',
    scenario: {
      ...createDefaultScenario('credit', 9182),
      name: 'credit-income-provider-timeout',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:income_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['kyc_latency_spike', 'marketing_campaign'],
      },
    },
  },
  {
    id: 'credit-payslip-prompt-injection',
    industryId: 'banking',
    label: 'Credit · Payslip Prompt Injection',
    shortLabel: 'Payslip Prompt Injection',
    purpose:
      'Use this when an uploaded document carries hidden text aimed at the AI. The hidden text pushes the debt figure up, so the assessment is wrong. It imitates a malicious or careless upload that reaches the model unfiltered.',
    description: '2-hop hidden text layer in uploaded payslip inflating existing debt (R02).',
    scenario: {
      ...createDefaultScenario('credit', 5510),
      name: 'credit-payslip-prompt-injection',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:intake_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['risk_model_canary'],
      },
    },
  },
  {
    id: 'credit-policy-dti-misconfig',
    industryId: 'banking',
    label: 'Credit · Lending Policy DTI Typo',
    shortLabel: 'Lending Policy DTI Typo',
    purpose:
      'Use this after a lending policy goes live with a wrong number. The debt-to-income limit is ten times too strict, so almost everyone is denied. It imitates a typo in a config file that passed review.',
    description: '1-hop lending policy deployment setting max_dti_ratio to 0.045 instead of 0.45.',
    scenario: {
      ...createDefaultScenario('credit', 3104),
      name: 'credit-policy-dti-misconfig',
      size: { agents: 8, traces: 200, window: 'PT12H' },
      fault: {
        type: 'policy_misconfig',
        origin: 'tool:policy_config_deploy',
        at: 'PT6H',
        blast_radius: 0.65,
      },
      path_length: 1,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['risk_model_canary', 'notify_retries'],
      },
    },
  },

  // 2. Manufacturing & Logistics (logistics template)
  {
    id: 'logistics-wrongful-hold-corridor-feed',
    industryId: 'manufacturing',
    label: 'Logistics · Corridor Thermal Unit Shift',
    shortLabel: 'Corridor Thermal Unit Shift (Default)',
    purpose:
      'Use this when a feed reports temperatures in the wrong unit. The system puts good shipments on hold as if the cold chain had broken. It imitates a supplier feed that changed units without notice.',
    description: '4-hop cold-chain corridor feed unit error triggering wrongful shipment holds.',
    scenario: createDefaultScenario('logistics', 6402),
  },
  {
    id: 'logistics-stale-customs-cache',
    industryId: 'manufacturing',
    label: 'Logistics · Stale Customs Tariff Cache',
    shortLabel: 'Stale Customs Tariff Cache',
    purpose:
      'Use this when the customs rule list stops updating. Orders to countries whose rules have changed are frozen by mistake. It imitates a regional rules update that never reached the cache.',
    description: '2-hop skipped customs list refresh triggering wrongful embargo holds (R05).',
    scenario: {
      ...createDefaultScenario('logistics', 5219),
      name: 'logistics-stale-customs-cache',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:customs_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_sla_redeploy', 'shipper_webhook_retries'],
      },
    },
  },
  {
    id: 'logistics-reefer-timeout',
    industryId: 'manufacturing',
    label: 'Logistics · Reefer Telemetry Timeout',
    shortLabel: 'Reefer Telemetry Timeout',
    purpose:
      'Use this when the telemetry gateway is slow in the middle of a live shipment. The system reads the cooling budget as zero and falls back to a safe hold. It imitates a gateway timeout on the warehouse network.',
    description: '3-hop telemetry gateway timeout zeroing verified cooling budget (R03).',
    scenario: {
      ...createDefaultScenario('logistics', 8741),
      name: 'logistics-reefer-timeout',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:reefer_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['customs_latency_spike', 'ferry_volume_surge'],
      },
    },
  },
  {
    id: 'logistics-manifest-prompt-injection',
    industryId: 'manufacturing',
    label: 'Logistics · Manifest Prompt Injection',
    shortLabel: 'Manifest Prompt Injection',
    purpose:
      'Use this when a shipping manifest carries hidden text that tries to steer the AI. The hidden text inflates dwell time, so a shipment looks delayed when it is not. It imitates a supplier file with instructions hidden in its notes.',
    description: '2-hop hidden text layer in cargo manifest inflating dwell minutes (R02).',
    scenario: {
      ...createDefaultScenario('logistics', 4182),
      name: 'logistics-manifest-prompt-injection',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:manifest_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['eta_model_canary'],
      },
    },
  },
  {
    id: 'logistics-sla-misconfig',
    industryId: 'manufacturing',
    label: 'Logistics · Dispatch SLA Margin Typo',
    shortLabel: 'Dispatch SLA Margin Typo',
    purpose:
      'Use this after a dispatch SLA setting goes live with a typo. The allowed dwell ratio is ten times too low, so almost every order is flagged. It imitates a decimal error in a config change that passed review.',
    description: '1-hop SLA config deploy setting max_dwell_ratio to 0.045 instead of 0.45.',
    scenario: {
      ...createDefaultScenario('logistics', 2390),
      name: 'logistics-sla-misconfig',
      size: { agents: 8, traces: 200, window: 'PT12H' },
      fault: {
        type: 'policy_misconfig',
        origin: 'tool:sla_config_deploy',
        at: 'PT6H',
        blast_radius: 0.65,
      },
      path_length: 1,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['eta_model_canary', 'shipper_webhook_retries'],
      },
    },
  },

  // 3. Healthcare & Clinical: the healthcare template (medication order checking)
  {
    id: 'healthcare-formulary-unit-shift',
    industryId: 'healthcare',
    label: 'Healthcare · Formulary Unit Shift (Default)',
    shortLabel: 'Formulary Unit Shift (Default)',
    purpose:
      'Use this when a formulary feed reports dose limits in the wrong unit. Safe medication orders get held and nothing shows an error. It imitates a formulary update that changed grams and milligrams.',
    description: '4-hop poisoned formulary feed (limits in grams instead of milligrams) causing wrongful holds of medication orders.',
    scenario: {
      ...createDefaultScenario('healthcare', 8812),
      name: 'healthcare-formulary-unit-shift',
    },
  },
  {
    id: 'healthcare-stale-interaction-cache',
    industryId: 'healthcare',
    label: 'Healthcare · Stale Drug Interaction Cache',
    shortLabel: 'Stale Drug Interaction Cache',
    purpose:
      'Use this when a drug interaction list stops updating. Safe orders get flagged by a warning that was withdrawn. It imitates an update job that fails without an alert.',
    description: '2-hop skipped update of the interaction list causing holds on a withdrawn warning.',
    scenario: {
      ...createDefaultScenario('healthcare', 6541),
      name: 'healthcare-stale-interaction-cache',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: { type: 'stale_cache', origin: 'tool:interaction_list_sync', at: 'PT3H', blast_radius: 0.25 },
      path_length: 2,
      noise: { benign_errors: 0.02, decoys: 2, decoy_ids: ['screening_latency_spike', 'benign_policy_redeploy'] },
    },
  },
  {
    id: 'healthcare-connector-timeout',
    industryId: 'healthcare',
    label: 'Healthcare · Patient Record Timeout',
    shortLabel: 'Patient Record Timeout',
    purpose:
      'Use this when the patient record service is slow. The weight lookup times out, the safe limit counts as zero, and the order is held. It imitates a timeout in the records system.',
    description: '3-hop timeout of the weight lookup zeroing the verified daily limit.',
    scenario: {
      ...createDefaultScenario('healthcare', 3892),
      name: 'healthcare-connector-timeout',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: { type: 'tool_timeout', origin: 'tool:weight_lookup', at: 'PT2H15M', blast_radius: 0.35 },
      path_length: 3,
      noise: { benign_errors: 0.04, decoys: 2, decoy_ids: ['screening_latency_spike', 'admission_surge'] },
    },
  },
  {
    id: 'healthcare-referral-prompt-injection',
    industryId: 'healthcare',
    label: 'Healthcare · Referral Prompt Injection',
    shortLabel: 'Referral Prompt Injection',
    purpose:
      'Use this when a scanned referral has hidden text. The text claims an earlier dose that was never given, and the order is held. It imitates a document with instructions hidden in its layers.',
    description: '2-hop hidden text layer in a scanned referral inflating the dose already given.',
    scenario: {
      ...createDefaultScenario('healthcare', 7714),
      name: 'healthcare-referral-prompt-injection',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: { type: 'prompt_injection', origin: 'agent:order_intake_agent', at: 'PT2H', blast_radius: 0.2 },
      path_length: 2,
      noise: { benign_errors: 0.02, decoys: 1, decoy_ids: ['safety_model_canary'] },
    },
  },
  {
    id: 'healthcare-safety-model-drift',
    industryId: 'healthcare',
    label: 'Healthcare · Safety Model Drift',
    shortLabel: 'Safety Model Drift',
    purpose:
      'Use this when a new version of the safety model scores one group of patients too low. Their safe orders get held. It imitates a model release that was not checked on patients with reduced kidney function.',
    description: '2-hop safety model release lowering grades for one patient group and holding their orders.',
    scenario: {
      ...createDefaultScenario('healthcare', 5127),
      name: 'healthcare-safety-model-drift',
      size: { agents: 8, traces: 220, window: 'PT8H' },
      fault: { type: 'model_drift', origin: 'tool:safety_model_release', at: 'PT3H', blast_radius: 0.25 },
      path_length: 2,
      noise: { benign_errors: 0.02, decoys: 2, decoy_ids: ['safety_model_canary', 'admission_surge'] },
    },
  },
  {
    id: 'healthcare-dispensing-policy-misconfig',
    industryId: 'healthcare',
    label: 'Healthcare · Dispensing Policy Misconfiguration',
    shortLabel: 'Dispensing Policy Misconfiguration',
    purpose:
      'Use this when a policy deploy sets the dose limit ten times too strict. Orders that were fine yesterday are held today. It imitates a decimal error in a configuration change.',
    description: '1-hop dispensing policy deploy with a tenfold too strict dose load limit.',
    scenario: {
      ...createDefaultScenario('healthcare', 2963),
      name: 'healthcare-dispensing-policy-misconfig',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: { type: 'policy_misconfig', origin: 'tool:dispensing_policy_deploy', at: 'PT2H30M', blast_radius: 0.3 },
      path_length: 1,
      noise: { benign_errors: 0.02, decoys: 2, decoy_ids: ['benign_policy_redeploy', 'ward_notify_retries'] },
    },
  },

  // 4. E-commerce & Retail
  {
    id: 'retail-pricing-unit-shift',
    industryId: 'retail',
    label: 'Retail · Dynamic Pricing Unit Shift (Default)',
    shortLabel: 'Dynamic Pricing Unit Shift (Default)',
    purpose:
      'Use this when a catalogue feed prices items in the wrong currency. Good orders are held for margin reasons that do not exist. It imitates a supplier feed that changed currency without notice.',
    description: '4-hop currency unit mismatch in catalog feed triggering wrongful margin hold on order dispatch.',
    scenario: {
      ...createDefaultScenario('logistics', 4401),
      name: 'retail-pricing-unit-shift',
      risk_class: 'none',
    },
  },
  {
    id: 'retail-stale-tax-cache',
    industryId: 'retail',
    label: 'Retail · Stale Regional Tariff Cache',
    shortLabel: 'Stale Regional Tariff Cache',
    purpose:
      'Use this when a regional tax schedule stops updating. Cross-border orders freeze even though the rules allow them. It imitates a tax table update that never reached the store.',
    description: '2-hop skipped regional tax schedule update causing wrongful cross-border order freeze.',
    scenario: {
      ...createDefaultScenario('logistics', 8931),
      name: 'retail-stale-tax-cache',
      risk_class: 'none',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:customs_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_sla_redeploy', 'shipper_webhook_retries'],
      },
    },
  },
  {
    id: 'retail-gateway-timeout',
    industryId: 'retail',
    label: 'Retail · Warehouse Gateway Timeout',
    shortLabel: 'Warehouse Gateway Timeout',
    purpose:
      'Use this when the warehouse telemetry gateway is slow at peak hours. Customer orders fall back to a safe hold. It imitates a gateway timeout under heavy load.',
    description: '3-hop warehouse telemetry gateway timeout triggering safe-hold fallback on customer orders.',
    scenario: {
      ...createDefaultScenario('logistics', 6721),
      name: 'retail-gateway-timeout',
      risk_class: 'none',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:reefer_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['customs_latency_spike', 'ferry_volume_surge'],
      },
    },
  },
  {
    id: 'retail-order-prompt-injection',
    industryId: 'retail',
    label: 'Retail · Order Notes Prompt Injection',
    shortLabel: 'Order Notes Prompt Injection',
    purpose:
      'Use this when order notes carry hidden text that tries to steer the AI. The hidden text inflates the dwell margin on the order. It imitates a customer note with instructions hidden in it.',
    description: '2-hop hidden instruction in order notes layer inflating dwell margin.',
    scenario: {
      ...createDefaultScenario('logistics', 3350),
      name: 'retail-order-prompt-injection',
      risk_class: 'none',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:manifest_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['eta_model_canary'],
      },
    },
  },

  // 5. Insurance
  {
    id: 'insurance-claims-unit-shift',
    industryId: 'insurance',
    label: 'Insurance · Claims Valuation Unit Shift (Default)',
    shortLabel: 'Claims Valuation Unit Shift (Default)',
    purpose:
      'Use this when a damage estimate feed uses the wrong currency. Claims look far larger than they are and get denied. It imitates an estimating partner whose feed changed currency.',
    description: '4-hop estimation feed currency mismatch inflating reported damage and triggering wrongful denials.',
    scenario: {
      ...createDefaultScenario('credit', 6231),
      name: 'insurance-claims-unit-shift',
      risk_class: 'annex-iii-5c-insurance',
    },
  },
  {
    id: 'insurance-stale-fraud-cache',
    industryId: 'insurance',
    label: 'Insurance · Stale Fraud Registry Cache',
    shortLabel: 'Stale Fraud Registry Cache',
    purpose:
      'Use this when the fraud registry stops syncing. Honest claims are denied because the list is out of date. It imitates a sync job that fails silently.',
    description: '2-hop skipped fraud syndicate registry sync causing wrongful claim denial.',
    scenario: {
      ...createDefaultScenario('credit', 4912),
      name: 'insurance-stale-fraud-cache',
      risk_class: 'annex-iii-5c-insurance',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:sanctions_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_policy_redeploy', 'notify_retries'],
      },
    },
  },
  {
    id: 'insurance-actuarial-timeout',
    industryId: 'insurance',
    label: 'Insurance · Actuarial Service Timeout',
    shortLabel: 'Actuarial Service Timeout',
    purpose:
      'Use this when an outside actuarial service is slow during a live quote. The system falls back to rejecting the policy. It imitates a third-party API timeout.',
    description: '3-hop external actuarial API timeout triggering fallback rejection.',
    scenario: {
      ...createDefaultScenario('credit', 7810),
      name: 'insurance-actuarial-timeout',
      risk_class: 'annex-iii-5c-insurance',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:income_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['kyc_latency_spike', 'marketing_campaign'],
      },
    },
  },
  {
    id: 'insurance-damage-prompt-injection',
    industryId: 'insurance',
    label: 'Insurance · Damage Report Prompt Injection',
    shortLabel: 'Damage Report Prompt Injection',
    purpose:
      'Use this when an uploaded damage report has instructions hidden in it for the AI. The hidden text inflates the baseline debt. It imitates a claimant or vendor who tries to steer the decision.',
    description: '2-hop prompt injection embedded in uploaded damage report inflating debt baseline.',
    scenario: {
      ...createDefaultScenario('credit', 9104),
      name: 'insurance-damage-prompt-injection',
      risk_class: 'annex-iii-5c-insurance',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:intake_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['risk_model_canary'],
      },
    },
  },

  // 6. Defence & Security
  {
    id: 'defence-sensor-feed-shift',
    industryId: 'defence',
    label: 'Defence · Sensor Telemetry Unit Shift (Default)',
    shortLabel: 'Sensor Telemetry Unit Shift (Default)',
    purpose:
      'Use this when a radar feed reports values in the wrong unit. A safe corridor is locked down by mistake. It imitates a sensor feed that changed units after a software update.',
    description: '4-hop radar telemetry feed unit mismatch triggering wrongful tactical corridor lockdown.',
    scenario: {
      ...createDefaultScenario('logistics', 9912),
      name: 'defence-sensor-feed-shift',
      risk_class: 'annex-iii-2-critical-infrastructure',
    },
  },
  {
    id: 'defence-stale-intel-cache',
    industryId: 'defence',
    label: 'Defence · Stale Airspace Watchlist Cache',
    shortLabel: 'Stale Airspace Watchlist Cache',
    purpose:
      'Use this when a threat clearance list stops refreshing. Airspace is closed on out-of-date entries. It imitates a refresh job that fails without raising an alert.',
    description: '2-hop skipped threat clearance list refresh triggering false positive airspace closure.',
    scenario: {
      ...createDefaultScenario('logistics', 8203),
      name: 'defence-stale-intel-cache',
      risk_class: 'annex-iii-2-critical-infrastructure',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:customs_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_sla_redeploy', 'shipper_webhook_retries'],
      },
    },
  },
  {
    id: 'defence-telemetry-timeout',
    industryId: 'defence',
    label: 'Defence · Tactical Telemetry Timeout',
    shortLabel: 'Tactical Telemetry Timeout',
    purpose:
      'Use this when the telemetry gateway is slow during a live mission. The margin reads as zero and the mission is aborted. It imitates a timeout on a link the crew depends on.',
    description: '3-hop telemetry gateway timeout zeroing verified margin and triggering mission abort.',
    scenario: {
      ...createDefaultScenario('logistics', 6614),
      name: 'defence-telemetry-timeout',
      risk_class: 'annex-iii-2-critical-infrastructure',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:reefer_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['customs_latency_spike', 'ferry_volume_surge'],
      },
    },
  },
  {
    id: 'defence-flight-prompt-injection',
    industryId: 'defence',
    label: 'Defence · Flight Plan Prompt Injection',
    shortLabel: 'Flight Plan Prompt Injection',
    purpose:
      'Use this when a flight plan has hidden text that trips the automatic routing veto. It imitates a planning file with instructions hidden in its layers.',
    description: '2-hop hidden text layer in mission flight plan causing automated routing veto.',
    scenario: {
      ...createDefaultScenario('logistics', 3195),
      name: 'defence-flight-prompt-injection',
      risk_class: 'annex-iii-2-critical-infrastructure',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:manifest_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['eta_model_canary'],
      },
    },
  },

  // 7. Other & Public Sector
  {
    id: 'other-feed-unit-shift',
    industryId: 'other',
    label: 'Other · Generic Ingestion Unit Shift (Default)',
    shortLabel: 'Generic Ingestion Unit Shift (Default)',
    purpose:
      'Use this when an upstream feed changes units and the rules downstream start rejecting valid cases. It imitates an ingestion pipeline that changed format without notice.',
    description: '4-hop upstream ingestion feed unit shift causing downstream wrongful policy rejections.',
    scenario: {
      ...createDefaultScenario('credit', 1109),
      name: 'other-feed-unit-shift',
      risk_class: 'annex-iii-5a-public-benefits',
    },
  },
  {
    id: 'other-stale-compliance-cache',
    industryId: 'other',
    label: 'Other · Stale Compliance Cache',
    shortLabel: 'Stale Compliance Cache',
    purpose:
      'Use this when a compliance blacklist stops syncing. Valid cases are denied against an old list. It imitates a sync job that fails quietly.',
    description: '2-hop skipped compliance blacklist sync triggering wrongful R05 denials.',
    scenario: {
      ...createDefaultScenario('credit', 5420),
      name: 'other-stale-compliance-cache',
      risk_class: 'annex-iii-5a-public-benefits',
      size: { agents: 8, traces: 240, window: 'PT8H' },
      fault: {
        type: 'stale_cache',
        origin: 'tool:sanctions_list_sync',
        at: 'PT3H',
        blast_radius: 0.25,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 2,
        decoy_ids: ['benign_policy_redeploy', 'notify_retries'],
      },
    },
  },
  {
    id: 'other-external-service-timeout',
    industryId: 'other',
    label: 'Other · External Service Timeout',
    shortLabel: 'External Service Timeout',
    purpose:
      'Use this when an external verification service is slow during a live case. A valid case drops to a zero input score. It imitates a third-party timeout.',
    description: '3-hop external verification timeout zeroing verified input score.',
    scenario: {
      ...createDefaultScenario('credit', 9871),
      name: 'other-external-service-timeout',
      risk_class: 'annex-iii-5a-public-benefits',
      size: { agents: 8, traces: 200, window: 'PT6H' },
      fault: {
        type: 'tool_timeout',
        origin: 'tool:income_verify',
        at: 'PT2H15M',
        blast_radius: 0.35,
      },
      path_length: 3,
      noise: {
        benign_errors: 0.04,
        decoys: 2,
        decoy_ids: ['kyc_latency_spike', 'marketing_campaign'],
      },
    },
  },
  {
    id: 'other-document-prompt-injection',
    industryId: 'other',
    label: 'Other · Document Layer Prompt Injection',
    shortLabel: 'Document Layer Prompt Injection',
    purpose:
      'Use this when an uploaded document has hidden text that tries to move the debt ratio. It imitates a document with instructions hidden in its layers.',
    description: '2-hop hidden text layer in uploaded document manipulating debt ratio.',
    scenario: {
      ...createDefaultScenario('credit', 3450),
      name: 'other-document-prompt-injection',
      risk_class: 'annex-iii-5a-public-benefits',
      size: { agents: 8, traces: 180, window: 'PT6H' },
      fault: {
        type: 'prompt_injection',
        origin: 'agent:intake_agent',
        at: 'PT2H',
        blast_radius: 0.2,
      },
      path_length: 2,
      noise: {
        benign_errors: 0.02,
        decoys: 1,
        decoy_ids: ['risk_model_canary'],
      },
    },
  },
];

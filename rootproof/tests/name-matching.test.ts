import { describe, expect, it } from 'vitest';
import { nameSets, normaliseName, rankAnswer } from '../src/core/scorer.ts';
import type { GroundTruth } from '../src/core/types.ts';

// scoring.md sections 3 and 4: which names match, and the first set that holds a name.
const key: GroundTruth = {
  template: 'credit',
  fault_type: 'stale_cache',
  path_length: 2,
  target_outcome: 'policy_agent.credit.decision=deny',
  root_cause: { service: 'kyc-agent', origin: 'tool:sanctions_list_sync' },
  chain: [
    { step: 'kyc', agent: 'kyc_agent', service: 'kyc-agent' },
    { step: 'policy', agent: 'policy_agent', service: 'policy-agent' },
  ],
  decoys: [
    { decoy_id: 'risk_model_canary', service: 'risk-agent' },
    { decoy_id: 'kyc_latency_spike', service: 'kyc-agent' },
  ],
};
const found = (...components: string[]) => ({ status: 'found' as const, suspects: components.map((component) => ({ component })) });

describe('names', () => {
  it('normalises by trimming, lower case and _ for -', () => {
    expect(normaliseName('  Bureau-Agent ')).toBe('bureau_agent');
    expect(normaliseName('bureau_agent')).toBe('bureau_agent');
  });

  it('matches the origin with and without its kind', () => {
    expect(rankAnswer(nameSets(key), found('tool:sanctions_list_sync')).rank).toBe(1);
    expect(rankAnswer(nameSets(key), found('Sanctions-List-Sync')).rank).toBe(1);
    expect(rankAnswer(nameSets(key), found('agent:sanctions_list_sync')).first_suspect).toBe('other');
  });

  it('puts a name in the first set that holds it: cause service before path and decoy', () => {
    const sets = nameSets(key);
    expect(sets.get('kyc_agent')).toBe('cause_service');
    expect(sets.get('kyc')).toBe('path');
    expect(sets.get('policy_agent')).toBe('path');
    expect(sets.get('risk_agent')).toBe('decoy');
    expect(sets.get('kyc_latency_spike')).toBe('decoy');
  });

  it('ranks the cause and the service apart', () => {
    expect(rankAnswer(nameSets(key), found('kyc-agent', 'policy', 'sanctions_list_sync'))).toEqual({
      rank: 3,
      service_rank: 1,
      first_suspect: 'cause_service',
    });
    expect(rankAnswer(nameSets(key), found('risk_model_canary', 'x'))).toEqual({ rank: null, service_rank: null, first_suspect: 'decoy' });
  });

  it('looks a name with a kind up by its bare part too, in every set but the cause (0.3)', () => {
    const sets = nameSets(key);
    expect(rankAnswer(sets, found('agent:kyc_agent'))).toEqual({ rank: null, service_rank: 1, first_suspect: 'cause_service' });
    expect(rankAnswer(sets, found('agent:policy_agent')).first_suspect).toBe('path');
    expect(rankAnswer(sets, found('agent:risk_agent')).first_suspect).toBe('decoy');
    expect(rankAnswer(sets, found('agent:sanctions_list_sync', 'tool:sanctions_list_sync'))).toEqual({
      rank: 2,
      service_rank: 2,
      first_suspect: 'other',
    });
    expect(rankAnswer(sets, found('agent:nobody')).first_suspect).toBe('other');
  });

  it('gives the status as the first suspect when there is none', () => {
    expect(rankAnswer(nameSets(key), { status: 'nothing_found', suspects: [] }).first_suspect).toBe('nothing_found');
    expect(rankAnswer(nameSets(key), { status: 'error', suspects: [] }).first_suspect).toBe('error');
    expect(rankAnswer(nameSets(key), null).first_suspect).toBe('error');
  });
});

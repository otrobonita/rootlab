import { describe, expect, it } from 'vitest';
import validateScorecard from '../src/cli/generated/scorecard-schema.validate.js';

// The compiled validator of schema/scorecard.schema.json (spec §4.1): a public scorecard holds splits, issues and rows; a
// held-out one holds none of them and no index arguments, which can list the faults.
const share = (count: number, total: number) => ({ count, total, share: count / total, wilson_95: [0, 1] });
const figures = () => ({
  with_cause: {
    n: 8,
    ac_at_1: share(8, 8),
    ac_at_3: share(8, 8),
    mrr: 1,
    service_ac_at_1: share(8, 8),
    service_ac_at_3: share(8, 8),
    service_mrr: 1,
    on_the_path: share(0, 8),
    misled: share(0, 8),
    other: share(0, 8),
    nothing_found: share(0, 8),
    error: share(0, 8),
  },
  negative_controls: { all: { n: 0, false_alarms: null, error: null }, by_arm: {} },
});

const publicCard = () => ({
  scorecard_version: '0.1',
  scoring_version: '0.2',
  answer_version: '0.1',
  tool: { name: 'example-tool', version: '1.0' },
  adapter: null,
  scorer: { name: 'rootproof', version: 'abc1234' },
  bundles_provenance: {
    bundle_count: 8,
    bundles_sha256: 'a'.repeat(64),
    generator_versions: ['1.0.0'],
    index_version: '1.0',
    index_args: ['--templates', 'credit'],
  },
  dataset: { name: 'example', kind: 'public', fair_test_assumed: true },
  unseen_faults: null,
  totals: figures(),
  splits: { by_template: {}, by_fault_type: {}, by_path_length: {}, by_size: {}, by_noise: {} },
  issues: { missing_answers: [], invalid_answers: [], ignored_extra_answers: [] },
  rows: [],
});

const heldOutCard = () => {
  const { splits: _s, issues: _i, rows: _r, unseen_faults: _u, ...rest } = publicCard();
  const { index_args: _a, ...provenance } = rest.bundles_provenance;
  return { ...rest, bundles_provenance: provenance, dataset: { name: 'set-a', kind: 'held-out', fair_test_assumed: true } };
};

describe('scorecard schema', () => {
  it('accepts a public scorecard', () => {
    expect(validateScorecard(publicCard())).toBe(true);
  });

  it('refuses a public scorecard without rows', () => {
    const { rows: _r, ...card } = publicCard();
    expect(validateScorecard(card)).toBe(false);
  });

  it('accepts a held-out scorecard with totals only', () => {
    expect(validateScorecard(heldOutCard())).toBe(true);
  });

  it('refuses a held-out scorecard with index_args', () => {
    const card = heldOutCard();
    expect(validateScorecard({ ...card, bundles_provenance: { ...card.bundles_provenance, index_args: ['--faults', 'x'] } })).toBe(false);
  });

  it('refuses a held-out scorecard with rows or splits', () => {
    expect(validateScorecard({ ...heldOutCard(), rows: [] })).toBe(false);
    expect(validateScorecard({ ...heldOutCard(), splits: publicCard().splits })).toBe(false);
  });
});

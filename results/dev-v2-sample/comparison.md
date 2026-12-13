# Comparison

Set: rootplant-dev-v2-sample (public), hash `e31c714dcf54199aace1584bed52df949a19ab5d0a539029a5bae7406dc23789`, made by Rootplant 2.0.0; scoring.md 0.3.

Tools whose 95 % intervals overlap, directly or through another tool, share a tier: the data cannot tell them apart, so they have no order within it.

| Scorecard | Tool | Adapter | Scorer | MRR |
|---|---|---|---|---|
| rootproof-baseline-rank-corr 2.1.0 | rootproof-baseline-rank-corr 2.1.0 | none | rootproof 2.2.0 | 0.5132 |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | scipy 1.15.3 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.5257 |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | causal-learn 0.1.4.8 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.2292 |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | dowhy 0.14 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.6806 |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | econml 0.17.1 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.4278 |

## AC@1

Higher is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.3750 (9 of 24) [0.2116, 0.5729] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.3750 (9 of 24) [0.2116, 0.5729] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.2083 (5 of 24) [0.0924, 0.4047] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6250 (15 of 24) [0.4271, 0.7884] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2917 (7 of 24) [0.1491, 0.4917] |

## AC@3

Higher is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.5833 (14 of 24) [0.3883, 0.7553] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.6250 (15 of 24) [0.4271, 0.7884] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.2500 (6 of 24) [0.1200, 0.4490] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.7500 (18 of 24) [0.5510, 0.8800] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.5000 (12 of 24) [0.3143, 0.6857] |

## Service AC@1

Higher is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.4583 (11 of 24) [0.2789, 0.6493] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.4583 (11 of 24) [0.2789, 0.6493] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.2083 (5 of 24) [0.0924, 0.4047] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6250 (15 of 24) [0.4271, 0.7884] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2917 (7 of 24) [0.1491, 0.4917] |

## Service AC@3

Higher is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.7500 (18 of 24) [0.5510, 0.8800] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.7083 (17 of 24) [0.5083, 0.8509] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.3750 (9 of 24) [0.2116, 0.5729] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.7917 (19 of 24) [0.5953, 0.9076] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.5833 (14 of 24) [0.3883, 0.7553] |

## On the path

Higher is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.2917 (7 of 24) [0.1491, 0.4917] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.2917 (7 of 24) [0.1491, 0.4917] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0833 (2 of 24) [0.0232, 0.2585] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2917 (7 of 24) [0.1491, 0.4917] |

## Misled

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- econml 0.17.1 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.3333 (8 of 24) [0.1797, 0.5329] |

## Nothing found

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |

## Error

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 24) [0.0000, 0.1380] |

## False alarms

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 1.0000 (6 of 6) [0.6097, 1.0000] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.8333 (5 of 6) [0.4365, 0.9699] |

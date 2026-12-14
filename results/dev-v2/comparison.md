# Comparison

Set: rootplant-dev-v2 (public), hash `2cbfa703086879c3cebc6648b8cf9fb874c229b624d88981519fc6eb8b4b2a69`, made by Rootplant 2.0.0; scoring.md 0.3.

Tools whose 95 % intervals overlap, directly or through another tool, share a tier: the data cannot tell them apart, so they have no order within it.

| Scorecard | Tool | Adapter | Scorer | MRR |
|---|---|---|---|---|
| rootproof-baseline-rank-corr 2.1.0 | rootproof-baseline-rank-corr 2.1.0 | none | rootproof 2.2.1 | 0.5063 |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | scipy 1.15.3 | rootproof-python-adapter 0.1.0 | rootproof 2.2.1 | 0.5158 |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | causal-learn 0.1.4.8 | rootproof-python-adapter 0.1.0 | rootproof 2.2.1 | 0.2114 |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | dowhy 0.14 | rootproof-python-adapter 0.1.0 | rootproof 2.2.1 | 0.5347 |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | econml 0.17.1 | rootproof-python-adapter 0.1.0 | rootproof 2.2.1 | 0.3845 |

## AC@1

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.3472 (75 of 216) [0.2869, 0.4129] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.3519 (76 of 216) [0.2913, 0.4176] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.1389 (30 of 216) [0.0991, 0.1913] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.4815 (104 of 216) [0.4158, 0.5479] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2037 (44 of 216) [0.1554, 0.2624] |

## AC@3

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.5880 (127 of 216) [0.5213, 0.6515] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.6157 (133 of 216) [0.5494, 0.6780] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.2963 (64 of 216) [0.2394, 0.3603] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5926 (128 of 216) [0.5260, 0.6559] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.4630 (100 of 216) [0.3977, 0.5295] |

## Service AC@1

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.4120 (89 of 216) [0.3485, 0.4787] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.4306 (93 of 216) [0.3663, 0.4972] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.1759 (38 of 216) [0.1309, 0.2322] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5139 (111 of 216) [0.4476, 0.5797] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2454 (53 of 216) [0.1928, 0.3069] |

## Service AC@3

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.6667 (144 of 216) [0.6014, 0.7261] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.6852 (148 of 216) [0.6205, 0.7434] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.3704 (80 of 216) [0.3088, 0.4365] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6343 (137 of 216) [0.5682, 0.6956] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.5417 (117 of 216) [0.4751, 0.6068] |

## On the path

Higher is better. Tiers from the better end:

- econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.3287 (71 of 216) [0.2695, 0.3939] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.3241 (70 of 216) [0.2652, 0.3891] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0648 (14 of 216) [0.0390, 0.1058] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.1204 (26 of 216) [0.0835, 0.1705] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2593 (56 of 216) [0.2054, 0.3215] |

## Misled

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- econml 0.17.1 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0093 (2 of 216) [0.0025, 0.0331] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0093 (2 of 216) [0.0025, 0.0331] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2731 (59 of 216) [0.2181, 0.3361] |

## Nothing found

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0139 (3 of 216) [0.0047, 0.0400] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0093 (2 of 216) [0.0025, 0.0331] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |

## Error

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 216) [0.0000, 0.0175] |

## False alarms

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.1.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.1.0 | 0.5000 (9 of 18) [0.2903, 0.7097] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.5000 (9 of 18) [0.2903, 0.7097] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 1.0000 (18 of 18) [0.8241, 1.0000] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5556 (10 of 18) [0.3372, 0.7544] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.8889 (16 of 18) [0.6720, 0.9690] |

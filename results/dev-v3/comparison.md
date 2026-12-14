# Comparison

Set: rootplant-dev-v3 (public), hash `7174c7f839da73b9c7cec223bef5c5d6e699852028868cc35faa4c65bdcef74b`, made by Rootplant 2.2.0; scoring.md 0.3.

Tools whose 95 % intervals overlap, directly or through another tool, share a tier: the data cannot tell them apart, so they have no order within it.

| Scorecard | Tool | Adapter | Scorer | MRR |
|---|---|---|---|---|
| rootproof-baseline-rank-corr 2.2.0 | rootproof-baseline-rank-corr 2.2.0 | none | rootproof 2.2.0 | 0.5665 |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | scipy 1.15.3 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.5763 |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | causal-learn 0.1.4.8 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.2319 |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | dowhy 0.14 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.6120 |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | econml 0.17.1 | rootproof-python-adapter 0.1.0 | rootproof 2.2.0 | 0.4467 |

## AC@1

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0
- rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- econml 0.17.1 via rootproof-python-adapter 0.1.0
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.3972 (143 of 360) [0.3480, 0.4486] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.4083 (147 of 360) [0.3588, 0.4598] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.1694 (61 of 360) [0.1342, 0.2116] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5806 (209 of 360) [0.5290, 0.6304] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2611 (94 of 360) [0.2184, 0.3088] |

## AC@3

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.6778 (244 of 360) [0.6278, 0.7240] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.7028 (253 of 360) [0.6536, 0.7476] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.3083 (111 of 360) [0.2629, 0.3579] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6472 (233 of 360) [0.5965, 0.6948] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.5694 (205 of 360) [0.5178, 0.6196] |

## Service AC@1

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0
- rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- econml 0.17.1 via rootproof-python-adapter 0.1.0
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.4528 (163 of 360) [0.4021, 0.5044] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.5028 (181 of 360) [0.4514, 0.5541] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.2139 (77 of 360) [0.1747, 0.2592] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6222 (224 of 360) [0.5711, 0.6708] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.3306 (119 of 360) [0.2840, 0.3807] |

## Service AC@3

Higher is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.7472 (269 of 360) [0.6999, 0.7893] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.7778 (280 of 360) [0.7320, 0.8177] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.3778 (136 of 360) [0.3292, 0.4289] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.6889 (248 of 360) [0.6393, 0.7345] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.6417 (231 of 360) [0.5909, 0.6895] |

## On the path

Higher is better. Tiers from the better end:

- rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.3194 (115 of 360) [0.2734, 0.3693] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.3389 (122 of 360) [0.2919, 0.3893] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.1278 (46 of 360) [0.0972, 0.1662] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.1472 (53 of 360) [0.1143, 0.1875] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2194 (79 of 360) [0.1798, 0.2650] |

## Misled

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- econml 0.17.1 via rootproof-python-adapter 0.1.0

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0194 (7 of 360) [0.0095, 0.0396] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0056 (2 of 360) [0.0015, 0.0200] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.2694 (97 of 360) [0.2262, 0.3175] |

## Nothing found

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0083 (3 of 360) [0.0028, 0.0242] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0083 (3 of 360) [0.0028, 0.0242] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |

## Error

Lower is better. Tiers from the better end:

- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, dowhy 0.14 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.0000 (0 of 360) [0.0000, 0.0106] |

## False alarms

Lower is better. Tiers from the better end:

- dowhy 0.14 via rootproof-python-adapter 0.1.0, rootproof-baseline-rank-corr 2.2.0, scipy 1.15.3 via rootproof-python-adapter 0.1.0 (overlapping)
- causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0, econml 0.17.1 via rootproof-python-adapter 0.1.0 (overlapping)

| Scorecard | Share (count) [95 % Wilson] |
|---|---|
| rootproof-baseline-rank-corr 2.2.0 | 0.5278 (38 of 72) [0.4140, 0.6387] |
| scipy 1.15.3 via rootproof-python-adapter 0.1.0 | 0.5139 (37 of 72) [0.4007, 0.6257] |
| causal-learn 0.1.4.8 via rootproof-python-adapter 0.1.0 | 0.9583 (69 of 72) [0.8845, 0.9857] |
| dowhy 0.14 via rootproof-python-adapter 0.1.0 | 0.5556 (40 of 72) [0.4409, 0.6646] |
| econml 0.17.1 via rootproof-python-adapter 0.1.0 | 0.8611 (62 of 72) [0.7629, 0.9228] |

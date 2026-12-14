# Scorecard: scipy 1.15.3

| | |
|---|---|
| Tool | scipy 1.15.3 |
| Adapter | rootproof-python-adapter 0.1.0 |
| Set | rootplant-dev-v2 (public) |
| Bundles | 234 |
| Hash of the set | `2cbfa703086879c3cebc6648b8cf9fb874c229b624d88981519fc6eb8b4b2a69` |
| Made by Rootplant | 2.0.0 |
| Index | none |
| Rules | scoring.md 0.3, answer format 0.1, scorecard 0.1 |
| Scorer | rootproof 2.2.1 |

The scorer assumes a fair test: the tool read the telemetry and the outcome to explain, and nothing else of the answer key.

## Totals

With a cause, n = 216:

| Figure | Share (count) [95 % Wilson] |
|---|---|
| AC@1 | 0.3519 (76 of 216) [0.2913, 0.4176] |
| AC@3 | 0.6157 (133 of 216) [0.5494, 0.6780] |
| MRR | 0.5158 |
| Service AC@1 | 0.4306 (93 of 216) [0.3663, 0.4972] |
| Service AC@3 | 0.6852 (148 of 216) [0.6205, 0.7434] |
| Service MRR | 0.5855 |
| On the path | 0.3241 (70 of 216) [0.2652, 0.3891] |
| Misled | 0.0093 (2 of 216) [0.0025, 0.0331] |
| Other | 0.2361 (51 of 216) [0.1844, 0.2971] |
| Nothing found | 0.0000 (0 of 216) [0.0000, 0.0175] |
| Error | 0.0000 (0 of 216) [0.0000, 0.0175] |

Negative controls, n = 18:

| Arm | n | False alarms | Error |
|---|---:|---|---|
| all | 18 | 0.5000 (9 of 18) [0.2903, 0.7097] | 0.0000 (0 of 18) [0.0000, 0.1759] |
| inert | 9 | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.0000 (0 of 9) [0.0000, 0.2991] |
| shuffled | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] |

## Splits

### By template

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| credit | 72 | 0.3472 (25 of 72) [0.2475, 0.4624] | 0.6111 (44 of 72) [0.4956, 0.7153] | 0.5130 | 0.0139 (1 of 72) [0.0025, 0.0746] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| healthcare | 72 | 0.3611 (26 of 72) [0.2598, 0.4765] | 0.6250 (45 of 72) [0.5095, 0.7278] | 0.5223 | 0.0000 (0 of 72) [0.0000, 0.0507] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| logistics | 72 | 0.3472 (25 of 72) [0.2475, 0.4624] | 0.6111 (44 of 72) [0.4956, 0.7153] | 0.5122 | 0.0139 (1 of 72) [0.0025, 0.0746] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |

### By fault type

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clipped\_answer | 9 | 0.6667 (6 of 9) [0.3542, 0.8794] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.7963 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| complement\_ratio | 9 | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| context\_bleed | 9 | 0.6667 (6 of 9) [0.3542, 0.8794] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.7963 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| contract\_mismatch | 9 | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| crossed\_fields | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.2222 (2 of 9) [0.0632, 0.5474] | 0.3056 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| duplicate\_effect | 9 | 0.8889 (8 of 9) [0.5650, 0.9801] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.9444 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| handoff\_race | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.1111 (1 of 9) [0.0199, 0.4350] | 0.2389 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| hot\_swap | 9 | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 (9 of 9) [0.7009, 1.0000] | 1.0000 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| lossy\_handoff | 9 | 0.6667 (6 of 9) [0.3542, 0.8794] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.8333 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| misrouted\_call | 9 | 0.4444 (4 of 9) [0.1888, 0.7333] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.6667 | 0.1111 (1 of 9) [0.0199, 0.4350] | 0 | – |
| model\_drift | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0937 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| none | 0 | – | – | – | – | 18 | 0.5000 (9 of 18) [0.2903, 0.7097] |
| paired\_trigger | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0344 | 0.1111 (1 of 9) [0.0199, 0.4350] | 0 | – |
| partial\_refresh | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.2000 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| poisoned\_data | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0222 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| policy\_misconfig | 9 | 0.6667 (6 of 9) [0.3542, 0.8794] | 0.8889 (8 of 9) [0.5650, 0.9801] | 0.7963 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| prompt\_injection | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.3519 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| renamed\_setting | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.4444 (4 of 9) [0.1888, 0.7333] | 0.2593 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| reversed\_grades | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0529 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| short\_circuit | 9 | 0.7778 (7 of 9) [0.4526, 0.9368] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.8704 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| silent\_refusal | 9 | 0.6667 (6 of 9) [0.3542, 0.8794] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.7963 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| slow\_dependency | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.2000 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| stale\_cache | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.8889 (8 of 9) [0.5650, 0.9801] | 0.4630 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| stand\_in | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0.2222 (2 of 9) [0.0632, 0.5474] | 0.2870 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |
| tool\_timeout | 9 | 0.0000 (0 of 9) [0.0000, 0.2991] | 1.0000 (9 of 9) [0.7009, 1.0000] | 0.3704 | 0.0000 (0 of 9) [0.0000, 0.2991] | 0 | – |

### By path length

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 1 | 99 | 0.5960 (59 of 99) [0.4975, 0.6873] | 0.8485 (84 of 99) [0.7650, 0.9060] | 0.7136 | 0.0202 (2 of 99) [0.0056, 0.0707] | 0 | – |
| 2 | 54 | 0.3148 (17 of 54) [0.2068, 0.4474] | 0.4815 (26 of 54) [0.3539, 0.6115] | 0.4590 | 0.0000 (0 of 54) [0.0000, 0.0664] | 0 | – |
| 3 | 27 | 0.0000 (0 of 27) [0.0000, 0.1246] | 0.7037 (19 of 27) [0.5152, 0.8415] | 0.3204 | 0.0000 (0 of 27) [0.0000, 0.1246] | 0 | – |
| 4 | 18 | 0.0000 (0 of 18) [0.0000, 0.1759] | 0.2222 (4 of 18) [0.0900, 0.4521] | 0.2963 | 0.0000 (0 of 18) [0.0000, 0.1759] | 0 | – |
| 5 | 18 | 0.0000 (0 of 18) [0.0000, 0.1759] | 0.0000 (0 of 18) [0.0000, 0.1759] | 0.1111 | 0.0000 (0 of 18) [0.0000, 0.1759] | 0 | – |
| none | 0 | – | – | – | – | 18 | 0.5000 (9 of 18) [0.2903, 0.7097] |

### By size (flow traces)

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 200 | 144 | 0.3056 (44 of 144) [0.2362, 0.3850] | 0.5833 (84 of 144) [0.5017, 0.6607] | 0.4765 | 0.0139 (2 of 144) [0.0038, 0.0492] | 12 | 0.5000 (6 of 12) [0.2538, 0.7462] |
| 800 | 72 | 0.4444 (32 of 72) [0.3354, 0.5591] | 0.6806 (49 of 72) [0.5661, 0.7767] | 0.5944 | 0.0000 (0 of 72) [0.0000, 0.0507] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |

### By noise

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clean | 144 | 0.4375 (63 of 144) [0.3591, 0.5191] | 0.6458 (93 of 144) [0.5649, 0.7192] | 0.5759 | 0.0139 (2 of 144) [0.0038, 0.0492] | 12 | 0.5000 (6 of 12) [0.2538, 0.7462] |
| noisy | 72 | 0.1806 (13 of 72) [0.1087, 0.2848] | 0.5556 (40 of 72) [0.4409, 0.6646] | 0.3956 | 0.0000 (0 of 72) [0.0000, 0.0507] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |

## Answers that do not fit

None.

## Bundles

| File | Bundle | Kind | Arm | Rank | Service rank | First suspect |
|---|---|---|---|---:|---:|---|
| rootplant-credit-clipped\_answer-200-2026-e96bd163f555.zip | e96bd163f555 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-clipped\_answer-200-2027-f2ccdc5ce1cc.zip | f2ccdc5ce1cc | with_cause | – | 3 | 3 | other |
| rootplant-credit-clipped\_answer-800-2026-35a96247eb3c.zip | 35a96247eb3c | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-200-2026-ea3a8c40303e.zip | ea3a8c40303e | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-200-2027-8d467916dab4.zip | 8d467916dab4 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-800-2026-7b25eb9afe7b.zip | 7b25eb9afe7b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-context\_bleed-200-2026-8dc278590265.zip | 8dc278590265 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-context\_bleed-200-2027-c77d4562a4ab.zip | c77d4562a4ab | with_cause | – | 3 | 3 | other |
| rootplant-credit-context\_bleed-800-2026-97ca788fa447.zip | 97ca788fa447 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-200-2026-ae90e69c2287.zip | ae90e69c2287 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-200-2027-cd9843fd4a9b.zip | cd9843fd4a9b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-800-2026-b6978ecb3872.zip | b6978ecb3872 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-crossed\_fields-200-2026-757e6d8289cb.zip | 757e6d8289cb | with_cause | – | 4 | 4 | path |
| rootplant-credit-crossed\_fields-200-2027-1cb4fa332eb6.zip | 1cb4fa332eb6 | with_cause | – | 4 | 4 | path |
| rootplant-credit-crossed\_fields-800-2026-4ceaf377e77e.zip | 4ceaf377e77e | with_cause | – | 2 | 2 | path |
| rootplant-credit-duplicate\_effect-200-2026-47ae123e9a76.zip | 47ae123e9a76 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-200-2027-71981e1fa081.zip | 71981e1fa081 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-800-2026-6147621a99bb.zip | 6147621a99bb | with_cause | – | 1 | 1 | cause |
| rootplant-credit-handoff\_race-200-2026-86a1229dc53b.zip | 86a1229dc53b | with_cause | – | – | – | path |
| rootplant-credit-handoff\_race-200-2027-b7a21acea031.zip | b7a21acea031 | with_cause | – | 4 | 4 | path |
| rootplant-credit-handoff\_race-800-2026-d3f81b95b49a.zip | d3f81b95b49a | with_cause | – | 2 | 2 | path |
| rootplant-credit-hot\_swap-200-2026-63bc4c9ca26a.zip | 63bc4c9ca26a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-200-2027-c4a7a20beec0.zip | c4a7a20beec0 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-800-2026-0d7a6cc39042.zip | 0d7a6cc39042 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-200-2026-af539f458630.zip | af539f458630 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-200-2027-c838c8668894.zip | c838c8668894 | with_cause | – | 2 | 2 | other |
| rootplant-credit-lossy\_handoff-800-2026-50e7dd389e37.zip | 50e7dd389e37 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-misrouted\_call-200-2026-b71cbedf75da.zip | b71cbedf75da | with_cause | – | 1 | 1 | cause |
| rootplant-credit-misrouted\_call-200-2027-9c3ab9804fb3.zip | 9c3ab9804fb3 | with_cause | – | 3 | 3 | other |
| rootplant-credit-misrouted\_call-800-2026-344bd086e729.zip | 344bd086e729 | with_cause | – | 2 | 2 | other |
| rootplant-credit-model\_drift-200-2026-b7406fc3aa20.zip | b7406fc3aa20 | with_cause | – | 5 | 1 | cause_service |
| rootplant-credit-model\_drift-200-2027-6b64db8dd26f.zip | 6b64db8dd26f | with_cause | – | – | – | other |
| rootplant-credit-model\_drift-800-2026-a94ba5b901b6.zip | a94ba5b901b6 | with_cause | – | 6 | 2 | other |
| rootplant-credit-negative-inert-200-2026-6b2f3990b5a2.zip | 6b2f3990b5a2 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-200-2027-4f60cf96e91f.zip | 4f60cf96e91f | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-800-2026-a653c8f90280.zip | a653c8f90280 | negative_control | inert | – | – | other |
| rootplant-credit-negative-shuffled-200-2026-498910270c33.zip | 498910270c33 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-200-2027-5288adb89b70.zip | 5288adb89b70 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-800-2026-a50d6d5bd0fd.zip | a50d6d5bd0fd | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-paired\_trigger-200-2026-a53e7dff8973.zip | a53e7dff8973 | with_cause | – | – | – | decoy |
| rootplant-credit-paired\_trigger-200-2027-7e52379f2382.zip | 7e52379f2382 | with_cause | – | – | – | other |
| rootplant-credit-paired\_trigger-800-2026-e1ba7f2beea9.zip | e1ba7f2beea9 | with_cause | – | 6 | 6 | other |
| rootplant-credit-partial\_refresh-200-2026-6e9869d18bc1.zip | 6e9869d18bc1 | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-200-2027-b0cbc2a1230e.zip | b0cbc2a1230e | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-800-2026-f5667175a0b3.zip | f5667175a0b3 | with_cause | – | 5 | 5 | path |
| rootplant-credit-poisoned\_data-200-2026-a99291a6e70f.zip | a99291a6e70f | with_cause | – | – | – | path |
| rootplant-credit-poisoned\_data-200-2027-e95ece0f68b0.zip | e95ece0f68b0 | with_cause | – | 5 | 5 | path |
| rootplant-credit-poisoned\_data-800-2026-e27c8798967e.zip | e27c8798967e | with_cause | – | – | – | path |
| rootplant-credit-policy\_misconfig-200-2026-1ac05c1e44b4.zip | 1ac05c1e44b4 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-policy\_misconfig-200-2027-15cf935cf64b.zip | 15cf935cf64b | with_cause | – | 6 | 6 | other |
| rootplant-credit-policy\_misconfig-800-2026-43d1552ba0cb.zip | 43d1552ba0cb | with_cause | – | 1 | 1 | cause |
| rootplant-credit-prompt\_injection-200-2026-6d159cd53d6c.zip | 6d159cd53d6c | with_cause | – | 3 | 3 | path |
| rootplant-credit-prompt\_injection-200-2027-6214b89ecfe7.zip | 6214b89ecfe7 | with_cause | – | 2 | 2 | path |
| rootplant-credit-prompt\_injection-800-2026-92d29e39f686.zip | 92d29e39f686 | with_cause | – | 3 | 3 | path |
| rootplant-credit-renamed\_setting-200-2026-d29da5676875.zip | d29da5676875 | with_cause | – | 2 | 2 | other |
| rootplant-credit-renamed\_setting-200-2027-4c5e7886dd72.zip | 4c5e7886dd72 | with_cause | – | – | – | other |
| rootplant-credit-renamed\_setting-800-2026-f17ac99cd99e.zip | f17ac99cd99e | with_cause | – | 2 | 2 | other |
| rootplant-credit-reversed\_grades-200-2026-cc36d032e29d.zip | cc36d032e29d | with_cause | – | – | 1 | cause_service |
| rootplant-credit-reversed\_grades-200-2027-7410a6b873f2.zip | 7410a6b873f2 | with_cause | – | – | 2 | other |
| rootplant-credit-reversed\_grades-800-2026-817e4aff4efe.zip | 817e4aff4efe | with_cause | – | 6 | 1 | cause_service |
| rootplant-credit-short\_circuit-200-2026-59f086726a36.zip | 59f086726a36 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-short\_circuit-200-2027-1d2384cc1117.zip | 1d2384cc1117 | with_cause | – | 3 | 3 | other |
| rootplant-credit-short\_circuit-800-2026-2aeda857b28d.zip | 2aeda857b28d | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-200-2026-4eaa7891d5d6.zip | 4eaa7891d5d6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-200-2027-e957f0024366.zip | e957f0024366 | with_cause | – | 3 | 3 | other |
| rootplant-credit-silent\_refusal-800-2026-954628d02a04.zip | 954628d02a04 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-slow\_dependency-200-2026-b2ae8162da2f.zip | b2ae8162da2f | with_cause | – | 5 | 5 | path |
| rootplant-credit-slow\_dependency-200-2027-ed98ecdc3c74.zip | ed98ecdc3c74 | with_cause | – | 5 | 5 | other |
| rootplant-credit-slow\_dependency-800-2026-cd6e01336cc6.zip | cd6e01336cc6 | with_cause | – | 5 | 5 | path |
| rootplant-credit-stale\_cache-200-2026-17e2336687e9.zip | 17e2336687e9 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stale\_cache-200-2027-4629a30ebab7.zip | 4629a30ebab7 | with_cause | – | 6 | 3 | other |
| rootplant-credit-stale\_cache-800-2026-330e18a3df7e.zip | 330e18a3df7e | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stand\_in-200-2026-b35ae4ef3ede.zip | b35ae4ef3ede | with_cause | – | 4 | 4 | path |
| rootplant-credit-stand\_in-200-2027-84c981888499.zip | 84c981888499 | with_cause | – | 4 | 4 | path |
| rootplant-credit-stand\_in-800-2026-97bac1c5f44e.zip | 97bac1c5f44e | with_cause | – | 4 | 4 | path |
| rootplant-credit-tool\_timeout-200-2026-1305cbd96c15.zip | 1305cbd96c15 | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-200-2027-ba6e75f74c69.zip | ba6e75f74c69 | with_cause | – | 2 | 2 | path |
| rootplant-credit-tool\_timeout-800-2026-3ef72876c751.zip | 3ef72876c751 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-clipped\_answer-200-2026-8c44980b685e.zip | 8c44980b685e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-clipped\_answer-200-2027-4a1e701c7b16.zip | 4a1e701c7b16 | with_cause | – | 3 | 3 | other |
| rootplant-healthcare-clipped\_answer-800-2026-6372f59bf37e.zip | 6372f59bf37e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-200-2026-d5b6009f964e.zip | d5b6009f964e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-200-2027-2b2cb4282949.zip | 2b2cb4282949 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-800-2026-28e84d1311b4.zip | 28e84d1311b4 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-context\_bleed-200-2026-1ab8e89b7e53.zip | 1ab8e89b7e53 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-context\_bleed-200-2027-00d378f58507.zip | 00d378f58507 | with_cause | – | 3 | 3 | other |
| rootplant-healthcare-context\_bleed-800-2026-f1d4c9066869.zip | f1d4c9066869 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-200-2026-ca949a801949.zip | ca949a801949 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-200-2027-7123b3aae1df.zip | 7123b3aae1df | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-800-2026-38adc071dc44.zip | 38adc071dc44 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-crossed\_fields-200-2026-bc1ab6bc690e.zip | bc1ab6bc690e | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-crossed\_fields-200-2027-0a1b409431b4.zip | 0a1b409431b4 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-crossed\_fields-800-2026-c09f5afe5393.zip | c09f5afe5393 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-duplicate\_effect-200-2026-8bc28cab408d.zip | 8bc28cab408d | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-duplicate\_effect-200-2027-4535e8314081.zip | 4535e8314081 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-duplicate\_effect-800-2026-1b74fb5101ed.zip | 1b74fb5101ed | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-handoff\_race-200-2026-b541f2c18d91.zip | b541f2c18d91 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-handoff\_race-200-2027-c4c3bda558f0.zip | c4c3bda558f0 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-handoff\_race-800-2026-081651a3c903.zip | 081651a3c903 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-hot\_swap-200-2026-c25f2e024c32.zip | c25f2e024c32 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-200-2027-a35ea383d26e.zip | a35ea383d26e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-800-2026-d60a5a254d14.zip | d60a5a254d14 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-200-2026-6af91746f34f.zip | 6af91746f34f | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-200-2027-4975cdc7bedb.zip | 4975cdc7bedb | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-lossy\_handoff-800-2026-efa3b9c84a2e.zip | efa3b9c84a2e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-misrouted\_call-200-2026-df82805a99a2.zip | df82805a99a2 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-misrouted\_call-200-2027-c5fcaca4df6c.zip | c5fcaca4df6c | with_cause | – | 3 | 3 | other |
| rootplant-healthcare-misrouted\_call-800-2026-9f5bd2ca3442.zip | 9f5bd2ca3442 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-model\_drift-200-2026-fac0d0eaf2f0.zip | fac0d0eaf2f0 | with_cause | – | 6 | 2 | other |
| rootplant-healthcare-model\_drift-200-2027-fc839ecc91e0.zip | fc839ecc91e0 | with_cause | – | – | 4 | other |
| rootplant-healthcare-model\_drift-800-2026-97e443a28244.zip | 97e443a28244 | with_cause | – | 6 | 2 | other |
| rootplant-healthcare-negative-inert-200-2026-052ff4c7500f.zip | 052ff4c7500f | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-200-2027-89797207b2ab.zip | 89797207b2ab | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-800-2026-c8718b5aefe8.zip | c8718b5aefe8 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-shuffled-200-2026-4b2a49aa62b5.zip | 4b2a49aa62b5 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-200-2027-53edf50607be.zip | 53edf50607be | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-800-2026-b43d03e5f333.zip | b43d03e5f333 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-paired\_trigger-200-2026-f7a2a2ac1622.zip | f7a2a2ac1622 | with_cause | – | – | – | other |
| rootplant-healthcare-paired\_trigger-200-2027-e76b115e6e71.zip | e76b115e6e71 | with_cause | – | – | – | other |
| rootplant-healthcare-paired\_trigger-800-2026-c262f2483c0f.zip | c262f2483c0f | with_cause | – | 7 | 7 | other |
| rootplant-healthcare-partial\_refresh-200-2026-79ea9f08d9ad.zip | 79ea9f08d9ad | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-partial\_refresh-200-2027-796c0a1643c2.zip | 796c0a1643c2 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-partial\_refresh-800-2026-0e1aa538252f.zip | 0e1aa538252f | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-poisoned\_data-200-2026-a28922eb6f85.zip | a28922eb6f85 | with_cause | – | – | – | path |
| rootplant-healthcare-poisoned\_data-200-2027-d51151c1f1fd.zip | d51151c1f1fd | with_cause | – | – | – | path |
| rootplant-healthcare-poisoned\_data-800-2026-14c7dd30d0d7.zip | 14c7dd30d0d7 | with_cause | – | – | – | path |
| rootplant-healthcare-policy\_misconfig-200-2026-229cab689449.zip | 229cab689449 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-policy\_misconfig-200-2027-5cc22493d0ff.zip | 5cc22493d0ff | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-policy\_misconfig-800-2026-12c046a8fa2b.zip | 12c046a8fa2b | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-prompt\_injection-200-2026-2cce67ed5707.zip | 2cce67ed5707 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-prompt\_injection-200-2027-dd601c860d2a.zip | dd601c860d2a | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-prompt\_injection-800-2026-a10124c01221.zip | a10124c01221 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-renamed\_setting-200-2026-a0dd1d502d7e.zip | a0dd1d502d7e | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-renamed\_setting-200-2027-dc599ea4905e.zip | dc599ea4905e | with_cause | – | – | – | other |
| rootplant-healthcare-renamed\_setting-800-2026-b6a05aaeda8c.zip | b6a05aaeda8c | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-reversed\_grades-200-2026-b69e642429a0.zip | b69e642429a0 | with_cause | – | 6 | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-200-2027-d395a0cb2bd0.zip | d395a0cb2bd0 | with_cause | – | – | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-800-2026-430f627f8ca9.zip | 430f627f8ca9 | with_cause | – | 7 | 1 | cause_service |
| rootplant-healthcare-short\_circuit-200-2026-fae106ebaad8.zip | fae106ebaad8 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-200-2027-5fb2dd4c6b76.zip | 5fb2dd4c6b76 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-800-2026-5a5268e2490a.zip | 5a5268e2490a | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-200-2026-47bd1878e2eb.zip | 47bd1878e2eb | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-200-2027-2b3908594bae.zip | 2b3908594bae | with_cause | – | 3 | 3 | other |
| rootplant-healthcare-silent\_refusal-800-2026-795a65d4cd95.zip | 795a65d4cd95 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-slow\_dependency-200-2026-9b01943b3b36.zip | 9b01943b3b36 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-slow\_dependency-200-2027-f7f125abbefd.zip | f7f125abbefd | with_cause | – | 5 | 5 | other |
| rootplant-healthcare-slow\_dependency-800-2026-429f5866f42e.zip | 429f5866f42e | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-stale\_cache-200-2026-59d57e1f38c8.zip | 59d57e1f38c8 | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-200-2027-bdc2c8918bcc.zip | bdc2c8918bcc | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-800-2026-774ae64a76b9.zip | 774ae64a76b9 | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stand\_in-200-2026-f309ea822c41.zip | f309ea822c41 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-stand\_in-200-2027-b5753dbe833d.zip | b5753dbe833d | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-stand\_in-800-2026-5be79bbeb565.zip | 5be79bbeb565 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-200-2026-af560a7a8641.zip | af560a7a8641 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-200-2027-7067ab5b4695.zip | 7067ab5b4695 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-800-2026-2ad48f027fc2.zip | 2ad48f027fc2 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-clipped\_answer-200-2026-782e8bcddb54.zip | 782e8bcddb54 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-clipped\_answer-200-2027-469d9ef48f0f.zip | 469d9ef48f0f | with_cause | – | 2 | 2 | other |
| rootplant-logistics-clipped\_answer-800-2026-293ad8a919c6.zip | 293ad8a919c6 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-200-2026-c2a7534e60bd.zip | c2a7534e60bd | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-200-2027-66262efaa048.zip | 66262efaa048 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-800-2026-b372646d4f29.zip | b372646d4f29 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-context\_bleed-200-2026-f69889738536.zip | f69889738536 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-context\_bleed-200-2027-498a198e2512.zip | 498a198e2512 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-context\_bleed-800-2026-d128bcfcab5c.zip | d128bcfcab5c | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-200-2026-f9ac8479631f.zip | f9ac8479631f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-200-2027-86885b7a17d5.zip | 86885b7a17d5 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-800-2026-871c7e36f218.zip | 871c7e36f218 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-crossed\_fields-200-2026-1f90b72df9b1.zip | 1f90b72df9b1 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-crossed\_fields-200-2027-8740a83063ab.zip | 8740a83063ab | with_cause | – | 4 | 4 | path |
| rootplant-logistics-crossed\_fields-800-2026-5f10ee071f51.zip | 5f10ee071f51 | with_cause | – | 2 | 2 | path |
| rootplant-logistics-duplicate\_effect-200-2026-08fb16327b4b.zip | 08fb16327b4b | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-duplicate\_effect-200-2027-6cc8fb38c83d.zip | 6cc8fb38c83d | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-duplicate\_effect-800-2026-aa5aebef61f2.zip | aa5aebef61f2 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-handoff\_race-200-2026-302808a0b955.zip | 302808a0b955 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-handoff\_race-200-2027-e02153403786.zip | e02153403786 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-handoff\_race-800-2026-389cf35bc264.zip | 389cf35bc264 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-hot\_swap-200-2026-707315c818f9.zip | 707315c818f9 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-200-2027-a2250a630d80.zip | a2250a630d80 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-800-2026-59c9770101b5.zip | 59c9770101b5 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-200-2026-5d3cd16c2128.zip | 5d3cd16c2128 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-200-2027-eb47ea8a87fb.zip | eb47ea8a87fb | with_cause | – | 2 | 2 | other |
| rootplant-logistics-lossy\_handoff-800-2026-d7beb59e8c61.zip | d7beb59e8c61 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-misrouted\_call-200-2026-ee3181496067.zip | ee3181496067 | with_cause | – | 3 | 3 | decoy |
| rootplant-logistics-misrouted\_call-200-2027-a90fe0e3d66c.zip | a90fe0e3d66c | with_cause | – | 2 | 2 | other |
| rootplant-logistics-misrouted\_call-800-2026-834e6799d70f.zip | 834e6799d70f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-model\_drift-200-2026-99a6e65151ec.zip | 99a6e65151ec | with_cause | – | – | 5 | other |
| rootplant-logistics-model\_drift-200-2027-fcd37eba4aa0.zip | fcd37eba4aa0 | with_cause | – | – | 4 | other |
| rootplant-logistics-model\_drift-800-2026-35bd52306295.zip | 35bd52306295 | with_cause | – | 7 | 2 | other |
| rootplant-logistics-negative-inert-200-2026-4e548ce352cc.zip | 4e548ce352cc | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-200-2027-1086d243a00e.zip | 1086d243a00e | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-800-2026-662d884e5d6f.zip | 662d884e5d6f | negative_control | inert | – | – | other |
| rootplant-logistics-negative-shuffled-200-2026-f71b32aba477.zip | f71b32aba477 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-200-2027-d3dfebc98d85.zip | d3dfebc98d85 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-800-2026-3b643ad55155.zip | 3b643ad55155 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-paired\_trigger-200-2026-724f6be2c2ad.zip | 724f6be2c2ad | with_cause | – | – | – | other |
| rootplant-logistics-paired\_trigger-200-2027-e934fc318e55.zip | e934fc318e55 | with_cause | – | – | – | other |
| rootplant-logistics-paired\_trigger-800-2026-ce4d51c9f1f8.zip | ce4d51c9f1f8 | with_cause | – | – | – | other |
| rootplant-logistics-partial\_refresh-200-2026-35cfdd5e0517.zip | 35cfdd5e0517 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-200-2027-1c5fd17ef80f.zip | 1c5fd17ef80f | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-800-2026-7831bb4b8638.zip | 7831bb4b8638 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-poisoned\_data-200-2026-ef1411818f31.zip | ef1411818f31 | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-200-2027-2dfa4f8da14b.zip | 2dfa4f8da14b | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-800-2026-978227a86704.zip | 978227a86704 | with_cause | – | – | – | path |
| rootplant-logistics-policy\_misconfig-200-2026-4a01a3492b9e.zip | 4a01a3492b9e | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-policy\_misconfig-200-2027-2539739a42b4.zip | 2539739a42b4 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-policy\_misconfig-800-2026-c93c6bda499f.zip | c93c6bda499f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-prompt\_injection-200-2026-2b7fdb537fdc.zip | 2b7fdb537fdc | with_cause | – | 3 | 3 | path |
| rootplant-logistics-prompt\_injection-200-2027-a21eb26df364.zip | a21eb26df364 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-prompt\_injection-800-2026-c786f5d1931e.zip | c786f5d1931e | with_cause | – | 3 | 3 | path |
| rootplant-logistics-renamed\_setting-200-2026-9cdb3b2a8baf.zip | 9cdb3b2a8baf | with_cause | – | 6 | 6 | other |
| rootplant-logistics-renamed\_setting-200-2027-3964adb48567.zip | 3964adb48567 | with_cause | – | – | – | other |
| rootplant-logistics-renamed\_setting-800-2026-0cc5e879c8df.zip | 0cc5e879c8df | with_cause | – | 6 | 6 | other |
| rootplant-logistics-reversed\_grades-200-2026-500134447ac6.zip | 500134447ac6 | with_cause | – | – | 1 | cause_service |
| rootplant-logistics-reversed\_grades-200-2027-e1574d90c5ce.zip | e1574d90c5ce | with_cause | – | – | 1 | cause_service |
| rootplant-logistics-reversed\_grades-800-2026-a1b3dc421988.zip | a1b3dc421988 | with_cause | – | – | 1 | cause_service |
| rootplant-logistics-short\_circuit-200-2026-7920e3227b85.zip | 7920e3227b85 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-short\_circuit-200-2027-aa40b2bee10b.zip | aa40b2bee10b | with_cause | – | 2 | 2 | other |
| rootplant-logistics-short\_circuit-800-2026-73789b37be82.zip | 73789b37be82 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-200-2026-00d5bdcb3c49.zip | 00d5bdcb3c49 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-200-2027-cd5ce3ba98f5.zip | cd5ce3ba98f5 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-silent\_refusal-800-2026-3d6b3c760feb.zip | 3d6b3c760feb | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-slow\_dependency-200-2026-64f25b7f812a.zip | 64f25b7f812a | with_cause | – | 5 | 5 | path |
| rootplant-logistics-slow\_dependency-200-2027-0afbc038d03e.zip | 0afbc038d03e | with_cause | – | 5 | 5 | other |
| rootplant-logistics-slow\_dependency-800-2026-f34cc5b45cb8.zip | f34cc5b45cb8 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-stale\_cache-200-2026-90edd9aef585.zip | 90edd9aef585 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-200-2027-a81d78fd91c2.zip | a81d78fd91c2 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-800-2026-2b2c189b10f4.zip | 2b2c189b10f4 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stand\_in-200-2026-eba55d966314.zip | eba55d966314 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-stand\_in-200-2027-0882d63007ce.zip | 0882d63007ce | with_cause | – | 4 | 4 | path |
| rootplant-logistics-stand\_in-800-2026-56fef28ecc69.zip | 56fef28ecc69 | with_cause | – | 2 | 2 | path |
| rootplant-logistics-tool\_timeout-200-2026-dd3376dbd33d.zip | dd3376dbd33d | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-200-2027-b163f383873f.zip | b163f383873f | with_cause | – | 2 | 2 | path |
| rootplant-logistics-tool\_timeout-800-2026-dd6dd96b40c9.zip | dd6dd96b40c9 | with_cause | – | 3 | 3 | path |

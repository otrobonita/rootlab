# Scorecard: scipy 1.15.3

| | |
|---|---|
| Tool | scipy 1.15.3 |
| Adapter | rootproof-python-adapter 0.1.0 |
| Set | rootplant-dev-v3 (public) |
| Bundles | 432 |
| Hash of the set | `7174c7f839da73b9c7cec223bef5c5d6e699852028868cc35faa4c65bdcef74b` |
| Made by Rootplant | 2.2.0 |
| Index | none |
| Rules | scoring.md 0.3, answer format 0.1, scorecard 0.1 |
| Scorer | rootproof 2.2.1 |

The scorer assumes a fair test: the tool read the telemetry and the outcome to explain, and nothing else of the answer key.

## Totals

With a cause, n = 360:

| Figure | Share (count) [95 % Wilson] |
|---|---|
| AC@1 | 0.4083 (147 of 360) [0.3588, 0.4598] |
| AC@3 | 0.7028 (253 of 360) [0.6536, 0.7476] |
| MRR | 0.5763 |
| Service AC@1 | 0.5028 (181 of 360) [0.4514, 0.5541] |
| Service AC@3 | 0.7778 (280 of 360) [0.7320, 0.8177] |
| Service MRR | 0.6500 |
| On the path | 0.3389 (122 of 360) [0.2919, 0.3893] |
| Misled | 0.0194 (7 of 360) [0.0095, 0.0396] |
| Other | 0.1389 (50 of 360) [0.1070, 0.1784] |
| Nothing found | 0.0000 (0 of 360) [0.0000, 0.0106] |
| Error | 0.0000 (0 of 360) [0.0000, 0.0106] |

Negative controls, n = 72:

| Arm | n | False alarms | Error |
|---|---:|---|---|
| all | 72 | 0.5139 (37 of 72) [0.4007, 0.6257] | 0.0000 (0 of 72) [0.0000, 0.0507] |
| inert | 36 | 1.0000 (36 of 36) [0.9036, 1.0000] | 0.0000 (0 of 36) [0.0000, 0.0964] |
| shuffled | 36 | 0.0278 (1 of 36) [0.0049, 0.1417] | 0.0000 (0 of 36) [0.0000, 0.0964] |

## Splits

### By template

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| credit | 120 | 0.4167 (50 of 120) [0.3324, 0.5061] | 0.7083 (85 of 120) [0.6216, 0.7822] | 0.5769 | 0.0167 (2 of 120) [0.0046, 0.0587] | 24 | 0.5417 (13 of 24) [0.3507, 0.7211] |
| healthcare | 120 | 0.4083 (49 of 120) [0.3246, 0.4978] | 0.7000 (84 of 120) [0.6128, 0.7747] | 0.5829 | 0.0417 (5 of 120) [0.0179, 0.0938] | 24 | 0.5000 (12 of 24) [0.3143, 0.6857] |
| logistics | 120 | 0.4000 (48 of 120) [0.3168, 0.4894] | 0.7000 (84 of 120) [0.6128, 0.7747] | 0.5692 | 0.0000 (0 of 120) [0.0000, 0.0310] | 24 | 0.5000 (12 of 24) [0.3143, 0.6857] |

### By fault type

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clipped\_answer | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| complement\_ratio | 15 | 0.8667 (13 of 15) [0.6212, 0.9626] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.9333 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| context\_bleed | 15 | 0.4667 (7 of 15) [0.2481, 0.6988] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.7000 | 0.1333 (2 of 15) [0.0374, 0.3788] | 0 | – |
| contract\_mismatch | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| crossed\_fields | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.6667 (10 of 15) [0.4171, 0.8482] | 0.3278 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| duplicate\_effect | 15 | 0.8667 (13 of 15) [0.6212, 0.9626] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.9333 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| handoff\_race | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0667 (1 of 15) [0.0119, 0.2982] | 0.2556 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| hot\_swap | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| lossy\_handoff | 15 | 0.8000 (12 of 15) [0.5481, 0.9295] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.9000 | 0.0667 (1 of 15) [0.0119, 0.2982] | 0 | – |
| misrouted\_call | 15 | 0.2667 (4 of 15) [0.1090, 0.5195] | 0.8000 (12 of 15) [0.5481, 0.9295] | 0.5389 | 0.1333 (2 of 15) [0.0374, 0.3788] | 0 | – |
| model\_drift | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.2000 (3 of 15) [0.0705, 0.4519] | 0.2046 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| none | 0 | – | – | – | – | 72 | 0.5139 (37 of 72) [0.4007, 0.6257] |
| paired\_trigger | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0667 (1 of 15) [0.0119, 0.2982] | 0.0968 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| partial\_refresh | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.1978 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| poisoned\_data | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0333 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| policy\_misconfig | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| prompt\_injection | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.3778 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| renamed\_setting | 15 | 0.5333 (8 of 15) [0.3012, 0.7519] | 0.9333 (14 of 15) [0.7018, 0.9881] | 0.7389 | 0.1333 (2 of 15) [0.0374, 0.3788] | 0 | – |
| reversed\_grades | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.1494 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| short\_circuit | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| silent\_refusal | 15 | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 (15 of 15) [0.7961, 1.0000] | 1.0000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| slow\_dependency | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.3333 (5 of 15) [0.1518, 0.5829] | 0.2611 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| stale\_cache | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.5000 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| stand\_in | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0.8000 (12 of 15) [0.5481, 0.9295] | 0.3500 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |
| tool\_timeout | 15 | 0.0000 (0 of 15) [0.0000, 0.2039] | 1.0000 (15 of 15) [0.7961, 1.0000] | 0.3333 | 0.0000 (0 of 15) [0.0000, 0.2039] | 0 | – |

### By path length

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 1 | 165 | 0.7333 (121 of 165) [0.6611, 0.7949] | 0.8909 (147 of 165) [0.8342, 0.9299] | 0.8159 | 0.0424 (7 of 165) [0.0207, 0.0850] | 0 | – |
| 2 | 90 | 0.2889 (26 of 90) [0.2054, 0.3896] | 0.5889 (53 of 90) [0.4856, 0.6849] | 0.4970 | 0.0000 (0 of 90) [0.0000, 0.0409] | 0 | – |
| 3 | 45 | 0.0000 (0 of 45) [0.0000, 0.0787] | 0.6889 (31 of 45) [0.5434, 0.8047] | 0.3222 | 0.0000 (0 of 45) [0.0000, 0.0787] | 0 | – |
| 4 | 30 | 0.0000 (0 of 30) [0.0000, 0.1135] | 0.7333 (22 of 30) [0.5555, 0.8582] | 0.3389 | 0.0000 (0 of 30) [0.0000, 0.1135] | 0 | – |
| 5 | 30 | 0.0000 (0 of 30) [0.0000, 0.1135] | 0.0000 (0 of 30) [0.0000, 0.1135] | 0.1156 | 0.0000 (0 of 30) [0.0000, 0.1135] | 0 | – |
| none | 0 | – | – | – | – | 72 | 0.5139 (37 of 72) [0.4007, 0.6257] |

### By size (flow traces)

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 400 | 288 | 0.4063 (117 of 288) [0.3511, 0.4638] | 0.7049 (203 of 288) [0.6498, 0.7546] | 0.5763 | 0.0243 (7 of 288) [0.0118, 0.0493] | 72 | 0.5139 (37 of 72) [0.4007, 0.6257] |
| 800 | 72 | 0.4167 (30 of 72) [0.3099, 0.5319] | 0.6944 (50 of 72) [0.5805, 0.7887] | 0.5766 | 0.0000 (0 of 72) [0.0000, 0.0507] | 0 | – |

### By noise

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clean | 288 | 0.3854 (111 of 288) [0.3311, 0.4428] | 0.6910 (199 of 288) [0.6354, 0.7415] | 0.5605 | 0.0243 (7 of 288) [0.0118, 0.0493] | 72 | 0.5139 (37 of 72) [0.4007, 0.6257] |
| noisy | 72 | 0.5000 (36 of 72) [0.3875, 0.6125] | 0.7500 (54 of 72) [0.6391, 0.8356] | 0.6397 | 0.0000 (0 of 72) [0.0000, 0.0507] | 0 | – |

## Answers that do not fit

None.

## Bundles

| File | Bundle | Kind | Arm | Rank | Service rank | First suspect |
|---|---|---|---|---:|---:|---|
| rootplant-credit-clipped\_answer-400-3031-440bd72c97f9.zip | 440bd72c97f9 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-clipped\_answer-400-3032-13133d583a0b.zip | 13133d583a0b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-clipped\_answer-400-3033-154b5e900bde.zip | 154b5e900bde | with_cause | – | 1 | 1 | cause |
| rootplant-credit-clipped\_answer-400-3042-08f065abe28d.zip | 08f065abe28d | with_cause | – | 1 | 1 | cause |
| rootplant-credit-clipped\_answer-800-3051-6686b6c10a4e.zip | 6686b6c10a4e | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-400-3031-92bb1aa7d0e6.zip | 92bb1aa7d0e6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-400-3032-758101506f2a.zip | 758101506f2a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-400-3033-47034dd41c1e.zip | 47034dd41c1e | with_cause | – | 2 | 2 | path |
| rootplant-credit-complement\_ratio-400-3042-23041fee25c8.zip | 23041fee25c8 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-complement\_ratio-800-3051-cbc084c71e7b.zip | cbc084c71e7b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-context\_bleed-400-3031-a5c7874ec842.zip | a5c7874ec842 | with_cause | – | 2 | 2 | other |
| rootplant-credit-context\_bleed-400-3032-6b00fc455d1b.zip | 6b00fc455d1b | with_cause | – | 3 | 3 | decoy |
| rootplant-credit-context\_bleed-400-3033-137c8cf81919.zip | 137c8cf81919 | with_cause | – | 2 | 2 | other |
| rootplant-credit-context\_bleed-400-3042-e7d573758477.zip | e7d573758477 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-context\_bleed-800-3051-41e2a44e1920.zip | 41e2a44e1920 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-400-3031-ccb70710aa79.zip | ccb70710aa79 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-400-3032-aadcb590fe17.zip | aadcb590fe17 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-400-3033-eb2032135b42.zip | eb2032135b42 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-400-3042-92ec529235a0.zip | 92ec529235a0 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-800-3051-bc3b2e7cc2d2.zip | bc3b2e7cc2d2 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-crossed\_fields-400-3031-5cc52aa304fd.zip | 5cc52aa304fd | with_cause | – | 4 | 4 | path |
| rootplant-credit-crossed\_fields-400-3032-fe81498fdfd9.zip | fe81498fdfd9 | with_cause | – | 4 | 4 | path |
| rootplant-credit-crossed\_fields-400-3033-6785dfc494c5.zip | 6785dfc494c5 | with_cause | – | 3 | 3 | path |
| rootplant-credit-crossed\_fields-400-3042-f804e82f03e0.zip | f804e82f03e0 | with_cause | – | 3 | 3 | path |
| rootplant-credit-crossed\_fields-800-3051-1babb1e62cbd.zip | 1babb1e62cbd | with_cause | – | 3 | 3 | path |
| rootplant-credit-duplicate\_effect-400-3031-4d6bc3b0ce4a.zip | 4d6bc3b0ce4a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-400-3032-210a1a377bfc.zip | 210a1a377bfc | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-400-3033-158b792e6d80.zip | 158b792e6d80 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-400-3042-886ec63072bd.zip | 886ec63072bd | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-800-3051-ff49a48fd02c.zip | ff49a48fd02c | with_cause | – | 1 | 1 | cause |
| rootplant-credit-handoff\_race-400-3031-bef98e783f61.zip | bef98e783f61 | with_cause | – | 4 | 4 | path |
| rootplant-credit-handoff\_race-400-3032-feeaaa85c47a.zip | feeaaa85c47a | with_cause | – | 3 | 3 | path |
| rootplant-credit-handoff\_race-400-3033-008be6f029be.zip | 008be6f029be | with_cause | – | 4 | 4 | path |
| rootplant-credit-handoff\_race-400-3042-63a0e2387cba.zip | 63a0e2387cba | with_cause | – | 4 | 4 | path |
| rootplant-credit-handoff\_race-800-3051-e480a3aa857f.zip | e480a3aa857f | with_cause | – | 4 | 4 | path |
| rootplant-credit-hot\_swap-400-3031-518183be60c4.zip | 518183be60c4 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-400-3032-f64df6494afd.zip | f64df6494afd | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-400-3033-189cd18d1fb4.zip | 189cd18d1fb4 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-400-3042-456cb97eac4b.zip | 456cb97eac4b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-800-3051-5f21a54b029d.zip | 5f21a54b029d | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-400-3031-492cc16a6eb7.zip | 492cc16a6eb7 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-400-3032-e948529d18c6.zip | e948529d18c6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-400-3033-694f98cef3a6.zip | 694f98cef3a6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-400-3042-2ad94ea978ae.zip | 2ad94ea978ae | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-800-3051-053af747a8c1.zip | 053af747a8c1 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-misrouted\_call-400-3031-e61fb772bfe4.zip | e61fb772bfe4 | with_cause | – | 4 | 4 | other |
| rootplant-credit-misrouted\_call-400-3032-433b0bf39485.zip | 433b0bf39485 | with_cause | – | 3 | 3 | decoy |
| rootplant-credit-misrouted\_call-400-3033-6c003b15731a.zip | 6c003b15731a | with_cause | – | 3 | 3 | other |
| rootplant-credit-misrouted\_call-400-3042-0e4122dfb6f7.zip | 0e4122dfb6f7 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-misrouted\_call-800-3051-cd26c9c0d673.zip | cd26c9c0d673 | with_cause | – | 2 | 2 | other |
| rootplant-credit-model\_drift-400-3031-e109a84d1e35.zip | e109a84d1e35 | with_cause | – | 4 | 2 | other |
| rootplant-credit-model\_drift-400-3032-2523ed6b6118.zip | 2523ed6b6118 | with_cause | – | 7 | 2 | other |
| rootplant-credit-model\_drift-400-3033-27b5bee27ab7.zip | 27b5bee27ab7 | with_cause | – | 3 | 1 | cause_service |
| rootplant-credit-model\_drift-400-3042-eb8589dc5f85.zip | eb8589dc5f85 | with_cause | – | 8 | 3 | other |
| rootplant-credit-model\_drift-800-3051-f30e548d6d5f.zip | f30e548d6d5f | with_cause | – | 6 | 2 | other |
| rootplant-credit-negative-inert-400-3101-dfe0b2e82460.zip | dfe0b2e82460 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3102-1238680dc093.zip | 1238680dc093 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3103-3475c5851d4c.zip | 3475c5851d4c | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3104-7ac6adcc8fec.zip | 7ac6adcc8fec | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3105-efb1c719fd0d.zip | efb1c719fd0d | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3106-35c07ac20060.zip | 35c07ac20060 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3107-798cf056d4c2.zip | 798cf056d4c2 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3108-245055986611.zip | 245055986611 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3109-b23d61861c56.zip | b23d61861c56 | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3110-9a93d099ba8a.zip | 9a93d099ba8a | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3111-b0bff774c22e.zip | b0bff774c22e | negative_control | inert | – | – | other |
| rootplant-credit-negative-inert-400-3112-6c6e7ac0a15a.zip | 6c6e7ac0a15a | negative_control | inert | – | – | other |
| rootplant-credit-negative-shuffled-400-3101-7b001510f5da.zip | 7b001510f5da | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3102-04b3ccce27b9.zip | 04b3ccce27b9 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3103-094181fcab93.zip | 094181fcab93 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3104-5b0fd8ca6b80.zip | 5b0fd8ca6b80 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3105-902faae4843b.zip | 902faae4843b | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3106-b3d8f0a1ef1a.zip | b3d8f0a1ef1a | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3107-193df36345ad.zip | 193df36345ad | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3108-e4aef527ca5d.zip | e4aef527ca5d | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3109-a3f9b5121e50.zip | a3f9b5121e50 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3110-4ac5215ebcfa.zip | 4ac5215ebcfa | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3111-022910ec31fa.zip | 022910ec31fa | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-negative-shuffled-400-3112-90321a81ba2f.zip | 90321a81ba2f | negative_control | shuffled | – | – | other |
| rootplant-credit-paired\_trigger-400-3031-4602ac52daf3.zip | 4602ac52daf3 | with_cause | – | 6 | 6 | other |
| rootplant-credit-paired\_trigger-400-3032-f962e2368756.zip | f962e2368756 | with_cause | – | – | – | other |
| rootplant-credit-paired\_trigger-400-3033-0972baa3aa79.zip | 0972baa3aa79 | with_cause | – | 7 | 7 | other |
| rootplant-credit-paired\_trigger-400-3042-54187c29aa18.zip | 54187c29aa18 | with_cause | – | – | – | other |
| rootplant-credit-paired\_trigger-800-3051-461ad72301fb.zip | 461ad72301fb | with_cause | – | – | – | other |
| rootplant-credit-partial\_refresh-400-3031-d4f56ee32c91.zip | d4f56ee32c91 | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-400-3032-31876d4aa5e6.zip | 31876d4aa5e6 | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-400-3033-3d86099724e8.zip | 3d86099724e8 | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-400-3042-bff3bd673475.zip | bff3bd673475 | with_cause | – | 5 | 5 | path |
| rootplant-credit-partial\_refresh-800-3051-2fc5fce78e1b.zip | 2fc5fce78e1b | with_cause | – | 5 | 5 | path |
| rootplant-credit-poisoned\_data-400-3031-d5d824f36f5d.zip | d5d824f36f5d | with_cause | – | 6 | 6 | path |
| rootplant-credit-poisoned\_data-400-3032-c8fa88a7472d.zip | c8fa88a7472d | with_cause | – | – | – | path |
| rootplant-credit-poisoned\_data-400-3033-35b4bf73f978.zip | 35b4bf73f978 | with_cause | – | – | – | path |
| rootplant-credit-poisoned\_data-400-3042-459990a1882b.zip | 459990a1882b | with_cause | – | – | – | path |
| rootplant-credit-poisoned\_data-800-3051-8783a303aa2b.zip | 8783a303aa2b | with_cause | – | – | 6 | path |
| rootplant-credit-policy\_misconfig-400-3031-ab6ce8d08e30.zip | ab6ce8d08e30 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-policy\_misconfig-400-3032-883aadde6ed3.zip | 883aadde6ed3 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-policy\_misconfig-400-3033-dc7ca505aac6.zip | dc7ca505aac6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-policy\_misconfig-400-3042-e4744796e36f.zip | e4744796e36f | with_cause | – | 1 | 1 | cause |
| rootplant-credit-policy\_misconfig-800-3051-bf1467a9729c.zip | bf1467a9729c | with_cause | – | 1 | 1 | cause |
| rootplant-credit-prompt\_injection-400-3031-d133adb5dd69.zip | d133adb5dd69 | with_cause | – | 3 | 3 | path |
| rootplant-credit-prompt\_injection-400-3032-e3d09eba4a5f.zip | e3d09eba4a5f | with_cause | – | 3 | 3 | path |
| rootplant-credit-prompt\_injection-400-3033-216ef360e96c.zip | 216ef360e96c | with_cause | – | 3 | 3 | path |
| rootplant-credit-prompt\_injection-400-3042-2e6c7642aa92.zip | 2e6c7642aa92 | with_cause | – | 2 | 2 | path |
| rootplant-credit-prompt\_injection-800-3051-307f95846de2.zip | 307f95846de2 | with_cause | – | 3 | 3 | path |
| rootplant-credit-renamed\_setting-400-3031-de81c2f5405a.zip | de81c2f5405a | with_cause | – | 2 | 2 | other |
| rootplant-credit-renamed\_setting-400-3032-d72121df748b.zip | d72121df748b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-renamed\_setting-400-3033-13d48aa5f591.zip | 13d48aa5f591 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-renamed\_setting-400-3042-22f5e94cd7b7.zip | 22f5e94cd7b7 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-renamed\_setting-800-3051-a8e772fcee34.zip | a8e772fcee34 | with_cause | – | 4 | 4 | other |
| rootplant-credit-reversed\_grades-400-3031-290be3692f96.zip | 290be3692f96 | with_cause | – | 6 | 1 | cause_service |
| rootplant-credit-reversed\_grades-400-3032-4ade17d12356.zip | 4ade17d12356 | with_cause | – | 6 | 1 | cause_service |
| rootplant-credit-reversed\_grades-400-3033-1049f2ee1cfb.zip | 1049f2ee1cfb | with_cause | – | 4 | 1 | cause_service |
| rootplant-credit-reversed\_grades-400-3042-180c0a2483b3.zip | 180c0a2483b3 | with_cause | – | – | 1 | cause_service |
| rootplant-credit-reversed\_grades-800-3051-83730308f98e.zip | 83730308f98e | with_cause | – | 6 | 1 | cause_service |
| rootplant-credit-short\_circuit-400-3031-ef377558fa5c.zip | ef377558fa5c | with_cause | – | 1 | 1 | cause |
| rootplant-credit-short\_circuit-400-3032-0ec36229ba28.zip | 0ec36229ba28 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-short\_circuit-400-3033-3bc92cee484a.zip | 3bc92cee484a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-short\_circuit-400-3042-d68848f6552e.zip | d68848f6552e | with_cause | – | 1 | 1 | cause |
| rootplant-credit-short\_circuit-800-3051-d730567a2dd4.zip | d730567a2dd4 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-400-3031-4927680c296d.zip | 4927680c296d | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-400-3032-efd8293e01fc.zip | efd8293e01fc | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-400-3033-1b26f9f1662a.zip | 1b26f9f1662a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-400-3042-aab6dbff1e0b.zip | aab6dbff1e0b | with_cause | – | 1 | 1 | cause |
| rootplant-credit-silent\_refusal-800-3051-0a3846c17623.zip | 0a3846c17623 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-slow\_dependency-400-3031-3f935b315313.zip | 3f935b315313 | with_cause | – | 3 | 3 | path |
| rootplant-credit-slow\_dependency-400-3032-11b5edd5c879.zip | 11b5edd5c879 | with_cause | – | 5 | 5 | path |
| rootplant-credit-slow\_dependency-400-3033-88ccffca12ae.zip | 88ccffca12ae | with_cause | – | 5 | 5 | path |
| rootplant-credit-slow\_dependency-400-3042-04e53b2eacf2.zip | 04e53b2eacf2 | with_cause | – | 3 | 3 | other |
| rootplant-credit-slow\_dependency-800-3051-54ac8cc0acba.zip | 54ac8cc0acba | with_cause | – | 3 | 3 | path |
| rootplant-credit-stale\_cache-400-3031-1d9ecd0315a0.zip | 1d9ecd0315a0 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stale\_cache-400-3032-c40be5387a55.zip | c40be5387a55 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stale\_cache-400-3033-504fa51cc95f.zip | 504fa51cc95f | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stale\_cache-400-3042-df7fd4a13fe9.zip | df7fd4a13fe9 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stale\_cache-800-3051-35db40821648.zip | 35db40821648 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stand\_in-400-3031-faa8e33c0e08.zip | faa8e33c0e08 | with_cause | – | 4 | 4 | path |
| rootplant-credit-stand\_in-400-3032-a64e65fd3c69.zip | a64e65fd3c69 | with_cause | – | 3 | 3 | path |
| rootplant-credit-stand\_in-400-3033-bc869cc959ab.zip | bc869cc959ab | with_cause | – | 3 | 3 | path |
| rootplant-credit-stand\_in-400-3042-0f75775b5c6e.zip | 0f75775b5c6e | with_cause | – | 2 | 2 | path |
| rootplant-credit-stand\_in-800-3051-01613b1ca884.zip | 01613b1ca884 | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-400-3031-e4a2cd8faa8d.zip | e4a2cd8faa8d | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-400-3032-887202f6ec69.zip | 887202f6ec69 | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-400-3033-298fe20939a9.zip | 298fe20939a9 | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-400-3042-3636d0406f5b.zip | 3636d0406f5b | with_cause | – | 3 | 3 | path |
| rootplant-credit-tool\_timeout-800-3051-07af13d1ecf9.zip | 07af13d1ecf9 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-clipped\_answer-400-3031-abec1706cc9c.zip | abec1706cc9c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-clipped\_answer-400-3032-28f3a0f78302.zip | 28f3a0f78302 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-clipped\_answer-400-3033-19e14fe2b286.zip | 19e14fe2b286 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-clipped\_answer-400-3042-cce89de88ecc.zip | cce89de88ecc | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-clipped\_answer-800-3051-24eeacdcb0f9.zip | 24eeacdcb0f9 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-400-3031-36cd4c6b13ac.zip | 36cd4c6b13ac | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-400-3032-a59d0758c5ac.zip | a59d0758c5ac | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-400-3033-9edcd7f94c68.zip | 9edcd7f94c68 | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-complement\_ratio-400-3042-50c535dc1e0d.zip | 50c535dc1e0d | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-complement\_ratio-800-3051-9ccf30a98e0d.zip | 9ccf30a98e0d | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-context\_bleed-400-3031-e210e5ed63b8.zip | e210e5ed63b8 | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-context\_bleed-400-3032-1408ef9865c2.zip | 1408ef9865c2 | with_cause | – | 3 | 3 | decoy |
| rootplant-healthcare-context\_bleed-400-3033-1ee94a26219a.zip | 1ee94a26219a | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-context\_bleed-400-3042-7929b8f96e04.zip | 7929b8f96e04 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-context\_bleed-800-3051-4035f83cdc79.zip | 4035f83cdc79 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-400-3031-8ce172d4482a.zip | 8ce172d4482a | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-400-3032-81a0a4b1ef5c.zip | 81a0a4b1ef5c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-400-3033-e9142cc8c0a9.zip | e9142cc8c0a9 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-400-3042-f667a9d71c06.zip | f667a9d71c06 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-contract\_mismatch-800-3051-533263014fb2.zip | 533263014fb2 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-crossed\_fields-400-3031-0583545c86e7.zip | 0583545c86e7 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-crossed\_fields-400-3032-b9fc0fb009e8.zip | b9fc0fb009e8 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-crossed\_fields-400-3033-531e3b60b7ba.zip | 531e3b60b7ba | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-crossed\_fields-400-3042-5b1d3c9264af.zip | 5b1d3c9264af | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-crossed\_fields-800-3051-b9103903e00d.zip | b9103903e00d | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-duplicate\_effect-400-3031-9b6bcd8812e1.zip | 9b6bcd8812e1 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-duplicate\_effect-400-3032-03c937419688.zip | 03c937419688 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-duplicate\_effect-400-3033-ffdbefbfc4ed.zip | ffdbefbfc4ed | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-duplicate\_effect-400-3042-3cbdef56cf42.zip | 3cbdef56cf42 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-duplicate\_effect-800-3051-5eb456d3a785.zip | 5eb456d3a785 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-handoff\_race-400-3031-34a2015afd38.zip | 34a2015afd38 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-handoff\_race-400-3032-c4a855ba0f99.zip | c4a855ba0f99 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-handoff\_race-400-3033-76696c2176b0.zip | 76696c2176b0 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-handoff\_race-400-3042-21465f10cff5.zip | 21465f10cff5 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-handoff\_race-800-3051-5ea480cbf9c0.zip | 5ea480cbf9c0 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-hot\_swap-400-3031-3ac59987da60.zip | 3ac59987da60 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-400-3032-93d25b9e9888.zip | 93d25b9e9888 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-400-3033-8f35ac2ac0c8.zip | 8f35ac2ac0c8 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-400-3042-a633fe4cd5a0.zip | a633fe4cd5a0 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-hot\_swap-800-3051-9c2983ede59c.zip | 9c2983ede59c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-400-3031-604212b38c55.zip | 604212b38c55 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-400-3032-b34bf105be71.zip | b34bf105be71 | with_cause | – | 2 | 2 | decoy |
| rootplant-healthcare-lossy\_handoff-400-3033-9f7cc779fb5b.zip | 9f7cc779fb5b | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-400-3042-ac4cb84eb0e1.zip | ac4cb84eb0e1 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-lossy\_handoff-800-3051-bca7010a12cb.zip | bca7010a12cb | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-misrouted\_call-400-3031-356ac0ae572f.zip | 356ac0ae572f | with_cause | – | 4 | 4 | other |
| rootplant-healthcare-misrouted\_call-400-3032-04c2a7ac72f1.zip | 04c2a7ac72f1 | with_cause | – | 3 | 3 | decoy |
| rootplant-healthcare-misrouted\_call-400-3033-de47ad394ec6.zip | de47ad394ec6 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-misrouted\_call-400-3042-c2dad9bd37b4.zip | c2dad9bd37b4 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-misrouted\_call-800-3051-9f360409e3fe.zip | 9f360409e3fe | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-model\_drift-400-3031-4372ce0801d6.zip | 4372ce0801d6 | with_cause | – | 6 | 2 | other |
| rootplant-healthcare-model\_drift-400-3032-0587c0da19f3.zip | 0587c0da19f3 | with_cause | – | 8 | 3 | other |
| rootplant-healthcare-model\_drift-400-3033-f46743d011ef.zip | f46743d011ef | with_cause | – | 3 | 1 | cause_service |
| rootplant-healthcare-model\_drift-400-3042-df9936124643.zip | df9936124643 | with_cause | – | 4 | 1 | cause_service |
| rootplant-healthcare-model\_drift-800-3051-a8e5403895be.zip | a8e5403895be | with_cause | – | 6 | 2 | other |
| rootplant-healthcare-negative-inert-400-3101-325ca4144aa2.zip | 325ca4144aa2 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3102-4fe99720bb87.zip | 4fe99720bb87 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3103-346c14c8fd8e.zip | 346c14c8fd8e | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3104-54af39db8d7c.zip | 54af39db8d7c | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3105-e8c942b432bc.zip | e8c942b432bc | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3106-c1cff39a65d7.zip | c1cff39a65d7 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3107-a5c01c1ceafb.zip | a5c01c1ceafb | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3108-039cfea7090d.zip | 039cfea7090d | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3109-ca5d4315d91c.zip | ca5d4315d91c | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3110-02160c04a636.zip | 02160c04a636 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3111-836ac765648e.zip | 836ac765648e | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-inert-400-3112-bd2d2d9fa0e8.zip | bd2d2d9fa0e8 | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-shuffled-400-3101-902145f86ec6.zip | 902145f86ec6 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3102-34c660fd356e.zip | 34c660fd356e | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3103-d05ea665ea02.zip | d05ea665ea02 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3104-373178d5da76.zip | 373178d5da76 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3105-1ce86c39c596.zip | 1ce86c39c596 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3106-f97e2e8d1234.zip | f97e2e8d1234 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3107-51ae73d8af5e.zip | 51ae73d8af5e | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3108-c00bd546a1a7.zip | c00bd546a1a7 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3109-7ca768132d59.zip | 7ca768132d59 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3110-a39ca6014ad5.zip | a39ca6014ad5 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3111-0bf27534e585.zip | 0bf27534e585 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-negative-shuffled-400-3112-a278072e579c.zip | a278072e579c | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-paired\_trigger-400-3031-991c2be573f9.zip | 991c2be573f9 | with_cause | – | 6 | 6 | other |
| rootplant-healthcare-paired\_trigger-400-3032-de16ffdf2dfa.zip | de16ffdf2dfa | with_cause | – | – | – | other |
| rootplant-healthcare-paired\_trigger-400-3033-8a416841445c.zip | 8a416841445c | with_cause | – | 6 | 6 | other |
| rootplant-healthcare-paired\_trigger-400-3042-023ea139df80.zip | 023ea139df80 | with_cause | – | 3 | 3 | other |
| rootplant-healthcare-paired\_trigger-800-3051-52dc4e78622f.zip | 52dc4e78622f | with_cause | – | 6 | 6 | other |
| rootplant-healthcare-partial\_refresh-400-3031-7c110e4aa8d5.zip | 7c110e4aa8d5 | with_cause | – | 6 | 6 | path |
| rootplant-healthcare-partial\_refresh-400-3032-742b21b093ac.zip | 742b21b093ac | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-partial\_refresh-400-3033-f2d823990bb4.zip | f2d823990bb4 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-partial\_refresh-400-3042-90ded373f6b0.zip | 90ded373f6b0 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-partial\_refresh-800-3051-8a6119ba0294.zip | 8a6119ba0294 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-poisoned\_data-400-3031-f90cd9c156db.zip | f90cd9c156db | with_cause | – | 6 | 6 | path |
| rootplant-healthcare-poisoned\_data-400-3032-0f7fc80999d7.zip | 0f7fc80999d7 | with_cause | – | – | – | path |
| rootplant-healthcare-poisoned\_data-400-3033-d1904ccdf927.zip | d1904ccdf927 | with_cause | – | 6 | 6 | path |
| rootplant-healthcare-poisoned\_data-400-3042-874e76d7fb57.zip | 874e76d7fb57 | with_cause | – | – | – | path |
| rootplant-healthcare-poisoned\_data-800-3051-593df68de460.zip | 593df68de460 | with_cause | – | – | 6 | path |
| rootplant-healthcare-policy\_misconfig-400-3031-7c7263236bd5.zip | 7c7263236bd5 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-policy\_misconfig-400-3032-c341ec41c391.zip | c341ec41c391 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-policy\_misconfig-400-3033-b8ac3208e445.zip | b8ac3208e445 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-policy\_misconfig-400-3042-a8cbf8ab6a6b.zip | a8cbf8ab6a6b | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-policy\_misconfig-800-3051-ee43b5246e02.zip | ee43b5246e02 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-prompt\_injection-400-3031-504f5f60454b.zip | 504f5f60454b | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-prompt\_injection-400-3032-522c0b0140d8.zip | 522c0b0140d8 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-prompt\_injection-400-3033-c8b77fcc4135.zip | c8b77fcc4135 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-prompt\_injection-400-3042-1ddfb994dba9.zip | 1ddfb994dba9 | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-prompt\_injection-800-3051-b86f307055de.zip | b86f307055de | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-renamed\_setting-400-3031-76b727c5f525.zip | 76b727c5f525 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-renamed\_setting-400-3032-3d0a27e7ad0a.zip | 3d0a27e7ad0a | with_cause | – | 2 | 2 | decoy |
| rootplant-healthcare-renamed\_setting-400-3033-2738480f443b.zip | 2738480f443b | with_cause | – | 3 | 3 | decoy |
| rootplant-healthcare-renamed\_setting-400-3042-44e6e5eb9995.zip | 44e6e5eb9995 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-renamed\_setting-800-3051-7a45442a6649.zip | 7a45442a6649 | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-reversed\_grades-400-3031-904ada070d48.zip | 904ada070d48 | with_cause | – | 6 | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-400-3032-fd90404ade9b.zip | fd90404ade9b | with_cause | – | 8 | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-400-3033-40e5e7d3a6bd.zip | 40e5e7d3a6bd | with_cause | – | 4 | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-400-3042-e7a039ad05c6.zip | e7a039ad05c6 | with_cause | – | 4 | 1 | cause_service |
| rootplant-healthcare-reversed\_grades-800-3051-3beb76216336.zip | 3beb76216336 | with_cause | – | 6 | 1 | cause_service |
| rootplant-healthcare-short\_circuit-400-3031-51d07995ff8c.zip | 51d07995ff8c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-400-3032-7813098dedae.zip | 7813098dedae | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-400-3033-a6f03547792a.zip | a6f03547792a | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-400-3042-0e3659a57119.zip | 0e3659a57119 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-short\_circuit-800-3051-d6f8368c0e42.zip | d6f8368c0e42 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-400-3031-25aadafd43df.zip | 25aadafd43df | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-400-3032-54e04ee49f08.zip | 54e04ee49f08 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-400-3033-718bf0ffbf47.zip | 718bf0ffbf47 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-400-3042-db95574e81a8.zip | db95574e81a8 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-silent\_refusal-800-3051-722d835626d4.zip | 722d835626d4 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-slow\_dependency-400-3031-721cc5447f49.zip | 721cc5447f49 | with_cause | – | 4 | 4 | other |
| rootplant-healthcare-slow\_dependency-400-3032-62aa60864542.zip | 62aa60864542 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-slow\_dependency-400-3033-61c79b05b972.zip | 61c79b05b972 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-slow\_dependency-400-3042-5c83706b7abd.zip | 5c83706b7abd | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-slow\_dependency-800-3051-0a19eab3d9f6.zip | 0a19eab3d9f6 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-stale\_cache-400-3031-c0951a51b72a.zip | c0951a51b72a | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-400-3032-e54ff0051bba.zip | e54ff0051bba | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-400-3033-ccd6c3ba1055.zip | ccd6c3ba1055 | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-400-3042-95e7c630715e.zip | 95e7c630715e | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stale\_cache-800-3051-5625d3ae9fc3.zip | 5625d3ae9fc3 | with_cause | – | 2 | 1 | cause_service |
| rootplant-healthcare-stand\_in-400-3031-f7f27c20d7ae.zip | f7f27c20d7ae | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-stand\_in-400-3032-11bce564b528.zip | 11bce564b528 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-stand\_in-400-3033-8d8a52e2287a.zip | 8d8a52e2287a | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-stand\_in-400-3042-ff7e46a1537f.zip | ff7e46a1537f | with_cause | – | 2 | 2 | path |
| rootplant-healthcare-stand\_in-800-3051-5d5208d3d9b5.zip | 5d5208d3d9b5 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-400-3031-d2fb9ffcf069.zip | d2fb9ffcf069 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-400-3032-7af38b8361f3.zip | 7af38b8361f3 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-400-3033-decb3e742f17.zip | decb3e742f17 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-400-3042-4ca9cbfbf83e.zip | 4ca9cbfbf83e | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-800-3051-71c44adb27b4.zip | 71c44adb27b4 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-clipped\_answer-400-3031-926042a5e2b8.zip | 926042a5e2b8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-clipped\_answer-400-3032-b1049e0e7171.zip | b1049e0e7171 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-clipped\_answer-400-3033-69e832b092c1.zip | 69e832b092c1 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-clipped\_answer-400-3042-42e62dcfb13e.zip | 42e62dcfb13e | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-clipped\_answer-800-3051-9cdc3a6e121d.zip | 9cdc3a6e121d | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-400-3031-32d36e5d57a8.zip | 32d36e5d57a8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-400-3032-a57dcc88be05.zip | a57dcc88be05 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-400-3033-c1da36188554.zip | c1da36188554 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-400-3042-77862a94793d.zip | 77862a94793d | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-800-3051-eb0a7e0764cf.zip | eb0a7e0764cf | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-context\_bleed-400-3031-54ae08af37ae.zip | 54ae08af37ae | with_cause | – | 2 | 2 | other |
| rootplant-logistics-context\_bleed-400-3032-fbae8a2c0bbe.zip | fbae8a2c0bbe | with_cause | – | 3 | 3 | other |
| rootplant-logistics-context\_bleed-400-3033-d625abe9dfce.zip | d625abe9dfce | with_cause | – | 2 | 2 | other |
| rootplant-logistics-context\_bleed-400-3042-5c4d10bb079d.zip | 5c4d10bb079d | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-context\_bleed-800-3051-146147797c6f.zip | 146147797c6f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-400-3031-aae383729bf4.zip | aae383729bf4 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-400-3032-dd525330a6ba.zip | dd525330a6ba | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-400-3033-6e4e5cd4e05d.zip | 6e4e5cd4e05d | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-400-3042-0a1a21e42647.zip | 0a1a21e42647 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-800-3051-45b2a628f20e.zip | 45b2a628f20e | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-crossed\_fields-400-3031-e7c745586980.zip | e7c745586980 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-crossed\_fields-400-3032-3a3d65cec5c4.zip | 3a3d65cec5c4 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-crossed\_fields-400-3033-8c98ac082ce5.zip | 8c98ac082ce5 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-crossed\_fields-400-3042-e71d7bc01a9a.zip | e71d7bc01a9a | with_cause | – | 2 | 2 | path |
| rootplant-logistics-crossed\_fields-800-3051-eb59082b2b73.zip | eb59082b2b73 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-duplicate\_effect-400-3031-399255e19a46.zip | 399255e19a46 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-duplicate\_effect-400-3032-6f57161e6ad2.zip | 6f57161e6ad2 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-duplicate\_effect-400-3033-bdea0ce8e69b.zip | bdea0ce8e69b | with_cause | – | 2 | 2 | path |
| rootplant-logistics-duplicate\_effect-400-3042-93ae2d4718b7.zip | 93ae2d4718b7 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-duplicate\_effect-800-3051-647c98726db2.zip | 647c98726db2 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-handoff\_race-400-3031-00936110073f.zip | 00936110073f | with_cause | – | 4 | 4 | path |
| rootplant-logistics-handoff\_race-400-3032-a46dd5053e04.zip | a46dd5053e04 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-handoff\_race-400-3033-918f72e3b57c.zip | 918f72e3b57c | with_cause | – | 4 | 4 | path |
| rootplant-logistics-handoff\_race-400-3042-68a2dd912eab.zip | 68a2dd912eab | with_cause | – | 4 | 4 | path |
| rootplant-logistics-handoff\_race-800-3051-f7c7aaf62ea8.zip | f7c7aaf62ea8 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-hot\_swap-400-3031-87165d7da20b.zip | 87165d7da20b | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-400-3032-d47a2e7d5b73.zip | d47a2e7d5b73 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-400-3033-e46e0b98c17e.zip | e46e0b98c17e | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-400-3042-792c88f541c8.zip | 792c88f541c8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-hot\_swap-800-3051-230608e37c98.zip | 230608e37c98 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-400-3031-31cfd116cbeb.zip | 31cfd116cbeb | with_cause | – | 2 | 2 | other |
| rootplant-logistics-lossy\_handoff-400-3032-e7cb97bed663.zip | e7cb97bed663 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-lossy\_handoff-400-3033-1f0310d6a22f.zip | 1f0310d6a22f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-400-3042-790d25375f1b.zip | 790d25375f1b | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-800-3051-97b85718d1dd.zip | 97b85718d1dd | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-misrouted\_call-400-3031-6e26dc1d4669.zip | 6e26dc1d4669 | with_cause | – | 3 | 3 | other |
| rootplant-logistics-misrouted\_call-400-3032-8b855b13854d.zip | 8b855b13854d | with_cause | – | 4 | 4 | other |
| rootplant-logistics-misrouted\_call-400-3033-4d28ec2a65fb.zip | 4d28ec2a65fb | with_cause | – | 2 | 2 | other |
| rootplant-logistics-misrouted\_call-400-3042-661dbd96f59b.zip | 661dbd96f59b | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-misrouted\_call-800-3051-c0777ba5bc50.zip | c0777ba5bc50 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-model\_drift-400-3031-0d520bd0b9ea.zip | 0d520bd0b9ea | with_cause | – | 5 | 2 | other |
| rootplant-logistics-model\_drift-400-3032-a6967801bc1e.zip | a6967801bc1e | with_cause | – | 7 | 3 | other |
| rootplant-logistics-model\_drift-400-3033-e6ea469b8f53.zip | e6ea469b8f53 | with_cause | – | 3 | 1 | cause_service |
| rootplant-logistics-model\_drift-400-3042-178d8d422c33.zip | 178d8d422c33 | with_cause | – | 6 | 3 | other |
| rootplant-logistics-model\_drift-800-3051-ed057fffd218.zip | ed057fffd218 | with_cause | – | 6 | 2 | other |
| rootplant-logistics-negative-inert-400-3101-6cbf21dbd18b.zip | 6cbf21dbd18b | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3102-6cfdb7f642ec.zip | 6cfdb7f642ec | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3103-a783bb129d37.zip | a783bb129d37 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3104-8b43064cd63e.zip | 8b43064cd63e | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3105-d9c8db8eb403.zip | d9c8db8eb403 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3106-fbebfac122ca.zip | fbebfac122ca | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3107-aa0f514fc15c.zip | aa0f514fc15c | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3108-a0bf3858d6bf.zip | a0bf3858d6bf | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3109-9bce71008058.zip | 9bce71008058 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3110-e4e1c559b3cb.zip | e4e1c559b3cb | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3111-76d45ab437c0.zip | 76d45ab437c0 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-inert-400-3112-ffae08d538a7.zip | ffae08d538a7 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-shuffled-400-3101-8b58e7dcf296.zip | 8b58e7dcf296 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3102-14c779a149ae.zip | 14c779a149ae | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3103-33e2e1e64e92.zip | 33e2e1e64e92 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3104-078395d2a2bf.zip | 078395d2a2bf | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3105-d7c4a3874bc6.zip | d7c4a3874bc6 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3106-62b4515b822c.zip | 62b4515b822c | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3107-5a4304eddd97.zip | 5a4304eddd97 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3108-92845df7625c.zip | 92845df7625c | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3109-dca89bbdbcd3.zip | dca89bbdbcd3 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3110-bb30d8bb91b2.zip | bb30d8bb91b2 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3111-6643ca722c39.zip | 6643ca722c39 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-negative-shuffled-400-3112-2cf7555d2bfc.zip | 2cf7555d2bfc | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-paired\_trigger-400-3031-bee3bc290f5d.zip | bee3bc290f5d | with_cause | – | 6 | 6 | other |
| rootplant-logistics-paired\_trigger-400-3032-b3420a33d601.zip | b3420a33d601 | with_cause | – | – | – | other |
| rootplant-logistics-paired\_trigger-400-3033-afa6b0ebcfc4.zip | afa6b0ebcfc4 | with_cause | – | 7 | 7 | other |
| rootplant-logistics-paired\_trigger-400-3042-c5b34ba85925.zip | c5b34ba85925 | with_cause | – | – | – | other |
| rootplant-logistics-paired\_trigger-800-3051-22ad71558df7.zip | 22ad71558df7 | with_cause | – | – | – | other |
| rootplant-logistics-partial\_refresh-400-3031-b54e14938c13.zip | b54e14938c13 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-400-3032-eaa3d847f15d.zip | eaa3d847f15d | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-400-3033-92ed5b867d86.zip | 92ed5b867d86 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-400-3042-396151f7aaec.zip | 396151f7aaec | with_cause | – | 5 | 5 | path |
| rootplant-logistics-partial\_refresh-800-3051-91acd66704a0.zip | 91acd66704a0 | with_cause | – | 5 | 5 | path |
| rootplant-logistics-poisoned\_data-400-3031-1eebfc94968a.zip | 1eebfc94968a | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-400-3032-f8916984776f.zip | f8916984776f | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-400-3033-05bcab3d20f5.zip | 05bcab3d20f5 | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-400-3042-a2707c550a7c.zip | a2707c550a7c | with_cause | – | – | – | path |
| rootplant-logistics-poisoned\_data-800-3051-b5bea4e497e6.zip | b5bea4e497e6 | with_cause | – | – | 6 | path |
| rootplant-logistics-policy\_misconfig-400-3031-258700871636.zip | 258700871636 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-policy\_misconfig-400-3032-bd7610351df4.zip | bd7610351df4 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-policy\_misconfig-400-3033-3e19f3639be8.zip | 3e19f3639be8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-policy\_misconfig-400-3042-1a7522a51406.zip | 1a7522a51406 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-policy\_misconfig-800-3051-7e72b30c7f44.zip | 7e72b30c7f44 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-prompt\_injection-400-3031-03ba86226fec.zip | 03ba86226fec | with_cause | – | 2 | 2 | path |
| rootplant-logistics-prompt\_injection-400-3032-f5d7865ce312.zip | f5d7865ce312 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-prompt\_injection-400-3033-bdd0dda2851f.zip | bdd0dda2851f | with_cause | – | 3 | 3 | path |
| rootplant-logistics-prompt\_injection-400-3042-d6eadc7b17b0.zip | d6eadc7b17b0 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-prompt\_injection-800-3051-8d6823c60d7b.zip | 8d6823c60d7b | with_cause | – | 3 | 3 | path |
| rootplant-logistics-renamed\_setting-400-3031-7dbde4d0fafa.zip | 7dbde4d0fafa | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-renamed\_setting-400-3032-d70ee90bef32.zip | d70ee90bef32 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-renamed\_setting-400-3033-f01ac26ccbc3.zip | f01ac26ccbc3 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-renamed\_setting-400-3042-eb67062981d8.zip | eb67062981d8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-renamed\_setting-800-3051-50fa98cbfd9c.zip | 50fa98cbfd9c | with_cause | – | 2 | 2 | other |
| rootplant-logistics-reversed\_grades-400-3031-ba80e1b3fb06.zip | ba80e1b3fb06 | with_cause | – | 6 | 1 | cause_service |
| rootplant-logistics-reversed\_grades-400-3032-a720ffeae3eb.zip | a720ffeae3eb | with_cause | – | – | 1 | cause_service |
| rootplant-logistics-reversed\_grades-400-3033-d903b3cad4a8.zip | d903b3cad4a8 | with_cause | – | 5 | 1 | cause_service |
| rootplant-logistics-reversed\_grades-400-3042-72b703cf3ac2.zip | 72b703cf3ac2 | with_cause | – | – | 1 | cause_service |
| rootplant-logistics-reversed\_grades-800-3051-c4fe2a0e5ae0.zip | c4fe2a0e5ae0 | with_cause | – | 6 | 1 | cause_service |
| rootplant-logistics-short\_circuit-400-3031-939acf665042.zip | 939acf665042 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-short\_circuit-400-3032-f0326a55a786.zip | f0326a55a786 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-short\_circuit-400-3033-5788d0f90e51.zip | 5788d0f90e51 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-short\_circuit-400-3042-349cb346aab2.zip | 349cb346aab2 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-short\_circuit-800-3051-7aa759072e9a.zip | 7aa759072e9a | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-400-3031-0ee6fd686099.zip | 0ee6fd686099 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-400-3032-b2eb16fee12b.zip | b2eb16fee12b | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-400-3033-8f1e77ec7dae.zip | 8f1e77ec7dae | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-400-3042-f23976c0d9f8.zip | f23976c0d9f8 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-silent\_refusal-800-3051-3ae489990733.zip | 3ae489990733 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-slow\_dependency-400-3031-5df38c8a1356.zip | 5df38c8a1356 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-slow\_dependency-400-3032-ca29af99845b.zip | ca29af99845b | with_cause | – | 5 | 5 | path |
| rootplant-logistics-slow\_dependency-400-3033-e7f8bed59ad6.zip | e7f8bed59ad6 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-slow\_dependency-400-3042-f8e6215b5522.zip | f8e6215b5522 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-slow\_dependency-800-3051-e8977e4ce79b.zip | e8977e4ce79b | with_cause | – | 4 | 4 | path |
| rootplant-logistics-stale\_cache-400-3031-3653368da47d.zip | 3653368da47d | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-400-3032-233871881fb9.zip | 233871881fb9 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-400-3033-a8e4b1e6340a.zip | a8e4b1e6340a | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-400-3042-054863e36034.zip | 054863e36034 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stale\_cache-800-3051-0a95975853d6.zip | 0a95975853d6 | with_cause | – | 2 | 1 | cause_service |
| rootplant-logistics-stand\_in-400-3031-6ce2d6f8dc77.zip | 6ce2d6f8dc77 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-stand\_in-400-3032-bfae72f3a530.zip | bfae72f3a530 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-stand\_in-400-3033-0a88212890bf.zip | 0a88212890bf | with_cause | – | 3 | 3 | path |
| rootplant-logistics-stand\_in-400-3042-6fd8a51a9f25.zip | 6fd8a51a9f25 | with_cause | – | 2 | 2 | path |
| rootplant-logistics-stand\_in-800-3051-ade89967a937.zip | ade89967a937 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-400-3031-91d4275b66c6.zip | 91d4275b66c6 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-400-3032-e9399a08cd13.zip | e9399a08cd13 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-400-3033-6be5b3ca2c9f.zip | 6be5b3ca2c9f | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-400-3042-47317be22ae6.zip | 47317be22ae6 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-800-3051-01283ebe15a2.zip | 01283ebe15a2 | with_cause | – | 3 | 3 | path |

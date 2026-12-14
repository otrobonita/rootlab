# Scorecard: rootproof-baseline-rank-corr 2.2.0

| | |
|---|---|
| Tool | rootproof-baseline-rank-corr 2.2.0 |
| Adapter | none |
| Set | rootplant-dev-v3-sample (public) |
| Bundles | 30 |
| Hash of the set | `82417a516113a31d18c0efb7e882843e3ede6a3661c34217402aa7b17894b27b` |
| Made by Rootplant | 2.2.0 |
| Index | none |
| Rules | scoring.md 0.3, answer format 0.1, scorecard 0.1 |
| Scorer | rootproof 2.2.1 |

The scorer assumes a fair test: the tool read the telemetry and the outcome to explain, and nothing else of the answer key.

## Totals

With a cause, n = 24:

| Figure | Share (count) [95 % Wilson] |
|---|---|
| AC@1 | 0.3750 (9 of 24) [0.2116, 0.5729] |
| AC@3 | 0.6667 (16 of 24) [0.4671, 0.8203] |
| MRR | 0.5557 |
| Service AC@1 | 0.5000 (12 of 24) [0.3143, 0.6857] |
| Service AC@3 | 0.7500 (18 of 24) [0.5510, 0.8800] |
| Service MRR | 0.6518 |
| On the path | 0.3750 (9 of 24) [0.2116, 0.5729] |
| Misled | 0.0000 (0 of 24) [0.0000, 0.1380] |
| Other | 0.1250 (3 of 24) [0.0434, 0.3100] |
| Nothing found | 0.0000 (0 of 24) [0.0000, 0.1380] |
| Error | 0.0000 (0 of 24) [0.0000, 0.1380] |

Negative controls, n = 6:

| Arm | n | False alarms | Error |
|---|---:|---|---|
| all | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] | 0.0000 (0 of 6) [0.0000, 0.3903] |
| inert | 3 | 1.0000 (3 of 3) [0.4385, 1.0000] | 0.0000 (0 of 3) [0.0000, 0.5615] |
| shuffled | 3 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0.0000 (0 of 3) [0.0000, 0.5615] |

## Splits

### By template

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| credit | 8 | 0.3750 (3 of 8) [0.1368, 0.6943] | 0.6250 (5 of 8) [0.3057, 0.8632] | 0.5595 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |
| healthcare | 8 | 0.3750 (3 of 8) [0.1368, 0.6943] | 0.6250 (5 of 8) [0.3057, 0.8632] | 0.5243 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |
| logistics | 8 | 0.3750 (3 of 8) [0.1368, 0.6943] | 0.7500 (6 of 8) [0.4093, 0.9285] | 0.5833 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |

### By fault type

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clipped\_answer | 2 | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| contract\_mismatch | 2 | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| crossed\_fields | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2500 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| duplicate\_effect | 2 | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| handoff\_race | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2500 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| lossy\_handoff | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] | 1.0000 (2 of 2) [0.3424, 1.0000] | 0.7500 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| model\_drift | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2500 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| none | 0 | – | – | – | – | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| partial\_refresh | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.1429 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| poisoned\_data | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.1667 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| prompt\_injection | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 1.0000 (1 of 1) [0.2065, 1.0000] | 0.3333 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| renamed\_setting | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 1.0000 (1 of 1) [0.2065, 1.0000] | 0.3333 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| reversed\_grades | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.5000 (1 of 2) [0.0945, 0.9055] | 0.2222 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| short\_circuit | 1 | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| slow\_dependency | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2500 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| stale\_cache | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] | 1.0000 (2 of 2) [0.3424, 1.0000] | 0.7500 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| stand\_in | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.5000 (1 of 2) [0.0945, 0.9055] | 0.2917 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| tool\_timeout | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 1.0000 (1 of 1) [0.2065, 1.0000] | 0.3333 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |

### By path length

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 1 | 8 | 0.7500 (6 of 8) [0.4093, 0.9285] | 1.0000 (8 of 8) [0.6756, 1.0000] | 0.8542 | 0.0000 (0 of 8) [0.0000, 0.3244] | 0 | – |
| 2 | 8 | 0.3750 (3 of 8) [0.1368, 0.6943] | 0.6250 (5 of 8) [0.3057, 0.8632] | 0.5556 | 0.0000 (0 of 8) [0.0000, 0.3244] | 0 | – |
| 3 | 3 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0.6667 (2 of 3) [0.2077, 0.9385] | 0.3056 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0 | – |
| 4 | 3 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0.3333 (1 of 3) [0.0615, 0.7923] | 0.2778 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0 | – |
| 5 | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.1548 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| none | 0 | – | – | – | – | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |

### By size (flow traces)

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 400 | 20 | 0.4500 (9 of 20) [0.2582, 0.6579] | 0.6500 (13 of 20) [0.4329, 0.8188] | 0.5960 | 0.0000 (0 of 20) [0.0000, 0.1611] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| 800 | 4 | 0.0000 (0 of 4) [0.0000, 0.4899] | 0.7500 (3 of 4) [0.3006, 0.9544] | 0.3542 | 0.0000 (0 of 4) [0.0000, 0.4899] | 0 | – |

### By noise

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clean | 21 | 0.2857 (6 of 21) [0.1381, 0.4996] | 0.6190 (13 of 21) [0.4088, 0.7925] | 0.4923 | 0.0000 (0 of 21) [0.0000, 0.1546] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| noisy | 3 | 1.0000 (3 of 3) [0.4385, 1.0000] | 1.0000 (3 of 3) [0.4385, 1.0000] | 1.0000 | 0.0000 (0 of 3) [0.0000, 0.5615] | 0 | – |

## Answers that do not fit

None.

## Bundles

| File | Bundle | Kind | Arm | Rank | Service rank | First suspect |
|---|---|---|---|---:|---:|---|
| rootplant-credit-clipped\_answer-400-3042-08f065abe28d.zip | 08f065abe28d | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-400-3042-92ec529235a0.zip | 92ec529235a0 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-lossy\_handoff-400-3032-e948529d18c6.zip | e948529d18c6 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-model\_drift-400-3031-e109a84d1e35.zip | e109a84d1e35 | with_cause | – | 4 | 2 | other |
| rootplant-credit-negative-inert-400-3102-1238680dc093.zip | 1238680dc093 | negative_control | inert | – | – | other |
| rootplant-credit-negative-shuffled-400-3106-b3d8f0a1ef1a.zip | b3d8f0a1ef1a | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-partial\_refresh-400-3031-d4f56ee32c91.zip | d4f56ee32c91 | with_cause | – | 7 | 7 | path |
| rootplant-credit-reversed\_grades-400-3033-1049f2ee1cfb.zip | 1049f2ee1cfb | with_cause | – | 3 | 1 | cause_service |
| rootplant-credit-stale\_cache-800-3051-35db40821648.zip | 35db40821648 | with_cause | – | 2 | 1 | cause_service |
| rootplant-credit-stand\_in-400-3031-faa8e33c0e08.zip | faa8e33c0e08 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-clipped\_answer-400-3031-abec1706cc9c.zip | abec1706cc9c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-duplicate\_effect-400-3032-03c937419688.zip | 03c937419688 | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-handoff\_race-400-3031-34a2015afd38.zip | 34a2015afd38 | with_cause | – | 4 | 4 | path |
| rootplant-healthcare-negative-inert-400-3109-ca5d4315d91c.zip | ca5d4315d91c | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-shuffled-400-3104-373178d5da76.zip | 373178d5da76 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-poisoned\_data-400-3033-d1904ccdf927.zip | d1904ccdf927 | with_cause | – | 6 | 6 | path |
| rootplant-healthcare-reversed\_grades-400-3032-fd90404ade9b.zip | fd90404ade9b | with_cause | – | 9 | 1 | cause_service |
| rootplant-healthcare-short\_circuit-400-3031-51d07995ff8c.zip | 51d07995ff8c | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-stand\_in-400-3033-8d8a52e2287a.zip | 8d8a52e2287a | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-tool\_timeout-800-3051-71c44adb27b4.zip | 71c44adb27b4 | with_cause | – | 3 | 3 | path |
| rootplant-logistics-contract\_mismatch-400-3032-dd525330a6ba.zip | dd525330a6ba | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-crossed\_fields-800-3051-eb59082b2b73.zip | eb59082b2b73 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-duplicate\_effect-400-3042-93ae2d4718b7.zip | 93ae2d4718b7 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-lossy\_handoff-400-3032-e7cb97bed663.zip | e7cb97bed663 | with_cause | – | 2 | 2 | other |
| rootplant-logistics-negative-inert-400-3105-d9c8db8eb403.zip | d9c8db8eb403 | negative_control | inert | – | – | other |
| rootplant-logistics-negative-shuffled-400-3101-8b58e7dcf296.zip | 8b58e7dcf296 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-prompt\_injection-400-3031-03ba86226fec.zip | 03ba86226fec | with_cause | – | 3 | 3 | path |
| rootplant-logistics-renamed\_setting-800-3051-50fa98cbfd9c.zip | 50fa98cbfd9c | with_cause | – | 3 | 3 | other |
| rootplant-logistics-slow\_dependency-400-3033-e7f8bed59ad6.zip | e7f8bed59ad6 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-stale\_cache-400-3033-a8e4b1e6340a.zip | a8e4b1e6340a | with_cause | – | 1 | 1 | cause |

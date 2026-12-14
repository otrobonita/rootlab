# Scorecard: rootproof-baseline-rank-corr 2.1.0

| | |
|---|---|
| Tool | rootproof-baseline-rank-corr 2.1.0 |
| Adapter | none |
| Set | rootplant-dev-v2-sample (public) |
| Bundles | 30 |
| Hash of the set | `e31c714dcf54199aace1584bed52df949a19ab5d0a539029a5bae7406dc23789` |
| Made by Rootplant | 2.0.0 |
| Index | none |
| Rules | scoring.md 0.3, answer format 0.1, scorecard 0.1 |
| Scorer | rootproof 2.2.1 |

The scorer assumes a fair test: the tool read the telemetry and the outcome to explain, and nothing else of the answer key.

## Totals

With a cause, n = 24:

| Figure | Share (count) [95 % Wilson] |
|---|---|
| AC@1 | 0.3750 (9 of 24) [0.2116, 0.5729] |
| AC@3 | 0.5833 (14 of 24) [0.3883, 0.7553] |
| MRR | 0.5132 |
| Service AC@1 | 0.4583 (11 of 24) [0.2789, 0.6493] |
| Service AC@3 | 0.7500 (18 of 24) [0.5510, 0.8800] |
| Service MRR | 0.6208 |
| On the path | 0.2917 (7 of 24) [0.1491, 0.4917] |
| Misled | 0.0000 (0 of 24) [0.0000, 0.1380] |
| Other | 0.2500 (6 of 24) [0.1200, 0.4490] |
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
| credit | 8 | 0.5000 (4 of 8) [0.2152, 0.7848] | 0.6250 (5 of 8) [0.3057, 0.8632] | 0.5875 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |
| healthcare | 8 | 0.1250 (1 of 8) [0.0224, 0.4709] | 0.3750 (3 of 8) [0.1368, 0.6943] | 0.3375 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |
| logistics | 8 | 0.5000 (4 of 8) [0.2152, 0.7848] | 0.7500 (6 of 8) [0.4093, 0.9285] | 0.6146 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |

### By fault type

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clipped\_answer | 1 | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| complement\_ratio | 1 | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| context\_bleed | 1 | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| contract\_mismatch | 2 | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| duplicate\_effect | 1 | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 (1 of 1) [0.2065, 1.0000] | 1.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| handoff\_race | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2500 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| hot\_swap | 2 | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 (2 of 2) [0.3424, 1.0000] | 1.0000 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| model\_drift | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.0833 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| none | 0 | – | – | – | – | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| paired\_trigger | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| partial\_refresh | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| policy\_misconfig | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] | 0.5000 (1 of 2) [0.0945, 0.9055] | 0.5833 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| prompt\_injection | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 1.0000 (2 of 2) [0.3424, 1.0000] | 0.3333 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| reversed\_grades | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| silent\_refusal | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 1.0000 (1 of 1) [0.2065, 1.0000] | 0.5000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| stale\_cache | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.5000 (1 of 2) [0.0945, 0.9055] | 0.2917 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| stand\_in | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.2250 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| tool\_timeout | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 1.0000 (1 of 1) [0.2065, 1.0000] | 0.3333 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |

### By path length

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 1 | 10 | 0.7000 (7 of 10) [0.3968, 0.8922] | 0.8000 (8 of 10) [0.4902, 0.9433] | 0.7667 | 0.0000 (0 of 10) [0.0000, 0.2775] | 0 | – |
| 2 | 7 | 0.2857 (2 of 7) [0.0822, 0.6411] | 0.4286 (3 of 7) [0.1582, 0.7495] | 0.3929 | 0.0000 (0 of 7) [0.0000, 0.3543] | 0 | – |
| 3 | 4 | 0.0000 (0 of 4) [0.0000, 0.4899] | 0.7500 (3 of 4) [0.3006, 0.9544] | 0.3125 | 0.0000 (0 of 4) [0.0000, 0.4899] | 0 | – |
| 4 | 2 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.0000 (0 of 2) [0.0000, 0.6576] | 0.2250 | 0.0000 (0 of 2) [0.0000, 0.6576] | 0 | – |
| 5 | 1 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.0000 (0 of 1) [0.0000, 0.7935] | 0.2000 | 0.0000 (0 of 1) [0.0000, 0.7935] | 0 | – |
| none | 0 | – | – | – | – | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |

### By size (flow traces)

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| 200 | 16 | 0.1875 (3 of 16) [0.0659, 0.4301] | 0.4375 (7 of 16) [0.2310, 0.6682] | 0.3615 | 0.0000 (0 of 16) [0.0000, 0.1936] | 6 | 0.5000 (3 of 6) [0.1876, 0.8124] |
| 800 | 8 | 0.7500 (6 of 8) [0.4093, 0.9285] | 0.8750 (7 of 8) [0.5291, 0.9776] | 0.8167 | 0.0000 (0 of 8) [0.0000, 0.3244] | 0 | – |

### By noise

| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |
|---|---:|---|---|---|---|---:|---|
| clean | 16 | 0.5000 (8 of 16) [0.2800, 0.7200] | 0.7500 (12 of 16) [0.5050, 0.8982] | 0.6219 | 0.0000 (0 of 16) [0.0000, 0.1936] | 4 | 0.5000 (2 of 4) [0.1500, 0.8500] |
| noisy | 8 | 0.1250 (1 of 8) [0.0224, 0.4709] | 0.2500 (2 of 8) [0.0715, 0.5907] | 0.2958 | 0.0000 (0 of 8) [0.0000, 0.3244] | 2 | 0.5000 (1 of 2) [0.0945, 0.9055] |

## Answers that do not fit

None.

## Bundles

| File | Bundle | Kind | Arm | Rank | Service rank | First suspect |
|---|---|---|---|---:|---:|---|
| rootplant-credit-context\_bleed-800-2026-97ca788fa447.zip | 97ca788fa447 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-contract\_mismatch-800-2026-b6978ecb3872.zip | b6978ecb3872 | with_cause | – | 1 | 1 | cause |
| rootplant-credit-duplicate\_effect-800-2026-6147621a99bb.zip | 6147621a99bb | with_cause | – | 1 | 1 | cause |
| rootplant-credit-hot\_swap-200-2026-63bc4c9ca26a.zip | 63bc4c9ca26a | with_cause | – | 1 | 1 | cause |
| rootplant-credit-negative-inert-200-2027-4f60cf96e91f.zip | 4f60cf96e91f | negative_control | inert | – | – | other |
| rootplant-credit-negative-shuffled-200-2026-498910270c33.zip | 498910270c33 | negative_control | shuffled | – | – | nothing_found |
| rootplant-credit-policy\_misconfig-200-2027-15cf935cf64b.zip | 15cf935cf64b | with_cause | – | 6 | 6 | other |
| rootplant-credit-reversed\_grades-200-2027-7410a6b873f2.zip | 7410a6b873f2 | with_cause | – | – | 1 | cause_service |
| rootplant-credit-stale\_cache-200-2026-17e2336687e9.zip | 17e2336687e9 | with_cause | – | 3 | 1 | cause_service |
| rootplant-credit-stand\_in-200-2027-84c981888499.zip | 84c981888499 | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-hot\_swap-200-2027-a35ea383d26e.zip | a35ea383d26e | with_cause | – | 1 | 1 | cause |
| rootplant-healthcare-model\_drift-200-2026-fac0d0eaf2f0.zip | fac0d0eaf2f0 | with_cause | – | 6 | 2 | other |
| rootplant-healthcare-negative-inert-200-2026-052ff4c7500f.zip | 052ff4c7500f | negative_control | inert | – | – | other |
| rootplant-healthcare-negative-shuffled-200-2026-4b2a49aa62b5.zip | 4b2a49aa62b5 | negative_control | shuffled | – | – | nothing_found |
| rootplant-healthcare-paired\_trigger-200-2027-e76b115e6e71.zip | e76b115e6e71 | with_cause | – | – | – | other |
| rootplant-healthcare-partial\_refresh-800-2026-0e1aa538252f.zip | 0e1aa538252f | with_cause | – | 5 | 5 | path |
| rootplant-healthcare-prompt\_injection-200-2026-2cce67ed5707.zip | 2cce67ed5707 | with_cause | – | 3 | 3 | path |
| rootplant-healthcare-silent\_refusal-200-2027-2b3908594bae.zip | 2b3908594bae | with_cause | – | 2 | 2 | other |
| rootplant-healthcare-stale\_cache-200-2027-bdc2c8918bcc.zip | bdc2c8918bcc | with_cause | – | 4 | 2 | other |
| rootplant-healthcare-stand\_in-200-2026-f309ea822c41.zip | f309ea822c41 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-clipped\_answer-800-2026-293ad8a919c6.zip | 293ad8a919c6 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-complement\_ratio-200-2026-c2a7534e60bd.zip | c2a7534e60bd | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-contract\_mismatch-800-2026-871c7e36f218.zip | 871c7e36f218 | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-handoff\_race-200-2027-e02153403786.zip | e02153403786 | with_cause | – | 4 | 4 | path |
| rootplant-logistics-model\_drift-200-2026-99a6e65151ec.zip | 99a6e65151ec | with_cause | – | – | 3 | other |
| rootplant-logistics-negative-inert-200-2026-4e548ce352cc.zip | 4e548ce352cc | negative_control | inert | – | – | other |
| rootplant-logistics-negative-shuffled-200-2027-d3dfebc98d85.zip | d3dfebc98d85 | negative_control | shuffled | – | – | nothing_found |
| rootplant-logistics-policy\_misconfig-800-2026-c93c6bda499f.zip | c93c6bda499f | with_cause | – | 1 | 1 | cause |
| rootplant-logistics-prompt\_injection-800-2026-c786f5d1931e.zip | c786f5d1931e | with_cause | – | 3 | 3 | path |
| rootplant-logistics-tool\_timeout-200-2026-dd3376dbd33d.zip | dd3376dbd33d | with_cause | – | 3 | 3 | path |

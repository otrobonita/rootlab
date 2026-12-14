# Real-world traces: noise, dynamic flows and interaction faults

Status: phase 1 built (2026-11-25). Phases 2 and 3 are planned, after `causal-world-plan.md`: every bundle first comes from a causal world, and these phases build on it. The owner decided on 2026-11-25 that Rootplant's traces
become harder, so that a method cannot pass by rules written for its fault types.

## 1. Why

Rootplant's flows are tidy. Every flow runs the same steps in the same order, every read of shared state carries its link,
every attribute is set, and a fault leaves a clean mark. Customers' traces are not like that. A method that is good on tidy
traces may fail on theirs, and a set of hand-written rules may pass the tidy ones by knowing the fault types.

Four things are missing:

1. **Untidy telemetry.** Links and attributes that an instrumentation leaves out.
2. **Dynamic flows.** Tool calls that are tried again, loops, branches, and sub-agents in parallel.
3. **Interaction faults.** A fault that shows only when two conditions meet, never in one attribute alone.
4. **Model signals.** A slow first token, an answer cut off at the length limit, a tool that answers 200 with nothing.

## 2. Two kinds of change, kept apart

- **Capabilities** are what the generator can do: a knob for missing links, a retry, a loop. They are built openly, and
  they apply to every fault type that exists.
- **Faults that judge a method** are concrete: which step breaks, in which combination, with which mark. A method is judged
  on them only when the author did not read the method (blind fault types, section 7).

A capability is never a fault. With noise switched on, the answer key is the same as without it.

## 3. Phase 1: noise (built)

A scenario may carry `realism`, an object of shares from 0 to 1. Without it, a bundle is byte for byte what it was
(`tests/bundle-hashes.test.ts` is unchanged). With every share at 0, its telemetry is the same but for the bundle id, which
follows the scenario file (RP-OUT-001).

| Rule | Requirement |
| --- | --- |
| RP-SCN-060 | `realism` MAY hold `error_propagation`, `dropped_links`, `dropped_attributes`, `retries`, `slow_first_token` and `truncated_output`, each a number from 0 to 1. Any other key is an error. |
| RP-GEN-070 | `dropped_links`: a link from a flow to a run of shared state is lost with this share, for the whole flow at once: the reading step and the root that mirrors it (RP-GEN-032) both lack it. |
| RP-GEN-071 | `dropped_attributes`: the organisation's own attributes on flow spans are left out with this share. Keys that an SDK or a semantic convention sets (`gen_ai.*`, `service.*`, `error.*` and the like) and the outcome the question is about are kept. |
| RP-GEN-072 | `retries`: a tool call times out once with this share and is tried again. The first try is a new span with `error.type` = `timeout` and status error, in the first third of the call's time; the second try is the call as it was, in the rest. Both sit inside the parent. |
| RP-GEN-073 | `slow_first_token`: once this or `truncated_output` is set, every model call carries `gen_ai.server.time_to_first_token` in seconds, 0.2 to 1.2 when healthy and 4 to 14 for this share. |
| RP-GEN-074 | `truncated_output`: a model answer that ended with `stop` ends with `length` with this share. A refusal (`content_filter`) is left as it is. |
| RP-GEN-075 | The validator counts a retry apart from the span bounds (L1-006). A signal attribute that was left out, a call shortened by a retry and a symptom cut off from its cause by a lost link are warnings, not errors (L2-003). So is a flow that lost every link to shared state (RP-GEN-032): with `dropped_links` at 0.15 and 400 flows, the error made four of seven seeds tried give no bundle at all. |
| RP-GEN-076 | Each knob draws from its own stream (`realism:<knob>`), after the truth is known, on the flow traces only. Turning one knob does not move another. Nothing in the telemetry names the noise (RP-GEN-040). |
| RP-GEN-077 | `error_propagation`: with this share per failed call, every span above it in its trace gets status error too, as when a caller fails because what it called failed. It runs before `retries`, so a call that was tried again and succeeded fails nobody. It is not part of the preset of the app's switch: a scenario file asks for it. |

The noise is in the traces only. Logs and metrics are made from the same flows before the noise and are left as they are.

`src/core/realism.ts` holds the knobs; `tests/realism.test.ts` checks them.

## 4. Phase 2: dynamic flows (planned)

- **Loops.** An agent that is unsure calls the same tool again, from 2 to 15 times, with a cost in tokens and time.
- **Branches.** A step that routes a case one of two ways, so that flows do not share one sequence of steps.
- **Parallel sub-agents.** Two steps under one parent that overlap in time.

Each is a capability with a share, like phase 1, and keeps the answer key. A loop or a branch changes which spans a flow
has, so the answer key's chain must name the spans of the flow it describes; the generator already does that per trace.

## 5. Phase 3: interaction faults and model signals (planned)

- **Interaction faults.** The planted fault acts only where two conditions meet, such as a customer segment and a prompt
  version. The causal model already has an `interaction` edge (`src/core/causal-model.ts`); phase 3 lets a fault type use
  one outside the causal model.
- **Model signals as faults.** A fault whose only mark is a slow first token, an answer cut off at the length limit, or a tool
  that answers with an empty list.

The capability is built openly. The faults that use it are written blind (section 7).

## 6. Where the behaviour is seen

- **Rootplant.** An Advanced control, Real-world noise, sets the shares (phase 1: one switch with a preset). The scenario file
  carries them, so a bundle says how it was made.
- **A tool under test.** A set is made twice from the same scenarios, clean and with noise, with the same answer keys. The
  difference between the two scores is how much a method loses when the telemetry is untidy. The scenario file of each bundle
  says which knobs it was made with.

## 7. Judged by others, not only by Rootlab

1. **Robustness, not discovery.** The published fault types with phase 1 noise. The fault types and the noise are both public,
   so a method may have been built with them in view. A score on them measures tolerance of untidy telemetry, and is reported
   as such.
2. **Blind fault types.** An author who has not read the method under test writes fault types that use phases 2 and 3, such as
   an interaction fault and a fault inside a loop. They go into a held-out set, not into this repository, and a method is
   scored on them before its authors learn how they are made.
3. **The same test for every method.** Every method is scored on the same bundles by the same rules, so that a result is
   never only a method's own word on itself.

## 8. Limits

- The noise is drawn evenly. Real instrumentation fails in patterns: one service, one version, one hour. A later version
  may tie a share to a service.
- Logs and metrics are not noisy yet.
- Retries are of tool calls only, and a retry always succeeds the second time.

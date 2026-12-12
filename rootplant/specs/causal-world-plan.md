# Plan: every bundle from a causal world

Status: steps 1 to 4 are built; step 5 is phases 2 and 3 of `realism-spec.md`, still planned. Written 2026-11-26 after a
review from outside the project, and kept as the reason for the design: section 3 defines the kinds of intervention that the code
and the tests refer to.

What was built, step by step:

- Step 1a: the kinds of intervention in the model (RP-SCN-057, `tests/causal-interventions.test.ts`).
- Step 1b: `src/core/fault-catalogue.ts` makes each credit fault type an intervention on a node of the flows, or a shift of a
  value that a sync run deploys, and adds the nodes a type needs to a copy of the credit model. The generator takes the root,
  the chain and its length from the replay (`tests/fault-catalogue.test.ts`). `poisoned_data` keeps its written narrative.
- Step 2: logistics and healthcare have the credit world in their own terms (their agents, tools, sync flows and keys, their
  own hidden cause, amounts on their scale), with the same catalogue.
- Step 3: a scenario is made from its causal world unless it says `generation: legacy` (RP-SCN-058). A legacy bundle keeps its
  bytes but for the one field in its scenario file.
- Step 4: each world holds an effect of the decision (a follow-up of a denial) that a correlation panel names before the
  cause, and a test holds every world to RP-GEN-067.

Sections 1 to 8 below are the plan as it was written. Where they say "today" or "exists", they mean 2026-11-26.

## 1. The review, and what holds

A reviewer who has not read Rootplant's code wrote that Rootplant "simulates how telemetry looks, not how it arises". Read
against the code on 2026-11-26:

- **True for almost every bundle.** Without `causal_model`, the generator draws the outcome first and lets the values follow
  it (`src/core/types.ts`: "the outcome is drawn first and the values follow it"). A scenario gets a world only when it asks
  for one, and only credit with `poisoned_data` may. So a benchmark built from the defaults scores bundles with a planted
  fault that were all made label first; only their negative controls come from the world.
- **True for the answer key.** For those bundles the chain of a fault is written by hand in the template (`chain`,
  `mechanism`, `narrative`), and the answer key repeats it. It is not derived from anything.
- **So the benchmark measures recognition.** A method that learns how a planted fault looks scores well without finding a
  cause. Rules written after a fault type can do well on that type and on nothing else.
- **Not true that the world is missing.** Rootplant has it: `causal_model` (RP-SCN-050..056, RP-GEN-060..066,
  `src/core/causal-model.ts`). Values are computed from their causes in causal order, with noise at each step; a node may be a
  hidden common cause; edges may be linear, a threshold, a U shape or an interaction; the fault is an intervention on a node;
  the answer key, who is affected and the effect come from a replay with the fault on and off; a fault without effect makes
  the bundle inert. It is used for one combination only: template `credit`, fault `poisoned_data` (RP-SCN-055).

The task is therefore not to write a world, but to make the world the only way a bundle is made.

## 2. The goal

Every bundle comes from a structural causal model of its template. A fault type is an intervention on that model. The answer
key, the affected traces and the measured effect are derived by replay, never written by hand (RP-GEN-064 for all). The
emitter, which turns values into spans, logs and metrics, stays as it is. The label-first generator is kept only to reproduce
old bundles, by their hashes.

## 3. What a fault type becomes

Today's 24 fault types fall into a few kinds of intervention. Each kind is built once, in the model, and serves many types.

| Kind | What changes in the world | Examples of today's types |
| --- | --- | --- |
| Shift | A node's value moves by a weight, for a while or in a share of flows | `poisoned_data`, `model_drift`, `slow_dependency`, `stale_cache` |
| Rewire | An edge is cut, swapped or added: the effect reads the wrong cause, or none | `crossed_fields`, `misrouted_call`, `renamed_setting`, `contract_mismatch`, `reversed_grades` |
| Drop | A value is not passed on, and the effect falls back to a default | `lossy_handoff`, `short_circuit`, `partial_refresh` |
| Time | A read sees an older or a newer state than it should | `handoff_race`, `hot_swap`, `stand_in`, `stale_cache` |
| Repeat | An action runs twice, and what it changes, changes twice | `duplicate_effect` |
| Condition | The intervention acts only where two conditions meet | `paired_trigger`, `complement_ratio` |
| Signal | The intervention acts on a model's or a tool's own output: an empty answer, a cut-off answer, a refusal | `silent_refusal`, `clipped_answer`, `prompt_injection`, `tool_timeout` |

A type keeps its name and its place in the templates, so that old scorecards can be compared. Its definition becomes an entry
in a catalogue: the kind, the node or edge, the weight, the shape (`step` or `intermittent`), and the share of flows. The
narrative that a person reads is written from the derived answer key, not before it.

## 4. The three worlds

- **Credit** exists (`defaultCreditCausalModel`). It needs the nodes that the fault kinds above act on and does not have yet:
  the policy limit read from shared state, the grade mapping, the tool calls and their outputs, the hand-offs between agents.
- **Logistics and healthcare** need a model each, in the same form: the domain values of their steps in causal order, a
  hidden common cause, an absorbed deviation (RP-GEN-066), and the same fault kinds.
- **Distractors.** Each world has values that move with the outcome through a common cause and do not cause it, so that a
  method that follows correlation names the wrong step. The hidden `market_stress` of credit is the pattern.

## 5. How the answer key is made

1. Run the world with the intervention and without it, on the same random streams (RP-GEN-060).
2. A trace is affected when its outcome differs between the two runs (RP-GEN-061).
3. The root is the intervened node or edge. The chain is the nodes on the directed paths from it to the outcome whose values
   differ between the runs in the affected traces, in causal order.
4. The measured effect, with its interval, comes from the replay (RP-GEN-062). No affected trace and an interval around zero
   make the bundle inert (RP-GEN-063).
5. Decoys are the distractors of section 4 and the absorbed deviation; each says why it is not a cause, from the model.

## 6. Steps, one pull request each

1. **The fault catalogue on the credit world.** The kinds of section 3, the missing credit nodes, every credit fault type as a
   catalogue entry. RP-SCN-055 is lifted for credit. Old bundles keep their hashes behind a `generation: legacy` setting. Check:
   for each type, the replay finds affected traces at 60 and 400 flows, and an answer key that names the intervened node.
2. **Logistics and healthcare worlds**, with their catalogues. Check: the same, per template.
3. **The causal world becomes the default.** A scenario without `generation` uses it; the app's Advanced view can switch to
   legacy. `tests/bundle-hashes.test.ts` gets a second set for the new bundles, and the legacy set stays.
4. **A test that a correlation panel fails.** In every world, a method that ranks steps by their correlation with the outcome
   names a distractor first in a stated share of bundles. If it does not, the world has too few distractors and the step fails.
   This is the property the review asked for: a test that can tell a causal method from a correlation panel.
5. **Then `realism-spec.md`'s phases 2 and 3** on top of the worlds: dynamic flows, and noise that the world, not the emitter,
   decides where it can.

## 7. Measured again, and by others

- A method is scored on the new bundles next to the legacy ones, and both scorecards are kept. A method built from rules for
  known fault types is expected to lose most on the new set; that is the point.
- Blind fault types are written as catalogue entries on the worlds by an author who has not read the method under test, and a
  method is scored on them before its authors learn how they are made.

## 8. Limits and open questions

- The distractor that defeats a correlation panel is an effect of the decision, which a method that knows the order of the
  steps can rule out. Distractors through a hidden common cause (`market_stress`) are still weak: they rarely rank first.

- The worlds of logistics and healthcare are the credit world in other terms, as the templates are one shape by design.
  A score on all three is not three pieces of evidence: a method that fits one world fits the others. Worlds with a shape of
  their own, and real traces, are the check on that.

- Three policy types (`policy_misconfig`, `hot_swap`, `renamed_setting`) are one mechanism, a stricter policy, with
  different windows and sizes. What sets them apart in the legacy bundles (a reload, a renamed key) is not in the world yet.
- A stale read (`handoff_race`) changes decisions both ways: its bundles have affected traces, and a net effect near zero.
  That is how such a fault behaves; a method has to find it from the traces that changed, not from a rise in denials.

- Some of today's types were written as a pattern in the spans rather than a change in values. Section 3 maps each to a kind;
  whether every mapping keeps what the type was meant to test is decided type by type in step 1.
- The worlds are made by Rootplant. A method may still learn their shape. The distractors, blind fault types and real traces remain the
  checks on that.
- Speed: a replay doubles the work of a bundle. It is cheap today; measure it in step 1.

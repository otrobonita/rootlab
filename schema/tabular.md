# The tabular projection

Version 0.2 of the format. Licensed under the Apache License, Version 2.0 (`LICENSE`, `NOTICE` in this folder).

Platforms read traces. Libraries read a table of variables per case, an outcome, and sometimes a graph. This document says how the
traces of one bundle (`bundle-format.md` section 4) become such a table, so that every library that is compared reads the same
one. The table is part of what is measured: a change to a rule here changes scores, so it changes the version.

`rootproof prepare` writes it as `tabular.json`, valid against `tabular.schema.json`. It is made from `traces.otlp.json` and the
string `target_outcome`, and from nothing else.

The words MUST, SHOULD and MAY are used as in RFC 2119. Below 1.0 a rule or a name may still change.

## 1. The component of a span

The first of these that the span has:

1. `gen_ai.tool.name`, as `tool:<name>`;
2. `gen_ai.agent.name`, as `agent:<name>`;
3. `service.name` of the resource;
4. `unknown`.

## 2. Flows and runs

- A trace is a **run** of shared state when a span of another trace links to one of its spans.
- Every other trace is a **flow**. A run that no flow read can therefore not be told from a flow: it is a row with no outcome.
- A link to a span that is not in the file is ignored.
- There is one row per flow, sorted by the start of its root span, then by trace ID. A root span has no parent in the trace; of
  several, the first to start counts.
- `start_ms` holds the start of each row: the start of its root span, in whole milliseconds after the start of the first row,
  rounded down. The first row is `0`, and the list never falls. It says when a flow ran, so that a method can compare a calm
  period with the one around the outcome; it is read from the telemetry, like every column, and says nothing of the cause. (0.2)

A row holds the spans of the flow and of every run that one of its spans links to. A run that links to an earlier run does not
bring that one with it.

## 3. The own time of a span

The time of the span that none of its direct children takes: each child in the same trace is clipped to the span, children that
overlap count once, and the rest is the own time, never below 0. Times are whole nanoseconds until the last step, then
milliseconds. A parent that waits on a slow child does not take the child's time.

## 4. Columns

For each component `C` that runs in any row:

| Column | Kind | Value |
|---|---|---|
| `C.own_duration_ms` | numeric | The sum of the own time of `C`'s spans; `null` when `C` did not run |
| `C.error` | binary | `1` when any of them has status code 2, else `0`; `null` when `C` did not run |
| `C.present` | binary | `1` when `C` ran, else `0` |
| `C.<key>` | numeric | For an attribute with a number or a boolean value (`true` is 1, `false` 0): the sum over `C`'s spans |
| `C.<key>=<value>` | binary | For an attribute with a string value, one column per value: `1` when any of `C`'s spans has it, else `0` |

An attribute's column is `null` in a row where no span of `C` carries the attribute, whether `C` did not run or the attribute was
lost. A missing value is not a 0.

Left out:

- attributes whose name ends in `.id`, contains `trace_id` or `span_id`, or starts with `rootplant.`;
- the start and end times of spans as columns (the start of each row is `start_ms`, section 2), and attributes whose value is
  a list or a map;
- strings of 16 to 64 hexadecimal digits;
- string attributes with more than 16 values over the bundle, counted per component after the line above;
- the attribute of the outcome, on the outcome's component.

Columns are sorted by name, by UTF-16 code unit.

## 5. The outcome

`target_outcome` is `<component>.<attribute>=<value>` or `<attribute>=<value>`, split at the first `=`. The component matches by
the name rules of `scoring.md` section 3, with or without its kind (`agent:`, `tool:`). Of several components that match, the one that carries the attribute in most rows is
taken, then the first by name; it is written as `outcome_component`, or `null` when none matches.

`y` holds one value per row: `1` when the attribute has the value, `0` when it has another, `null` when no span of the component
carries it.

## 6. The graph

`otel_dag.edges` holds edges from cause to effect between two different components, seen in the telemetry only:

- a child span calls into its parent: child, then parent;
- of two spans under one parent, one ends before or when the other starts: the earlier, then the later;
- a span of the flow links to a span of a run: the run's, then the flow's.

An edge counts once per row that shows it. To make the graph acyclic, the edges are taken by count, highest first, then by cause
and effect, and an edge that would close a cycle is left out. The edges kept are written sorted by cause, then effect.

The graph says who called whom and in what order. It is no answer: an edge in it is not a proven cause.

## 7. What a tool says it used

A tool or an adapter that reads the table writes `"tabular_version"` in its `settings`, and `"prior_mode"`: `"otel_dag"` when it
uses the graph, `"graph_free"` when it does not.

## 8. Versions

- **0.2**: `start_ms`, the start of each row (section 2). A table of 0.1 does not validate against 0.2; `rootproof prepare` makes
  it again from the same bundle. Every column, `y` and the graph are as in 0.1.
- **0.1**: the first version published.

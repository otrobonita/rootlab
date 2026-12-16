#!/usr/bin/env python3
"""Rootproof Python adapter (adapters-spec.md AD-001..009, rootproof-spec.md section 6.2).

Runs one causal library on every case of a blind folder and writes one answer per case:

    python run_adapter.py --method <dowhy-gcm|causallearn-pc|baro-scipy|econml-dml> --blind <dir> --out <answers-dir>
    python run_adapter.py --plugin <file.py>:<fn> --blind <dir> --out <answers-dir>

What it reads (AD-001): for each folder `cases/<bundle_id>/` it opens `query.json` and `tabular.json` and nothing else. A plugin
is given the case folder and may also read `traces.otlp.json`; a blind folder holds no answer key. The adapter never opens
`blind-index.json`, `ground-truth.json` or `scenario.yaml`. It makes no network call.

How a case runs (AD-003, AD-008): cases run one at a time in a worker process (multiprocessing, spawn). The worker imports the
library once, then takes one case at a time over a pipe. The parent waits `--timeout-s` for each case; on a time-out it kills the
worker (terminate, then kill), writes `status: "error"` for that case and starts a fresh worker for the next. An exception in a
case, or a worker that dies, is also an `error` for that case only. The seed is set again at the start of every case, so a case's
answer does not depend on the cases before it (AD-006).

From library output to components (AD-004), in short (the details are next to each method below):

- Every method names components, never columns: a column `C.k` of `tabular.json` belongs to the component in its `component`
  field, and a component is named once, by its strongest column, which goes into `attribute`.
- baro-scipy: a test per column between flows with y=1 and y=0; a component's effect is the largest effect of its columns that
  pass Benjamini-Hochberg at q <= 0.05.
- causallearn-pc: a component is a suspect when one of its columns has an edge with `y` in the PC-stable graph that is not
  oriented y -> column; ranked by the largest |Pearson r| with y of those columns.
- dowhy-gcm: one node per component (its column most correlated with y) in a DAG taken from `otel_dag`; a component's score is
  the intrinsic causal influence of its node on y (its Shapley share of the variance of y).
- econml-dml: a LinearDML average treatment effect of each column on y, controlled for the other upstream components; per
  component its largest |ATE| that passes Benjamini-Hochberg at q <= 0.05.

Ties everywhere are broken by the component's name (by code point), so the order is total.
"""

from __future__ import annotations

import argparse
import importlib.metadata
import importlib.util
import json
import math
import multiprocessing as mp
import os
import re
import sys
import time
import traceback
from pathlib import Path
from typing import Any, Callable

ADAPTER_NAME = "rootproof-python-adapter"
ADAPTER_VERSION = "0.1.0"
ANSWER_VERSION = "0.1"
TABULAR_VERSION = "0.2"
MIN_FLOWS = 10  # same as the baseline (rootproof-spec.md 6.1, step 1)
MAX_SUSPECTS = 20  # answer.schema.json
MAX_ERROR = 2000  # answer.schema.json, `error`
BUNDLE_ID = re.compile(r"^[0-9a-f]{12}$")
# The only files of a case the built-in methods open (AD-001).
ALLOWED_FILES = frozenset({"query.json", "tabular.json"})
WORKER_ENV = {"PYTHONHASHSEED": "0"}
SCHEMA_PATH = Path(__file__).resolve().parent.parent.parent / "schema" / "answer.schema.json"

# Settings of each method. Every value that changes the answer is here and is written into tool.settings (AD-002).
BARO_SETTINGS: dict[str, Any] = {
    "method": "baro-scipy",
    "tests_numeric": "ks_2samp+mannwhitneyu",
    "combine_numeric": "bonferroni_min_of_two",
    "tests_binary": "fisher_exact",
    "effect": "ks_statistic",
    "fdr": "benjamini_hochberg",
    "alpha_fdr": 0.05,
    "min_flow_traces": MIN_FLOWS,
    "scope": "ancestors_of_outcome_component",
    "prior_mode": "otel_dag",
}
PC_SETTINGS: dict[str, Any] = {
    "method": "causallearn-pc",
    "algorithm": "pc",
    "stable": True,
    "indep_test": "fisherz",
    "alpha": 0.05,
    "depth": 3,
    "uc_rule": 0,
    "uc_priority": 2,
    "missing": "column_mean",
    "rank_tolerance": 1e-6,
    "exclude": "outcome_component",
    "suspect_edges": "into_or_unoriented",
    "rank_by": "abs_pearson_r",
    "min_flow_traces": MIN_FLOWS,
    "prior_mode": "graph_free",
}
GCM_SETTINGS: dict[str, Any] = {
    "method": "dowhy-gcm",
    "model": "InvertibleStructuralCausalModel",
    "graph": "otel_dag_latent_projection",
    "node_per_component": "column_max_abs_pearson_r",
    "missing": "column_mean",
    "assign_quality": "GOOD",
    "attribution": "intrinsic_causal_influence",
    "attribution_func": "variance",
    "prediction_model": "approx",
    "num_training_samples": 2000,
    "num_samples_randomization": 100,
    "num_samples_baseline": 200,
    "shapley": "PERMUTATION",
    "num_permutations": 10,
    "n_jobs": 1,
    "min_share": 0.1,
    "min_flow_traces": MIN_FLOWS,
    "prior_mode": "otel_dag",
}
DML_SETTINGS: dict[str, Any] = {
    "method": "econml-dml",
    "estimator": "LinearDML",
    "scope": "ancestors_of_outcome_component",
    "treatment": "one_column",
    "treatment_scale": "binary_0_to_1_numeric_per_sd",
    "controls": "columns_of_other_candidate_components",
    "controls_cap": 30,
    "controls_rank": "variance_after_min_max_scaling",
    "missing_controls": "column_mean",
    "controls_scaling": "standardised",
    "model_y": "LassoCV(cv=3, alphas=10)",
    "model_t_numeric": "LassoCV(cv=3, alphas=10)",
    "model_t_binary": "LogisticRegressionCV(cv=3, Cs=5, max_iter=1000)",
    "cv": 3,
    "inference": "ate_inference",
    "fdr": "benjamini_hochberg",
    "alpha_fdr": 0.05,
    "effect": "abs_ate",
    "min_flow_traces": MIN_FLOWS,
    "prior_mode": "otel_dag",
}


# ---------------------------------------------------------------------------------------------------------------------------
# Reading a case


def read_case_file(case_dir: Path, name: str) -> Any:
    """Opens one of the allowed files of a case, and only those (AD-001)."""
    if name not in ALLOWED_FILES:
        raise PermissionError(f"the adapter does not read {name}")
    with open(case_dir / name, "r", encoding="utf-8") as fh:
        return json.load(fh)


def by_text(name: str) -> str:
    """Sort key by UTF-16 code unit, like the baseline (names are mostly ASCII)."""
    return name.encode("utf-16-be").decode("latin-1")


def r4(x: float) -> float:
    return float(round(x, 4))


def fmt_q(q: float) -> str:
    return "below 0.0001" if q < 0.0001 else f"{q:.4f}"


def outcome_is_testable(table: dict) -> bool:
    """Fewer than 10 flows, no outcome component, or an outcome with one value: nothing to explain (baseline step 1)."""
    if table.get("flows", 0) < MIN_FLOWS or table.get("outcome_component") is None:
        return False
    return len({v for v in table["y"] if v is not None}) > 1


def upstream_of(table: dict) -> set[str]:
    """Components with a path to the outcome's component in otel_dag, the component itself left out (as the baseline)."""
    target = table["outcome_component"]
    upstream: set[str] = set()
    if target is None:
        return upstream
    reached = [target]
    while reached:
        effect = reached.pop()
        for edge in table["otel_dag"]["edges"]:
            if edge["effect"] != effect or edge["cause"] in upstream or edge["cause"] == target:
                continue
            upstream.add(edge["cause"])
            reached.append(edge["cause"])
    return upstream


def pairs(values: list, y: list) -> tuple[list[float], list[int]]:
    """The rows where both the column and y are set."""
    xs: list[float] = []
    ys: list[int] = []
    for v, o in zip(values, y):
        if v is None or o is None:
            continue
        xs.append(float(v))
        ys.append(int(o))
    return xs, ys


def pick_best(rows: list[dict], stronger: Callable[[dict], tuple]) -> list[dict]:
    """One row per component, the strongest by `stronger` (a sort key, smaller is stronger), then components in that order."""
    best: dict[str, dict] = {}
    for row in rows:
        held = best.get(row["component"])
        if held is None or (stronger(row), by_text(row["column"])) < (stronger(held), by_text(held["column"])):
            best[row["component"]] = row
    return sorted(best.values(), key=lambda r: (stronger(r), by_text(r["component"])))


# ---------------------------------------------------------------------------------------------------------------------------
# baro-scipy
#
# Scope: the columns of components upstream of `outcome_component` in otel_dag. Per column, the rows where it and y are set are
# split by y (1 = the outcome, 0 = not), both groups non-empty, at least 10 rows, more than one value.
#   numeric column: two-sample Kolmogorov-Smirnov and Mann-Whitney U (two-sided); p = min(1, 2 * min(p_ks, p_mwu)), a
#                   Bonferroni correction for taking the smaller of two tests; effect = the KS statistic D.
#   binary column:  Fisher's exact test (two-sided) on the 2x2 table of (value != 0) by y; effect = |rate(y=1) - rate(y=0)|,
#                   which is the KS statistic D of a 0/1 variable, so both kinds share one scale (0..1).
# Benjamini-Hochberg (scipy.stats.false_discovery_control, method "bh") over all columns tested; keep q <= 0.05.
# Mapping: per component its column with the largest effect (ties: smaller q, then column name); components ranked by that
# effect, then q, then name. score = effect, attribute = the column.


def method_baro(table: dict) -> list[dict]:
    import numpy as np
    from scipy import stats

    upstream = upstream_of(table)
    tested: list[dict] = []
    for col in table["columns"]:
        if col["component"] not in upstream:
            continue
        xs, ys = pairs(col["values"], table["y"])
        x1 = [x for x, o in zip(xs, ys) if o == 1]
        x0 = [x for x, o in zip(xs, ys) if o == 0]
        if len(xs) < MIN_FLOWS or not x1 or not x0 or len(set(xs)) < 2:
            continue
        if col["kind"] == "binary":
            a = sum(1 for x in x1 if x != 0)
            b = sum(1 for x in x0 if x != 0)
            p = float(stats.fisher_exact([[a, len(x1) - a], [b, len(x0) - b]]).pvalue)
            effect = abs(a / len(x1) - b / len(x0))
            test = "Fisher's exact test"
        else:
            ks = stats.ks_2samp(x1, x0)
            mw = stats.mannwhitneyu(x1, x0, alternative="two-sided")
            p = min(1.0, 2.0 * min(float(ks.pvalue), float(mw.pvalue)))
            effect = float(ks.statistic)
            test = f"KS p {float(ks.pvalue):.3g}, Mann-Whitney U p {float(mw.pvalue):.3g}"
        if math.isnan(p) or math.isnan(effect):
            continue
        tested.append({"component": col["component"], "column": col["name"], "p": p, "effect": effect,
                       "n1": len(x1), "n0": len(x0), "test": test})
    if not tested:
        return []
    q = stats.false_discovery_control(np.array([t["p"] for t in tested]), method="bh")
    kept = []
    for t, qi in zip(tested, q):
        t["q"] = float(qi)
        if t["q"] <= BARO_SETTINGS["alpha_fdr"]:
            kept.append(t)
    ranked = pick_best(kept, lambda r: (-r["effect"], r["q"]))
    return [{
        "component": r["component"],
        "score": r4(r["effect"]),
        "attribute": r["column"],
        "reason": (f"Effect {r['effect']:.4f} between {r['n1']} flows with the outcome and {r['n0']} without "
                   f"({r['test']}), q {fmt_q(r['q'])}."),
    } for r in ranked]


# ---------------------------------------------------------------------------------------------------------------------------
# Shared by causallearn-pc and dowhy-gcm: a dense matrix from the table.


def dense_column(values: list, rows: list[int]) -> list[float] | None:
    """The column over the given rows, a null replaced by the mean of the set values; None when under 10 values are set or the
    column is constant."""
    present = [float(values[i]) for i in rows if values[i] is not None]
    if len(present) < MIN_FLOWS:
        return None
    mean = sum(present) / len(present)
    out = [float(values[i]) if values[i] is not None else mean for i in rows]
    if max(out) - min(out) == 0:
        return None
    return out


def pearson(a: Any, b: Any) -> float:
    import numpy as np

    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    a = a - a.mean()
    b = b - b.mean()
    den = math.sqrt(float((a * a).sum()) * float((b * b).sum()))
    return 0.0 if den == 0 else max(-1.0, min(1.0, float((a * b).sum()) / den))


# ---------------------------------------------------------------------------------------------------------------------------
# causallearn-pc
#
# Graph-free: otel_dag is not read. Input: y and every column of every component except `outcome_component` (whose columns
# describe the outcome itself, not a cause), over the rows where y is set, a null replaced by the column's mean.
# Constant columns are dropped. Columns that are linear combinations of y and earlier columns (by name) are dropped, so the
# correlation matrix has full rank and every Fisher-z test can invert its sub-matrix: a column is kept when the part of it that
# y and the kept columns do not explain has a variance share above `rank_tolerance`. A column that y explains in full (a copy
# of the outcome, such as a later status) is dropped with them and never a suspect: no test can tell it from the outcome.
# PC-stable, fisherz, alpha 0.05, depth (max_k) 3, causal-learn's default orientation rules. Should causal-learn still report a
# singular matrix, the case is run once more with rank_tolerance 1e-3, and then it is an `error`.
# Mapping: a component is a suspect when one of its columns has an edge with y that PC did not orient away from y: X -> y,
# X - y or X <-> y count, y -> X does not (PC says X follows from the outcome). causal-learn writes X -> y as
# graph[X, y] = -1 and graph[y, X] = 1. Per component the column kept with the largest |Pearson r| with y; components ranked by
# that |r|, then name. score = |r|.


def pc_matrix(table: dict, tolerance: float) -> tuple[Any, list[dict]]:
    import numpy as np

    rows = [i for i, o in enumerate(table["y"]) if o is not None]
    y = np.array([float(table["y"][i]) for i in rows])
    target = table["outcome_component"]
    kept_cols: list[dict] = []
    std = lambda v: (v - v.mean()) / v.std()  # noqa: E731
    basis = [std(y) / math.sqrt(len(rows))]  # orthonormal vectors spanning y and the kept columns
    data = [y]
    for col in table["columns"]:
        if col["component"] == target:
            continue
        dense = dense_column(col["values"], rows)
        if dense is None:
            continue
        v = std(np.array(dense)) / math.sqrt(len(rows))
        resid = v.copy()
        for b in basis:
            resid -= float(resid @ b) * b
        share = float(resid @ resid)  # share of the column's variance not explained so far
        if share > tolerance:
            basis.append(resid / math.sqrt(share))
            data.append(np.array(dense))
            kept_cols.append({"component": col["component"], "column": col["name"]})
    return np.column_stack(data), kept_cols


def method_pc(table: dict, seed: int) -> list[dict]:
    import numpy as np
    from causallearn.search.ConstraintBased.PC import pc

    np.random.seed(seed)  # PC is deterministic; set for safety (AD-006)
    for tolerance in (PC_SETTINGS["rank_tolerance"], 1e-3):
        data, kept = pc_matrix(table, tolerance)
        if not kept:
            return []
        try:
            cg = pc(data, alpha=PC_SETTINGS["alpha"], indep_test="fisherz", stable=True, uc_rule=0, uc_priority=2,
                    max_k=PC_SETTINGS["depth"], show_progress=False, verbose=False)
        except ValueError as err:
            if "singular" in str(err) and tolerance != 1e-3:
                continue
            raise
        g = cg.G.graph
        # edge j - 0 present and not 0 -> j (graph[0, j] == -1 and graph[j, 0] == 1)
        adjacent = [j for j in range(1, data.shape[1])
                    if (g[0, j] != 0 or g[j, 0] != 0) and not (g[0, j] == -1 and g[j, 0] == 1)]
        break
    y = data[:, 0]
    found = [{"component": kept[j - 1]["component"], "column": kept[j - 1]["column"], "r": pearson(data[:, j], y),
              "n": len(y), "why": "linked to the outcome in the PC-stable graph, not as its effect"} for j in adjacent]
    ranked = pick_best(found, lambda r: (-abs(r["r"]),))
    return [{
        "component": r["component"],
        "score": r4(abs(r["r"])),
        "attribute": r["column"],
        "reason": f"Column {r['why']} (fisherz, alpha 0.05, depth 3); Pearson r {r['r']:.4f} with the outcome over {r['n']} flows.",
    } for r in ranked]


# ---------------------------------------------------------------------------------------------------------------------------
# dowhy-gcm
#
# Nodes: one per component upstream of `outcome_component` in otel_dag (as baro-scipy), plus the outcome y (0/1 as a number).
# A component's node is its column with the largest |Pearson r| with y over the rows where y is set (a null replaced by the
# column's mean, constant columns skipped; ties by column name). The edges are otel_dag's latent projection onto these nodes:
# c -> d when otel_dag has a path from c to d through no other node kept (the outcome's component stands for y).
# gcm.auto.assign_causal_mechanisms (quality GOOD) and gcm.fit, with the seed set first (gcm.util.general.set_random_seed) and
# joblib held to one process (gcm.config.set_default_n_jobs(1)), which makes it both faster and repeatable.
# gcm.intrinsic_causal_influence on y: each node's own noise gets its Shapley share of the variance of y (prediction model
# "approx", 2000 training samples, 100 randomisation and 200 baseline samples, permutation Shapley with 10 permutations).
# Intrinsic influence rather than gcm.attribute_anomalies over the flows with y=1 keeps a case within seconds, since it does not
# evaluate the graph once per flow.
# Mapping: a component's score is the share of its node; y's own noise is not a suspect. A component is a suspect when its share
# is above 0 and at least `min_share` (0.1) of the sum of |share| over all nodes, y's own included; ranked by share, then name.
# attribute = the column that stood for the component.


def method_gcm(table: dict, seed: int) -> list[dict]:
    import networkx as nx
    import numpy as np
    import pandas as pd
    from dowhy import gcm
    from dowhy.gcm.shapley import ShapleyApproximationMethods, ShapleyConfig
    from dowhy.gcm.util.general import set_random_seed

    gcm.config.disable_progress_bars()
    gcm.config.set_default_n_jobs(GCM_SETTINGS["n_jobs"])
    outcome = "__outcome__"
    target = table["outcome_component"]
    upstream = upstream_of(table)
    rows = [i for i, o in enumerate(table["y"]) if o is not None]
    y = [float(table["y"][i]) for i in rows]
    chosen: dict[str, tuple[str, list[float], float]] = {}
    for col in table["columns"]:
        if col["component"] not in upstream:
            continue
        dense = dense_column(col["values"], rows)
        if dense is None:
            continue
        r = abs(pearson(dense, y))
        held = chosen.get(col["component"])
        if held is None or (-r, by_text(col["name"])) < (-held[2], by_text(held[0])):
            chosen[col["component"]] = (col["name"], dense, r)
    if not chosen:
        return []
    # Latent projection of otel_dag onto the chosen components and the outcome.
    children: dict[str, list[str]] = {}
    for e in table["otel_dag"]["edges"]:
        children.setdefault(e["cause"], []).append(e["effect"])
    kept = set(chosen) | {target}
    graph = nx.DiGraph()
    graph.add_nodes_from(sorted(chosen, key=by_text))
    graph.add_node(outcome)
    for c in sorted(chosen, key=by_text):
        seen: set[str] = set()
        stack = list(children.get(c, []))
        while stack:
            d = stack.pop()
            if d in seen:
                continue
            seen.add(d)
            if d in kept:
                graph.add_edge(c, outcome if d == target else d)
            else:
                stack.extend(children.get(d, []))
    graph.remove_nodes_from([n for n in list(graph.nodes) if n != outcome and not nx.has_path(graph, n, outcome)])
    if graph.number_of_nodes() < 2:
        return []
    df = pd.DataFrame({c: chosen[c][1] for c in graph.nodes if c != outcome})
    df[outcome] = y
    set_random_seed(seed)
    scm = gcm.InvertibleStructuralCausalModel(graph)
    gcm.auto.assign_causal_mechanisms(scm, df, quality=gcm.auto.AssignmentQuality.GOOD)
    gcm.fit(scm, df)
    set_random_seed(seed)
    attr = gcm.intrinsic_causal_influence(
        scm, outcome, prediction_model=GCM_SETTINGS["prediction_model"],
        num_training_samples=GCM_SETTINGS["num_training_samples"],
        num_samples_randomization=GCM_SETTINGS["num_samples_randomization"],
        num_samples_baseline=GCM_SETTINGS["num_samples_baseline"],
        shapley_config=ShapleyConfig(approximation_method=ShapleyApproximationMethods.PERMUTATION,
                                     num_permutations=GCM_SETTINGS["num_permutations"], n_jobs=GCM_SETTINGS["n_jobs"]),
    )
    share = {node: float(v) for node, v in attr.items()}
    total = sum(abs(v) for v in share.values())
    if total == 0:
        return []
    found = [{"component": c, "column": chosen[c][0], "share": s, "r": chosen[c][2]}
             for c, s in share.items() if c != outcome and s > 0 and s / total >= GCM_SETTINGS["min_share"]]
    ranked = pick_best(found, lambda r: (-r["share"],))
    return [{
        "component": r["component"],
        "score": r4(r["share"]),
        "attribute": r["column"],
        "reason": (f"Intrinsic causal influence {r['share']:.4f} on the variance of the outcome over {len(df)} flows "
                   f"({100 * r['share'] / total:.1f}% of all shares); node column |r| {r['r']:.4f} with the outcome."),
    } for r in ranked]


# ---------------------------------------------------------------------------------------------------------------------------
# econml-dml
#
# Candidates: the components upstream of `outcome_component` in otel_dag (as baro-scipy). For each column of a candidate
# (numeric or binary, more than one value, at least 10 rows where it and y are set), over those rows:
#   T = the column; binary T is 0/1 (discrete_treatment=True), numeric T is standardised, so the ATE is per standard deviation.
#   Y = y (0/1, as a number: the ATE is a change in the share of flows with the outcome).
#   W = columns of the other candidate components, a null replaced by the column's mean, constant ones dropped; at most 30, those
#       with the largest variance after min-max scaling to [0, 1] (ties by name), so that units do not decide; then
#       standardised, so the nuisance models converge fast.
#   LinearDML(model_y=LassoCV(cv=3, alphas=10), model_t=LassoCV(cv=3, alphas=10), or LogisticRegressionCV(cv=3, Cs=5) for
#             binary T, cv=3, random_state=seed), fit(Y, T, W=W); ATE from T=0 to T=1 and its p-value from ate_inference().
#   A column whose fit fails (for example a rare binary value that a cross-fitting fold does not hold) is left out.
# Benjamini-Hochberg over all columns tested; keep q <= 0.05.
# Mapping: per component its column with the largest |ATE| (ties: smaller q, then column name); components ranked by |ATE|,
# then q, then name. score = r4(|ATE|), on the scale above (per switch for binary, per SD for numeric), attribute = the column.


def method_dml(table: dict, seed: int) -> list[dict]:
    import numpy as np
    from econml.dml import LinearDML
    from scipy import stats
    from sklearn.linear_model import LassoCV, LogisticRegressionCV

    np.random.seed(seed)
    upstream = upstream_of(table)
    y_all = table["y"]
    cand = [c for c in table["columns"] if c["component"] in upstream]
    all_rows = [i for i, o in enumerate(y_all) if o is not None]
    tested: list[dict] = []
    for col in cand:
        rows = [i for i in all_rows if col["values"][i] is not None]
        if len(rows) < MIN_FLOWS:
            continue
        t = np.array([float(col["values"][i]) for i in rows])
        if t.max() == t.min():
            continue
        y = np.array([float(y_all[i]) for i in rows])
        if y.max() == y.min():
            continue
        # Controls: other components' columns over these rows, ranked by scaled variance.
        controls = []
        for other in cand:
            if other["component"] == col["component"]:
                continue
            dense = dense_column(other["values"], rows)
            if dense is None:
                continue
            w = np.array(dense)
            scaled = (w - w.min()) / (w.max() - w.min())
            controls.append((-float(scaled.var()), by_text(other["name"]), w))
        controls.sort(key=lambda c: (c[0], c[1]))
        W = None
        if controls:
            W = np.column_stack([c[2] for c in controls[:DML_SETTINGS["controls_cap"]]])
            W = (W - W.mean(axis=0)) / W.std(axis=0)
        binary = col["kind"] == "binary"
        if binary:
            t = (t != 0).astype(int)
            model_t: Any = LogisticRegressionCV(cv=3, Cs=5, max_iter=1000, random_state=seed)
        else:
            t = (t - t.mean()) / t.std()
            model_t = LassoCV(cv=3, alphas=10, random_state=seed)
        est = LinearDML(model_y=LassoCV(cv=3, alphas=10, random_state=seed), model_t=model_t, discrete_treatment=binary, cv=3,
                        random_state=seed)
        try:
            est.fit(y, t, W=W)
            inf = est.ate_inference(T0=0, T1=1)
            ate = float(np.ravel(inf.mean_point)[0])
            p = float(np.ravel(inf.pvalue())[0])
        except (AttributeError, ValueError, np.linalg.LinAlgError):
            continue
        if math.isnan(ate) or math.isnan(p):
            continue
        tested.append({"component": col["component"], "column": col["name"], "ate": ate, "p": p, "n": len(rows),
                       "w": 0 if W is None else W.shape[1], "binary": binary})
    if not tested:
        return []
    q = stats.false_discovery_control(np.array([x["p"] for x in tested]), method="bh")
    kept = []
    for x, qi in zip(tested, q):
        x["q"] = float(qi)
        if x["q"] <= DML_SETTINGS["alpha_fdr"]:
            kept.append(x)
    ranked = pick_best(kept, lambda r: (-abs(r["ate"]), r["q"]))
    return [{
        "component": r["component"],
        "score": r4(abs(r["ate"])),
        "attribute": r["column"],
        "reason": (f"LinearDML ATE {r['ate']:.4f} on the outcome {'from 0 to 1' if r['binary'] else 'per standard deviation'} "
                   f"over {r['n']} flows with {r['w']} controls, q {fmt_q(r['q'])}."),
    } for r in ranked]


# ---------------------------------------------------------------------------------------------------------------------------
# The methods, one line each: id, library (whose version is tool.version, AD-009), prior_mode, default settings, the other
# packages whose version changes the result (tool.settings.dependencies), and the function. Every method takes the same flags:
# --blind, --out, --seed (default 0), --timeout-s (default 30), --start-timeout-s (default 300), --quiet.
REGISTRY: dict[str, dict[str, Any]] = {
    "baro-scipy": {"library": "scipy", "prior_mode": "otel_dag", "settings": BARO_SETTINGS, "seeded": False,
                   "dependencies": ("numpy",), "run": lambda t, seed: method_baro(t)},
    "causallearn-pc": {"library": "causal-learn", "prior_mode": "graph_free", "settings": PC_SETTINGS, "seeded": True,
                       "dependencies": ("numpy", "scipy"), "run": lambda t, seed: method_pc(t, seed)},
    "dowhy-gcm": {"library": "dowhy", "prior_mode": "otel_dag", "settings": GCM_SETTINGS, "seeded": True,
                  "dependencies": ("networkx", "numpy", "pandas", "scikit-learn", "scipy"),
                  "run": lambda t, seed: method_gcm(t, seed)},
    "econml-dml": {"library": "econml", "prior_mode": "otel_dag", "settings": DML_SETTINGS, "seeded": True,
                   "dependencies": ("numpy", "scikit-learn", "scipy", "statsmodels"),
                   "run": lambda t, seed: method_dml(t, seed)},
}
METHODS = tuple(REGISTRY)
# Which library each method runs (kept for readers and tests).
METHOD_LIBRARY = {m: r["library"] for m, r in REGISTRY.items()}


# ---------------------------------------------------------------------------------------------------------------------------
# Answers


def version_of(package: str) -> str:
    try:
        return importlib.metadata.version(package)
    except importlib.metadata.PackageNotFoundError:
        return "not-installed"


def method_tool(method: str, seed: int) -> dict:
    entry = REGISTRY[method]
    out = dict(entry["settings"])
    if entry["seeded"]:
        out["seed"] = seed
    out["tabular_version"] = TABULAR_VERSION
    out["dependencies"] = {p: version_of(p) for p in entry["dependencies"]}
    library = entry["library"]
    return {"name": library, "version": version_of(library), "settings": out}


def adapter_block(mode: str, timeout_s: float) -> dict:
    # prior_mode and tabular_version belong to the method, so they are in tool.settings only, as in the baseline
    settings: dict[str, Any] = {"mode": mode, "timeout_s": timeout_s}
    return {"name": ADAPTER_NAME, "version": ADAPTER_VERSION, "settings": settings}


def make_answer(query: dict, tool: dict, adapter: dict, status: str, suspects: list[dict], error: str | None = None) -> dict:
    answer: dict[str, Any] = {
        "answer_version": ANSWER_VERSION,
        "bundle_id": query["bundle_id"],
        "target_outcome": query["target_outcome"],
        "tool": tool,
        "adapter": adapter,
        "status": status,
        "suspects": suspects[:MAX_SUSPECTS] if status == "found" else [],
    }
    if status == "error":
        answer["error"] = (error or "unknown error")[:MAX_ERROR]
    return answer


def run_method(method: str, case_dir: Path, seed: int) -> tuple[str, list[dict]]:
    table = read_case_file(case_dir, "tabular.json")
    if not outcome_is_testable(table):
        return "nothing_found", []
    suspects = REGISTRY[method]["run"](table, seed)
    for s in suspects:
        s["component"] = s["component"][:200]
        s["attribute"] = s["attribute"][:200]
        s["reason"] = s["reason"][:2000]
    return ("found" if suspects else "nothing_found"), suspects


def load_plugin(spec: str) -> tuple[Any, Callable]:
    path, sep, fn_name = spec.rpartition(":")
    if not sep or not path or not fn_name:
        raise ValueError("--plugin wants <file.py>:<fn>")
    file = Path(path).resolve()
    mod_spec = importlib.util.spec_from_file_location("rootproof_plugin", file)
    if mod_spec is None or mod_spec.loader is None:
        raise ValueError(f"cannot import {file}")
    module = importlib.util.module_from_spec(mod_spec)
    mod_spec.loader.exec_module(module)
    fn = getattr(module, fn_name, None)
    if not callable(fn):
        raise ValueError(f"{file.name} has no function {fn_name}")
    return module, fn


def plugin_tool(module: Any) -> dict | None:
    """The tool a plugin declares: a module-level TOOL = {"name", "version", "settings"?}, or TOOL_NAME and TOOL_VERSION."""
    tool = getattr(module, "TOOL", None)
    if isinstance(tool, dict) and tool.get("name") and tool.get("version"):
        return dict(tool)
    name, version = getattr(module, "TOOL_NAME", None), getattr(module, "TOOL_VERSION", None)
    if name and version:
        return {"name": str(name), "version": str(version)}
    return None


def finish_plugin_answer(result: Any, query: dict, module: Any, adapter: dict) -> dict:
    """Fills what a plugin may leave out and checks the rest; a ValueError marks the case as an error."""
    if not isinstance(result, dict):
        raise ValueError(f"plugin returned {type(result).__name__}, not a dict")
    answer = dict(result)
    for key in ("bundle_id", "target_outcome"):
        if key in answer and answer[key] != query[key]:
            raise ValueError(f"plugin answered {key} {answer[key]!r}, the case is {query[key]!r}")
        answer[key] = query[key]
    answer.setdefault("answer_version", ANSWER_VERSION)
    if "tool" not in answer:
        tool = plugin_tool(module)
        if tool is None:
            raise ValueError("plugin gave no tool and declares no TOOL or TOOL_NAME/TOOL_VERSION")
        answer["tool"] = tool
    answer.setdefault("adapter", adapter)
    if "suspects" not in answer or not isinstance(answer["suspects"], list):
        raise ValueError("plugin answer has no suspects list")
    if "status" not in answer:
        answer["status"] = "found" if answer["suspects"] else "nothing_found"
    order = ["answer_version", "bundle_id", "target_outcome", "tool", "adapter", "status", "suspects"]
    return {k: answer[k] for k in order if k in answer} | {k: v for k, v in answer.items() if k not in order}


class SchemaCheck:
    def __init__(self) -> None:
        import jsonschema

        with open(SCHEMA_PATH, "r", encoding="utf-8") as fh:
            schema = json.load(fh)
        self.validator = jsonschema.Draft202012Validator(schema)

    def problem(self, answer: dict) -> str | None:
        errors = sorted(self.validator.iter_errors(answer), key=lambda e: list(e.absolute_path))
        if not errors:
            return None
        e = errors[0]
        return f"invalid answer at /{'/'.join(str(p) for p in e.absolute_path)}: {e.message}"[:500]


# ---------------------------------------------------------------------------------------------------------------------------
# Worker process


def worker_main(conn: Any, mode: str, target: str, seed: int, timeout_s: float) -> None:
    """Imports the library once, then answers one case per message until it gets None."""
    import warnings

    warnings.filterwarnings("ignore")
    try:
        module = fn = None
        if mode == "method":
            if target == "dowhy-gcm":
                from dowhy import gcm

                gcm.config.disable_progress_bars()
            elif target == "causallearn-pc":
                import causallearn.search.ConstraintBased.PC  # noqa: F401
            elif target == "econml-dml":
                import econml.dml  # noqa: F401
            else:
                import scipy.stats  # noqa: F401
            tool = method_tool(target, seed)
        else:
            module, fn = load_plugin(target)
            tool = plugin_tool(module) or {"name": Path(target.rpartition(":")[0]).stem, "version": "unknown"}
        label = target if mode == "method" else f"{Path(target.rpartition(':')[0]).name}:{target.rpartition(':')[2]}"
        adapter = adapter_block(f"{mode}:{label}", timeout_s)
        check = SchemaCheck()
        conn.send(("ready", {"tool": tool, "adapter": adapter}))
    except BaseException as err:  # noqa: BLE001
        conn.send(("failed", f"{type(err).__name__}: {err}"))
        return
    while True:
        case = conn.recv()
        if case is None:
            return
        case_dir = Path(case)
        query: dict = {}
        try:
            query = read_case_file(case_dir, "query.json")
            if mode == "method":
                status, suspects = run_method(target, case_dir, seed)
                answer = make_answer(query, tool, adapter, status, suspects)
            else:
                import random

                random.seed(seed)
                result = fn(str(case_dir), dict(query))
                answer = finish_plugin_answer(result, query, module, adapter)
            problem = check.problem(answer)
            if problem is not None:
                raise ValueError(problem)
            conn.send(("answer", answer))
        except BaseException as err:  # noqa: BLE001
            tb = traceback.extract_tb(err.__traceback__)
            where = f" at {Path(tb[-1].filename).name}:{tb[-1].lineno}" if tb else ""
            conn.send(("error", f"{type(err).__name__}: {err}{where}"))


class Worker:
    def __init__(self, mode: str, target: str, seed: int, timeout_s: float, start_timeout_s: float) -> None:
        self.args = (mode, target, seed, timeout_s)
        self.start_timeout_s = start_timeout_s
        self.proc: Any = None
        self.conn: Any = None
        self.info: dict | None = None

    def start(self) -> None:
        # A spawned worker is a new interpreter that inherits the environment: fix the hash seed, so that set order repeats
        # from run to run (AD-006). Threads are left to the libraries: OMP_NUM_THREADS=1 made dowhy-gcm six times slower, and
        # the byte-for-byte test passes without it.
        for key in WORKER_ENV:
            os.environ[key] = WORKER_ENV[key]
        ctx = mp.get_context("spawn")
        parent, child = ctx.Pipe()
        self.proc = ctx.Process(target=worker_main, args=(child, *self.args), daemon=True)
        self.proc.start()
        child.close()
        self.conn = parent
        if not parent.poll(self.start_timeout_s):
            self.stop()
            raise RuntimeError(f"worker did not start within {self.start_timeout_s} s")
        kind, payload = parent.recv()
        if kind != "ready":
            self.stop()
            raise RuntimeError(f"worker could not start: {payload}")
        self.info = payload

    def stop(self) -> None:
        if self.proc is not None and self.proc.is_alive():
            self.proc.terminate()
            self.proc.join(5)
            if self.proc.is_alive():
                self.proc.kill()
                self.proc.join(5)
        if self.conn is not None:
            self.conn.close()
        self.proc = self.conn = None

    def close(self) -> None:
        if self.conn is not None:
            try:
                self.conn.send(None)
                self.proc.join(5)
            except (OSError, EOFError, BrokenPipeError):
                pass
        self.stop()

    def run(self, case_dir: Path, timeout_s: float) -> tuple[str, Any]:
        """('answer', dict) or ('error', reason). A time-out or a dead worker kills it; the next call starts a new one."""
        if self.proc is None:
            self.start()
        try:
            self.conn.send(str(case_dir))
            if not self.conn.poll(timeout_s):
                self.stop()
                return "error", f"timed out after {timeout_s:g} s"
            return self.conn.recv()
        except (EOFError, OSError, BrokenPipeError):
            code = self.proc.exitcode if self.proc is not None else None
            self.stop()
            return "error", f"worker process exited (code {code})"


# ---------------------------------------------------------------------------------------------------------------------------
# Main


def list_cases(blind: Path) -> list[Path]:
    """The folders of the cases. One without query.json is none: a run before may have left it empty."""
    cases = blind / "cases"
    if not cases.is_dir():
        raise SystemExit(f"error: {cases} is not a folder")
    return sorted(p for p in cases.iterdir() if BUNDLE_ID.match(p.name) and (p / "query.json").is_file())


def write_answer(out: Path, answer: dict) -> None:
    with open(out / f"{answer['bundle_id']}.answer.json", "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(answer, indent=2, ensure_ascii=False, allow_nan=False) + "\n")


def registry_json() -> list[dict]:
    """The methods as plain JSON, for adapters/registry.json (python run_adapter.py --list-methods)."""
    return [{"id": m, "library": r["library"], "prior_mode": r["prior_mode"], "seeded": r["seeded"],
             "dependencies": list(r["dependencies"]), "settings": r["settings"],
             "flags": ["--blind", "--out", "--seed", "--timeout-s", "--start-timeout-s", "--quiet"]}
            for m, r in REGISTRY.items()]


def run(argv: list[str] | None = None) -> int:
    if "--list-methods" in (sys.argv[1:] if argv is None else argv):
        print(json.dumps(registry_json(), indent=2))
        return 0
    ap = argparse.ArgumentParser(description="Run a causal library on a Rootproof blind folder and write answers.")
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--method", choices=METHODS)
    which.add_argument("--plugin", metavar="FILE.py:FN")
    ap.add_argument("--blind", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--timeout-s", type=float, default=30.0, help="per case (default 30)")
    ap.add_argument("--start-timeout-s", type=float, default=300.0, help="for importing the library (default 300)")
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--list-methods", action="store_true", help="print the methods and their settings as JSON, and stop")
    args = ap.parse_args(argv)

    mode, target = ("method", args.method) if args.method else ("plugin", args.plugin)
    cases = list_cases(args.blind)
    args.out.mkdir(parents=True, exist_ok=True)
    worker = Worker(mode, target, args.seed, args.timeout_s, args.start_timeout_s)
    started = time.monotonic()
    counts = {"found": 0, "nothing_found": 0, "error": 0}
    try:
        worker.start()
        assert worker.info is not None
        for case_dir in cases:
            t0 = time.monotonic()
            kind, payload = worker.run(case_dir, args.timeout_s)
            if kind == "answer":
                answer = payload
            else:
                try:  # the parent reads query.json itself only to name the case in an error answer
                    query = read_case_file(case_dir, "query.json")
                except Exception:  # noqa: BLE001
                    query = {"bundle_id": case_dir.name, "target_outcome": "unknown"}
                answer = make_answer(query, worker.info["tool"], worker.info["adapter"], "error", [], str(payload))
            write_answer(args.out, answer)
            counts[answer["status"]] += 1
            if not args.quiet:
                print(f"{case_dir.name} {answer['status']} {time.monotonic() - t0:.1f}s"
                      + (f" ({answer.get('error')})" if answer["status"] == "error" else ""), flush=True)
    finally:
        worker.close()
    total = time.monotonic() - started
    print(f"{len(cases)} cases in {total:.1f} s: {counts['found']} found, {counts['nothing_found']} nothing_found, "
          f"{counts['error']} error", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(run())

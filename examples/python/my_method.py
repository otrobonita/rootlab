"""A method of your own, in the shape the Python adapter runs with --plugin.

    python adapters/python/run_adapter.py --plugin examples/python/my_method.py:predict --blind <blind> --out <answers>

The adapter calls predict(case_dir, query) once per case, in a process of its own. case_dir holds query.json and tabular.json
(schema/tabular.md): one row per flow, columns grouped by component, and the outcome y. Return a dict with "suspects", most
likely first; the adapter fills in the rest and checks the answer against schema/answer.schema.json.

The method here is a stand-in: each component upstream of the outcome is scored by the strongest correlation of one of its
columns with the outcome. Replace the body of predict with your own method; keep its name and what it returns.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

TOOL = {"name": "my-method", "version": "0.1.0", "settings": {"min_abs_r": 0.2, "max_suspects": 5}}


def predict(case_dir: str, query: dict) -> dict:
    table = json.loads((Path(case_dir) / "tabular.json").read_text(encoding="utf-8"))
    y = pd.Series(table["y"], dtype="float")
    if y.nunique(dropna=True) < 2:
        return {"status": "nothing_found", "suspects": []}

    # The components with a path to the outcome in the telemetry graph, so a component downstream of it is never named
    edges = [(e["cause"], e["effect"]) for e in table["otel_dag"]["edges"]]
    upstream, frontier = set(), {table["outcome_component"]}
    while frontier:
        frontier = {c for c, e in edges if e in frontier and c not in upstream}
        upstream |= frontier

    scores: dict[str, tuple[float, str]] = {}
    for col in table["columns"]:
        if col["component"] not in upstream:
            continue
        x = pd.Series(col["values"], dtype="float")
        if x.nunique(dropna=True) < 2:
            continue
        r = x.corr(y)
        if pd.notna(r) and abs(r) > scores.get(col["component"], (0.0, ""))[0]:
            scores[col["component"]] = (abs(r), col["name"])

    ranked = sorted(scores.items(), key=lambda kv: -kv[1][0])
    suspects = [
        {"component": component, "reason": f"{name}: |r| = {r:.2f} with the outcome"}
        for component, (r, name) in ranked
        if r >= TOOL["settings"]["min_abs_r"]
    ][: TOOL["settings"]["max_suspects"]]
    return {"suspects": suspects}

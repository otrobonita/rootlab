"""Tests of run_adapter.py (Task 9, AD-001..009) on small synthetic blind folders.

Run from the repository root: adapters/python/.venv/Scripts/python -m pytest adapters/python/tests -q
"""

from __future__ import annotations

import json
import random
import subprocess
import sys
from pathlib import Path

import jsonschema
import pytest

HERE = Path(__file__).resolve().parent
ADAPTER = HERE.parent / "run_adapter.py"
ROOT = HERE.parent.parent.parent
ANSWER_SCHEMA = json.loads((ROOT / "schema" / "answer.schema.json").read_text(encoding="utf-8"))
TABULAR_SCHEMA = json.loads((ROOT / "schema" / "tabular.schema.json").read_text(encoding="utf-8"))
METHODS = ["baro-scipy", "causallearn-pc", "dowhy-gcm", "econml-dml"]

sys.path.insert(0, str(HERE.parent))
import run_adapter  # noqa: E402

PLANTED = "a1a1a1a1a1a1"  # tool:fetch drives the outcome
NOSIGNAL = "b2b2b2b2b2b2"  # the outcome is a coin
TINY = "c3c3c3c3c3c3"  # 5 flows: too few
TRAP = "TRAP-ground-truth-must-not-be-read"


def column(name: str, component: str, kind: str, values: list) -> dict:
    return {"name": name, "component": component, "kind": kind, "values": values}


def make_table(bundle_id: str, flows: int, planted: bool, seed: int) -> dict:
    rng = random.Random(seed)
    stale = [1 if rng.random() < 0.3 else 0 for _ in range(flows)]
    if planted:
        y = [(1 if rng.random() < 0.9 else 0) if s else (1 if rng.random() < 0.1 else 0) for s in stale]
    else:
        y = [1 if rng.random() < 0.4 else 0 for _ in range(flows)]
    y[0] = None  # one flow whose outcome was not seen
    noise = lambda mu, sd: [round(rng.gauss(mu, sd), 3) for _ in range(flows)]  # noqa: E731
    other_present = [1 if rng.random() < 0.8 else 0 for _ in range(flows)]
    other_load = [v if p else None for v, p in zip(noise(5, 1), other_present)]
    cols = [
        column("agent:checker.own_duration_ms", "agent:checker", "numeric", noise(40, 5)),
        column("agent:checker.present", "agent:checker", "binary", [1] * flows),
        column("agent:checker.score", "agent:checker", "numeric", noise(0.5, 0.1)),
        column("agent:other.load", "agent:other", "numeric", other_load),
        column("agent:other.present", "agent:other", "binary", other_present),
        column("agent:policy.own_duration_ms", "agent:policy", "numeric", noise(10, 2)),
        column("tool:fetch.feed.stale", "tool:fetch", "binary", stale),
        column("tool:fetch.own_duration_ms", "tool:fetch", "numeric", noise(100, 10)),
        column("tool:fetch.present", "tool:fetch", "binary", [1] * flows),
    ]
    edges = [
        ("agent:checker", "agent:policy"),
        ("agent:other", "agent:policy"),
        ("tool:fetch", "agent:checker"),
        ("tool:fetch", "agent:policy"),
    ]
    table = {
        "tabular_version": "0.2",
        "bundle_id": bundle_id,
        "target_outcome": "policy.decision=deny",
        "outcome_component": "agent:policy",
        "flows": flows,
        "start_ms": [i * 1000 for i in range(flows)],
        "y": y,
        "columns": cols,
        "otel_dag": {"edges": [{"cause": c, "effect": e, "count": flows} for c, e in edges]},
    }
    jsonschema.validate(table, TABULAR_SCHEMA)
    return table


def write_case(blind: Path, table: dict, trap: bool = True) -> Path:
    case = blind / "cases" / table["bundle_id"]
    case.mkdir(parents=True)
    query = {"blind_version": "0.1", "bundle_id": table["bundle_id"], "target_outcome": table["target_outcome"],
             "projection": "tabular"}
    (case / "query.json").write_text(json.dumps(query), encoding="utf-8")
    (case / "tabular.json").write_text(json.dumps(table), encoding="utf-8")
    if trap:  # what a blind folder never holds; the adapter must not open it (AD-001)
        (case / "ground-truth.json").write_text(json.dumps({"cause": TRAP}), encoding="utf-8")
        (case / "scenario.yaml").write_text(f"fault: {TRAP}\n", encoding="utf-8")
    return case


@pytest.fixture(scope="module")
def blind(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("blind")
    write_case(root, make_table(PLANTED, 200, True, 1))
    write_case(root, make_table(NOSIGNAL, 200, False, 2))
    write_case(root, make_table(TINY, 5, True, 3))
    (root / "blind-index.json").write_text(json.dumps({"trap": TRAP}), encoding="utf-8")
    return root


def run_cli(*args: str, timeout: float = 600) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(ADAPTER), *args, "--quiet"], capture_output=True, text=True, timeout=timeout)


def answers(out: Path) -> dict[str, dict]:
    return {p.name.split(".")[0]: json.loads(p.read_text(encoding="utf-8")) for p in sorted(out.glob("*.answer.json"))}


@pytest.fixture(scope="module")
def runs(blind: Path, tmp_path_factory: pytest.TempPathFactory) -> dict[str, tuple[Path, Path]]:
    """Each method run twice into two folders, with the same seed."""
    out: dict[str, tuple[Path, Path]] = {}
    for method in METHODS:
        pair = []
        for k in (1, 2):
            folder = tmp_path_factory.mktemp(f"{method}-{k}")
            res = run_cli("--method", method, "--blind", str(blind), "--out", str(folder), "--seed", "0", "--timeout-s", "120")
            assert res.returncode == 0, res.stderr
            pair.append(folder)
        out[method] = (pair[0], pair[1])
    return out


@pytest.mark.parametrize("method", METHODS)
def test_valid_answer_per_case(method: str, runs: dict) -> None:
    got = answers(runs[method][0])
    assert set(got) == {PLANTED, NOSIGNAL, TINY}
    for bundle_id, answer in got.items():
        jsonschema.validate(answer, ANSWER_SCHEMA)
        assert answer["bundle_id"] == bundle_id
        assert answer["status"] != "error", answer.get("error")
    assert got[TINY]["status"] == "nothing_found"


@pytest.mark.parametrize("method", METHODS)
def test_same_bytes_with_the_same_seed(method: str, runs: dict) -> None:
    first, second = runs[method]
    names = sorted(p.name for p in first.glob("*.answer.json"))
    assert names == sorted(p.name for p in second.glob("*.answer.json"))
    for name in names:
        assert (first / name).read_bytes() == (second / name).read_bytes(), name
        assert b"\r\n" not in (first / name).read_bytes()


@pytest.mark.parametrize("method", METHODS)
def test_tool_adapter_and_settings(method: str, runs: dict) -> None:
    answer = answers(runs[method][0])[PLANTED]
    library = run_adapter.METHOD_LIBRARY[method]
    from importlib.metadata import version

    assert answer["tool"]["name"] == library
    assert answer["tool"]["version"] == version(library)
    settings = answer["tool"]["settings"]
    expected = "graph_free" if method == "causallearn-pc" else "otel_dag"
    assert run_adapter.REGISTRY[method]["prior_mode"] == expected
    assert settings["prior_mode"] == expected
    assert settings["tabular_version"] == "0.2"
    assert settings["method"] == method
    if method != "baro-scipy":
        assert settings["seed"] == 0
    assert answer["adapter"]["name"] == "rootproof-python-adapter"
    assert answer["adapter"]["version"] == run_adapter.ADAPTER_VERSION
    assert "prior_mode" not in answer["adapter"]["settings"]


def test_baro_ranks_the_planted_cause_first(runs: dict) -> None:
    answer = answers(runs["baro-scipy"][0])[PLANTED]
    assert answer["status"] == "found"
    assert answer["suspects"][0]["component"] == "tool:fetch"
    assert answer["suspects"][0]["attribute"] == "tool:fetch.feed.stale"
    assert all(s["component"] != "agent:policy" for s in answer["suspects"])  # the outcome's own component


def test_baro_finds_nothing_without_a_signal(runs: dict) -> None:
    assert answers(runs["baro-scipy"][0])[NOSIGNAL]["status"] == "nothing_found"


@pytest.mark.parametrize("method", ["causallearn-pc", "dowhy-gcm", "econml-dml"])
def test_other_methods_name_the_planted_cause(method: str, runs: dict) -> None:
    answer = answers(runs[method][0])[PLANTED]
    assert answer["status"] == "found"
    assert answer["suspects"][0]["component"] == "tool:fetch"


def test_registry_lists_every_method() -> None:
    assert set(run_adapter.REGISTRY) == set(METHODS)
    for method, entry in run_adapter.REGISTRY.items():
        assert entry["settings"]["method"] == method
        assert entry["settings"]["prior_mode"] == entry["prior_mode"]
        json.dumps(entry["settings"])  # plain JSON, so a registry file can be built from it


def test_components_once_each(runs: dict) -> None:
    for method in METHODS:
        for answer in answers(runs[method][0]).values():
            names = [s["component"] for s in answer["suspects"]]
            assert len(names) == len(set(names)), method


PLUGIN = '''
import json, os, time
TOOL = {"name": "toy-plugin", "version": "9.9.9", "settings": {"prior_mode": "graph_free", "tabular_version": "0.2"}}

def raises(case_dir, query):
    if query["bundle_id"] == "%(first)s":
        raise RuntimeError("boom")
    return {"status": "found", "suspects": [{"component": "tool:fetch"}]}

def sleeps(case_dir, query):
    if query["bundle_id"] == "%(first)s":
        time.sleep(60)
    return {"status": "nothing_found", "suspects": []}

def invalid(case_dir, query):
    if query["bundle_id"] == "%(first)s":
        return {"status": "found", "suspects": []}
    return ["not", "a", "dict"]

def reads(case_dir, query):
    with open(os.path.join(case_dir, "tabular.json"), encoding="utf-8") as fh:
        table = json.load(fh)
    return {"status": "found", "suspects": [{"component": table["columns"][0]["component"], "score": 1}]}
'''


@pytest.fixture(scope="module")
def plugin_file(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("plugin") / "toy_plugin.py"
    path.write_text(PLUGIN % {"first": PLANTED}, encoding="utf-8")
    return path


def test_a_raising_plugin_errors_one_case_and_goes_on(blind: Path, plugin_file: Path, tmp_path: Path) -> None:
    res = run_cli("--plugin", f"{plugin_file}:raises", "--blind", str(blind), "--out", str(tmp_path))
    assert res.returncode == 0, res.stderr
    got = answers(tmp_path)
    for answer in got.values():
        jsonschema.validate(answer, ANSWER_SCHEMA)
    assert got[PLANTED]["status"] == "error"
    assert "boom" in got[PLANTED]["error"]
    assert got[NOSIGNAL]["status"] == "found"
    assert got[NOSIGNAL]["tool"] == {"name": "toy-plugin", "version": "9.9.9",
                                     "settings": {"prior_mode": "graph_free", "tabular_version": "0.2"}}
    assert got[NOSIGNAL]["adapter"]["name"] == "rootproof-python-adapter"
    assert got[TINY]["status"] == "found"


def test_a_time_out_errors_one_case_and_goes_on(blind: Path, plugin_file: Path, tmp_path: Path) -> None:
    res = run_cli("--plugin", f"{plugin_file}:sleeps", "--blind", str(blind), "--out", str(tmp_path), "--timeout-s", "3")
    assert res.returncode == 0, res.stderr
    got = answers(tmp_path)
    assert got[PLANTED]["status"] == "error"
    assert "timed out" in got[PLANTED]["error"]
    jsonschema.validate(got[PLANTED], ANSWER_SCHEMA)
    assert got[NOSIGNAL]["status"] == "nothing_found"
    assert got[TINY]["status"] == "nothing_found"


def test_an_invalid_plugin_answer_is_an_error(blind: Path, plugin_file: Path, tmp_path: Path) -> None:
    res = run_cli("--plugin", f"{plugin_file}:invalid", "--blind", str(blind), "--out", str(tmp_path))
    assert res.returncode == 0, res.stderr
    got = answers(tmp_path)
    assert all(a["status"] == "error" for a in got.values())
    assert "invalid answer" in got[PLANTED]["error"]
    assert "not a dict" in got[NOSIGNAL]["error"]
    for answer in got.values():
        jsonschema.validate(answer, ANSWER_SCHEMA)


def test_a_plugin_may_read_the_case(blind: Path, plugin_file: Path, tmp_path: Path) -> None:
    res = run_cli("--plugin", f"{plugin_file}:reads", "--blind", str(blind), "--out", str(tmp_path))
    assert res.returncode == 0, res.stderr
    assert answers(tmp_path)[PLANTED]["suspects"] == [{"component": "agent:checker", "score": 1}]


# --- AD-001: what the adapter opens --------------------------------------------------------------------------------------

_opened: list[str] = []


def _audit(event: str, args: tuple) -> None:
    if event == "open" and args and isinstance(args[0], (str, bytes, Path)):
        _opened.append(str(args[0]))


class FakeConn:
    """Stands in for the worker's pipe, so the worker loop runs in this process under the audit hook."""

    def __init__(self, cases: list[Path]) -> None:
        self.inbox: list = [str(c) for c in cases] + [None]
        self.sent: list = []

    def send(self, msg: object) -> None:
        self.sent.append(msg)

    def recv(self) -> object:
        return self.inbox.pop(0)


def test_a_folder_without_a_query_is_no_case(tmp_path: Path) -> None:
    case = write_case(tmp_path, make_table(PLANTED, 20, True, 1))
    (tmp_path / "cases" / "0123456789ab").mkdir()  # what an earlier `rootproof prepare --force` left behind
    (tmp_path / "cases" / "notes").mkdir()
    assert run_adapter.list_cases(tmp_path) == [case]


def test_never_opens_anything_but_query_and_tabular(blind: Path) -> None:
    sys.addaudithook(_audit)  # cannot be removed; it only records
    cases = run_adapter.list_cases(blind)
    for method in METHODS:
        _opened.clear()
        conn = FakeConn(cases)
        run_adapter.worker_main(conn, "method", method, 0, 30.0)
        assert conn.sent[0][0] == "ready"
        assert [m[0] for m in conn.sent[1:]] == ["answer"] * len(cases)
        case_files = [Path(p) for p in _opened if str(blind) in p]
        assert case_files, "the audit hook saw no read of the blind folder"
        assert {p.name for p in case_files} <= {"query.json", "tabular.json"}, method
        assert not any(TRAP in json.dumps(m) for m in conn.sent)


def test_read_case_file_refuses_other_names(blind: Path) -> None:
    case = blind / "cases" / PLANTED
    for name in ("ground-truth.json", "scenario.yaml", "traces.otlp.json", "../blind-index.json"):
        with pytest.raises(PermissionError):
            run_adapter.read_case_file(case, name)


def test_the_registry_holds_each_method_as_run_adapter_describes_it():
    # adapters/registry.json is what an interface lists; its Python entries must say what --list-methods says
    registry = json.loads((Path(__file__).resolve().parents[2] / "registry.json").read_text(encoding="utf-8"))
    listed = {a["id"]: a for a in registry["adapters"] if a["kind"] == "library"}
    methods = {m["id"]: m for m in run_adapter.registry_json()}
    assert sorted(listed) == sorted(methods)
    for mid, m in methods.items():
        entry = listed[mid]
        assert (entry["library"], entry["prior_mode"], entry["seeded"]) == (m["library"], m["prior_mode"], m["seeded"])
        assert entry["settings"] == m["settings"]
        assert entry["command"][3] == mid

"""Fetches the fixed sample of rootplant-dev-v3, 30 bundles, from Hugging Face and checks each one.

    python examples/python/fetch_sample.py

The sample is listed in datasets/published/dev-v3-sample.json: the path of each bundle in the dataset and its SHA-256. This
script downloads those files only, checks every hash, and copies the bundles into one folder, examples/python/work/dev-v3-sample/
unless --out says otherwise. A file whose hash differs is not kept, and the script stops. Needs huggingface_hub; no account.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
MANIFEST = ROOT / "datasets" / "published" / "dev-v3-sample.json"
REPO = "Otrobonita/rootplant-dev-v3"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", default=str(HERE / "work" / "dev-v3-sample"), help="the folder to copy the bundles into")
    args = parser.parse_args()

    try:
        from huggingface_hub import hf_hub_download
    except ImportError:
        print("Install huggingface_hub first: python -m pip install -r examples/python/requirements.txt", file=sys.stderr)
        return 1

    files: dict[str, str] = json.loads(MANIFEST.read_text(encoding="utf-8"))["files"]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for i, (name, expected) in enumerate(sorted(files.items()), 1):
        target = out / Path(name).name
        if target.exists() and sha256(target) == expected:
            print(f"{i:2}/{len(files)} {target.name} (already here)")
            continue
        cached = Path(hf_hub_download(REPO, name, repo_type="dataset"))
        got = sha256(cached)
        if got != expected:
            print(f"{name}: SHA-256 {got}, the manifest says {expected}. Stopped.", file=sys.stderr)
            return 1
        shutil.copyfile(cached, target)
        print(f"{i:2}/{len(files)} {target.name}")
    print(f"{len(files)} bundles in {out}, every SHA-256 as in {MANIFEST.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Build the extension repository index with SHA-256 checksums."""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def package_files(package_dir: Path) -> dict[str, str]:
    files: dict[str, str] = {}
    for path in sorted(package_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(package_dir).as_posix()
        if relative.startswith("."):
            continue
        files[relative] = sha256(path)
    return files


def build_index() -> dict:
    extensions = []
    for manifest_path in sorted(ROOT.glob("*/manifest.json")):
        package_dir = manifest_path.parent
        manifest = json.loads(manifest_path.read_text())
        extensions.append(
            {
                "id": manifest["id"],
                "name": manifest["name"],
                "version": manifest["version"],
                "apiVersion": manifest["apiVersion"],
                "path": package_dir.name,
                "files": package_files(package_dir),
            }
        )
    return {"formatVersion": 1, "extensions": extensions}


def main() -> int:
    index = build_index()
    rendered = json.dumps(index, indent=2, sort_keys=True) + "\n"
    index_path = ROOT / "index.json"
    if "--check" in sys.argv:
        if not index_path.exists() or index_path.read_text() != rendered:
            print("index.json is out of date; run scripts/build-index.py", file=sys.stderr)
            return 1
        print("index.json is up to date")
        return 0
    index_path.write_text(rendered)
    print(f"wrote {index_path} ({len(index['extensions'])} extensions)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

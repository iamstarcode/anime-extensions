#!/usr/bin/env python3
"""Shared helpers for the extension repository scripts."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "scripts"
ID_RE = re.compile(r"^[a-z0-9_.-]+$")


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


def load_manifest(package_dir: Path) -> dict:
    return json.loads((package_dir / "manifest.json").read_text())


def package_dirs(ids: list[str] | None = None) -> list[Path]:
    if ids:
        dirs = []
        for ext_id in ids:
            if not ID_RE.match(ext_id):
                raise ValueError(f"invalid extension id {ext_id!r}")
            package_dir = ROOT / ext_id
            if not (package_dir / "manifest.json").is_file():
                raise ValueError(f"extension {ext_id!r} not found")
            dirs.append(package_dir)
        return dirs
    return sorted(path.parent for path in ROOT.glob("*/manifest.json"))


def index_data(dirs: list[Path]) -> dict:
    extensions = []
    for package_dir in dirs:
        manifest = load_manifest(package_dir)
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

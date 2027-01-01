#!/usr/bin/env python3
"""Validate packages, rebuild index.json, and optionally create package zips."""

from __future__ import annotations

import argparse
import subprocess
import sys
import zipfile
from pathlib import Path

from common import ROOT, SCRIPTS, load_manifest, package_dirs
from validate import validate_package


def zip_package(package_dir: Path, dist_dir: Path) -> Path:
    manifest = load_manifest(package_dir)
    zip_path = dist_dir / f"{manifest['id']}-{manifest['version']}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(package_dir.rglob("*")):
            if not path.is_file():
                continue
            relative = path.relative_to(package_dir).as_posix()
            if relative.startswith("."):
                continue
            archive.write(path, relative)
    return zip_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate and build extension packages")
    parser.add_argument("ids", nargs="*", help="optional extension ids; defaults to all")
    parser.add_argument("--check", action="store_true", help="check index.json without writing")
    parser.add_argument("--zip", action="store_true", help="write dist/<id>-<version>.zip archives")
    args = parser.parse_args()

    try:
        dirs = package_dirs(args.ids or None)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    if not dirs:
        print("error: no extension packages found", file=sys.stderr)
        return 1

    errors: list[str] = []
    for package_dir in dirs:
        errors.extend(validate_package(package_dir))
    if errors:
        for err in errors:
            print(f"error: {err}", file=sys.stderr)
        return 1

    command = [sys.executable, str(SCRIPTS / "build-index.py")]
    if args.check:
        command.append("--check")
    result = subprocess.run(command, cwd=ROOT)
    if result.returncode != 0:
        return result.returncode

    if args.zip and not args.check:
        dist_dir = ROOT / "dist"
        dist_dir.mkdir(exist_ok=True)
        for package_dir in dirs:
            path = zip_package(package_dir, dist_dir)
            print(f"wrote {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

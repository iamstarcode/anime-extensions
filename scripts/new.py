#!/usr/bin/env python3
"""Scaffold a new Extension API v1 package."""

from __future__ import annotations

import argparse
import re
import shutil
from pathlib import Path

from common import ID_RE, ROOT


def default_name(ext_id: str) -> str:
    return " ".join(part.capitalize() for part in re.split(r"[-_.]+", ext_id) if part)


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a new extension package")
    parser.add_argument("id", help="extension id (lowercase letters, digits, _ . -)")
    parser.add_argument("--name", help="display name")
    parser.add_argument("--force", action="store_true", help="overwrite an existing package")
    args = parser.parse_args()

    if not ID_RE.match(args.id):
        parser.error("id must match [a-z0-9_.-]+")
    name = args.name or default_name(args.id)
    target = ROOT / args.id
    if target.exists():
        if not args.force:
            parser.error(f"{target} already exists (use --force to overwrite)")
        shutil.rmtree(target)
    target.mkdir(parents=True)

    template = ROOT / "template"
    replacements = {"__ID__": args.id, "__NAME__": name}
    files = [
        (template / "manifest.json.tmpl", target / "manifest.json"),
        (template / "index.js.tmpl", target / "index.js"),
    ]
    for src, dest in files:
        content = src.read_text()
        for old, new in replacements.items():
            content = content.replace(old, new)
        dest.write_text(content)

    tests_dir = ROOT / "tests"
    tests_dir.mkdir(exist_ok=True)
    test_file = tests_dir / f"{args.id}.test.mjs"
    test_file.write_text(
        f"""import test from 'node:test';
import assert from 'node:assert/strict';
import {{ fileURLToPath }} from 'node:url';
import {{ loadExtension }} from '../scripts/harness.mjs';

const packageDir = fileURLToPath(new URL('../{args.id}', import.meta.url));

test('registers its source', () => {{
  const {{ sources }} = loadExtension(packageDir);
  assert.equal(typeof sources['{args.id}'].search, 'function');
}});
"""
    )

    print(f"created {args.id} ({name})")
    print(f"  {target / 'manifest.json'}")
    print(f"  {target / 'index.js'}")
    print(f"  {test_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

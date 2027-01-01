#!/usr/bin/env python3
"""Validate extension packages before testing or building."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

from common import ID_RE, SCRIPTS, load_manifest, package_dirs

VALID_SETTING_TYPES = {"toggle", "text", "select"}


def valid_host(host: str) -> bool:
    host = str(host or "").strip().lower()
    if not host or any(ch in host for ch in "/:?#@"):
        return False
    if host.startswith("*."):
        host = host[2:]
    if not host or host.startswith(".") or host.endswith("."):
        return False
    return "." in host


def host_matches(pattern: str, host: str) -> bool:
    pattern = str(pattern or "").strip().lower()
    host = str(host or "").strip().lower().rstrip(".")
    if pattern.startswith("*."):
        suffix = pattern[1:]
        return host.endswith(suffix) and len(host) > len(suffix)
    return host == pattern


def allows_host(manifest: dict, host: str) -> bool:
    hosts = manifest.get("hosts", [])
    if not isinstance(hosts, list):
        return False
    return any(host_matches(h, host) for h in hosts)


def manifest_errors(package_dir: Path, manifest: dict) -> list[str]:
    errors: list[str] = []
    ext_id = manifest.get("id", "")
    if not isinstance(ext_id, str) or not ID_RE.match(ext_id):
        errors.append(f"extension id {ext_id!r} must match [a-z0-9_.-]+")
    elif package_dir.name != ext_id:
        errors.append(f"manifest id {ext_id!r} does not match directory name {package_dir.name!r}")
    if not str(manifest.get("name", "")).strip():
        errors.append("extension name is empty")
    if not str(manifest.get("version", "")).strip():
        errors.append("extension version is empty")
    if manifest.get("apiVersion") != 1:
        errors.append("apiVersion must be 1")

    hosts = manifest.get("hosts", [])
    browser_hosts = manifest.get("browserHosts", [])
    if not isinstance(hosts, list) or not isinstance(browser_hosts, list):
        errors.append("hosts and browserHosts must be arrays")
        hosts, browser_hosts = [], []
    for host in list(hosts) + list(browser_hosts):
        if not valid_host(host):
            errors.append(f"invalid host {host!r}")
    for host in browser_hosts:
        if not allows_host(manifest, host):
            errors.append(f"browser host {host!r} is not declared in hosts")
    concurrency = manifest.get("hostConcurrency", {})
    if not isinstance(concurrency, dict):
        errors.append("hostConcurrency must be an object")
    else:
        for host, count in concurrency.items():
            if str(host).startswith("*.") or not allows_host(manifest, host):
                errors.append(f"hostConcurrency configures undeclared host {host!r}")
            if not isinstance(count, int) or isinstance(count, bool) or count <= 0:
                errors.append(f"hostConcurrency for {host!r} must be positive")

    sources = manifest.get("sources", [])
    if not isinstance(sources, list) or not sources:
        errors.append("extension must declare at least one source")
        sources = []
    seen_sources: set[str] = set()
    for source in sources:
        if not isinstance(source, dict):
            errors.append("each source must be an object")
            continue
        source_id = str(source.get("id", "")).strip()
        if not source_id:
            errors.append("source id is empty")
        elif source_id in seen_sources:
            errors.append(f"source {source_id!r} is declared twice")
        seen_sources.add(source_id)
        if not str(source.get("name", "")).strip():
            errors.append(f"source {source_id!r} name is empty")
        max_eps = source.get("maxConcurrentEpisodes", 0)
        if not isinstance(max_eps, int) or isinstance(max_eps, bool) or max_eps < 0:
            errors.append(f"source {source_id!r} maxConcurrentEpisodes is invalid")
        seen_feeds: set[str] = set()
        for feed in source.get("feeds", []) or []:
            if not isinstance(feed, dict):
                errors.append(f"source {source_id!r} feed must be an object")
                continue
            feed_id = str(feed.get("id", ""))
            if not ID_RE.match(feed_id):
                errors.append(f"source {source_id!r} feed id {feed_id!r} must match [a-z0-9_.-]+")
            if not str(feed.get("name", "")).strip():
                errors.append(f"source {source_id!r} feed {feed_id!r} has an empty name")
            if feed_id in seen_feeds:
                errors.append(f"source {source_id!r} declares feed {feed_id!r} twice")
            seen_feeds.add(feed_id)

    seen_settings: set[str] = set()
    for setting in manifest.get("settings", []) or []:
        if not isinstance(setting, dict):
            errors.append("each setting must be an object")
            continue
        key = str(setting.get("key", "")).strip()
        if not key:
            errors.append("setting key is empty")
        elif key in seen_settings:
            errors.append(f"setting {key!r} is declared twice")
        seen_settings.add(key)
        setting_type = setting.get("type")
        if setting_type not in VALID_SETTING_TYPES:
            errors.append(f"setting {key!r} has invalid type {setting_type!r}")
        if setting_type == "select" and not setting.get("options"):
            errors.append(f"setting {key!r} has no options")

    return errors


def node_registration_errors(package_dir: Path) -> list[str]:
    node = shutil.which("node")
    if not node:
        print(f"warning: node not found; skipping runtime registration check for {package_dir.name}", file=sys.stderr)
        return []
    result = subprocess.run(
        [node, str(SCRIPTS / "check-extension.mjs"), str(package_dir)],
        text=True,
        capture_output=True,
    )
    if result.returncode != 0:
        return [(result.stderr or result.stdout).strip() or "runtime registration check failed"]
    return []


def validate_package(package_dir: Path) -> list[str]:
    errors: list[str] = []
    manifest_path = package_dir / "manifest.json"
    if not manifest_path.is_file():
        return [f"{package_dir}: missing manifest.json"]
    if not (package_dir / "index.js").is_file():
        errors.append(f"{package_dir.name}: missing index.js")
    try:
        manifest = load_manifest(package_dir)
    except (OSError, json.JSONDecodeError) as exc:
        return [f"{package_dir.name}: invalid manifest.json: {exc}"]
    errors.extend(manifest_errors(package_dir, manifest))
    if (package_dir / "index.js").is_file():
        errors.extend(node_registration_errors(package_dir))
    return errors


def main() -> int:
    args = sys.argv[1:]
    try:
        dirs = package_dirs(args or None)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    if not dirs:
        print("error: no extension packages found", file=sys.stderr)
        return 1
    all_errors: list[str] = []
    for package_dir in dirs:
        errors = validate_package(package_dir)
        if errors:
            all_errors.extend(f"{package_dir.name}: {err}" for err in errors)
        else:
            manifest = load_manifest(package_dir)
            print(f"ok {manifest['id']} v{manifest['version']}")
    if all_errors:
        for err in all_errors:
            print(f"error: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

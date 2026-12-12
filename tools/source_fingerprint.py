"""Fingerprints of the game-client files the library is built from.

tools/build_library.py records them in data/manifest.json; tools/verify_library.py
recomputes them from the client to tell whether the library still matches it. Only the
content counts: the client updates itself, so file times say nothing.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

# Paths inside the client root (ARKHAM_CLIENT_ROOT) that build_library.py reads.
FINGERPRINT_FILES = (
    "game/assets/build-data/cards-zh-cn.json",
    "game/assets/build-data/metadata-zh-cn.json",
    "game/assets/data/campaigns-catalog.json",
)


def compute(source_root: Path) -> dict[str, dict[str, Any]]:
    """sha256 and size of each fingerprinted file that exists under source_root."""
    out: dict[str, dict[str, Any]] = {}
    for rel in FINGERPRINT_FILES:
        path = source_root / rel
        if not path.is_file():
            continue
        digest = hashlib.sha256()
        size = 0
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                digest.update(chunk)
                size += len(chunk)
        out[rel] = {"sha256": digest.hexdigest(), "bytes": size}
    return out


def compare(recorded: Any, source_root: Path) -> tuple[list[str], list[str]]:
    """Check the client against the fingerprints in data/manifest.json.

    Returns (errors, details). Missing fingerprints are an error: without them nothing
    says which client the library was built from.
    """
    if not isinstance(recorded, dict) or not recorded:
        return (
            [
                "data/manifest.json records no client fingerprints (source_files); "
                "rebuild with tools/build_library.py to record them"
            ],
            [],
        )
    current = compute(source_root)
    errors: list[str] = []
    changed: list[str] = []
    for rel, info in sorted(recorded.items()):
        now = current.get(rel)
        if now is None:
            errors.append(f"client file missing: {rel}")
        elif not isinstance(info, dict) or now["sha256"] != info.get("sha256"):
            changed.append(rel)
    if changed:
        errors.append(
            f"client data changed since the library was built ({', '.join(changed)}); "
            "rebuild with tools/build_library.py"
        )
    details = [] if errors else [f"Client data matches the build ({len(recorded)} source files, sha256)."]
    return errors, details

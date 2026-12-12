#!/usr/bin/env python3
"""tools/source_fingerprint.py: the client check behind verify_library.py gate 1.

The check it replaces compared file times, so a client that updated itself failed it
even when no card changed, and a fresh clone passed it without checking anything.
"""

from __future__ import annotations

import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import source_fingerprint  # noqa: E402


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for i, rel in enumerate(source_fingerprint.FINGERPRINT_FILES):
            path = root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(f'{{"file": {i}}}', encoding="utf-8")
        recorded = source_fingerprint.compute(root)
        assert sorted(recorded) == sorted(source_fingerprint.FINGERPRINT_FILES), recorded

        errors, details = source_fingerprint.compare(recorded, root)
        assert errors == [] and details, (errors, details)

        # A newer file time alone (the client updated itself) is not a change.
        later = time.time() + 86400
        for rel in source_fingerprint.FINGERPRINT_FILES:
            os.utime(root / rel, (later, later))
        errors, _ = source_fingerprint.compare(recorded, root)
        assert errors == [], errors

        # Changed content is, and the message names the file.
        cards = source_fingerprint.FINGERPRINT_FILES[0]
        (root / cards).write_text('{"file": "changed"}', encoding="utf-8")
        errors, _ = source_fingerprint.compare(recorded, root)
        assert len(errors) == 1 and cards in errors[0] and "rebuild" in errors[0], errors

        # A file that disappeared is reported too.
        (root / cards).unlink()
        errors, _ = source_fingerprint.compare(recorded, root)
        assert any("missing" in e and cards in e for e in errors), errors

        # A manifest without fingerprints cannot pass: nothing says what it was built from.
        for empty in (None, {}):
            errors, _ = source_fingerprint.compare(empty, root)
            assert errors and "source_files" in errors[0], errors

    print("PASS: client fingerprint check (match, newer file times, changed, missing, unrecorded).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

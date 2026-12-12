#!/usr/bin/env python3
"""Lightweight local HTTP server for ArkhamLibrary."""

from __future__ import annotations

import argparse
import datetime
import functools
import http.server
import json
import os
import shutil
import socket
import socketserver
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

ROOT_DIR = Path(__file__).resolve().parent.parent
USER_DECKS_PATH = ROOT_DIR / "data" / "user_decks.json"
VALIDATOR_SCRIPT = ROOT_DIR / "tools" / "deck_validator.mjs"


def _read_app_version() -> str:
    """The app version lives in package.json only."""
    try:
        return str(json.loads((ROOT_DIR / "package.json").read_text(encoding="utf-8"))["version"])
    except (OSError, ValueError, KeyError):
        return "0.0.0"


APK_PATH = ROOT_DIR / "dist" / f"arkham-library-v{_read_app_version()}.apk"
MAX_DECKS_BODY_BYTES = 20 * 1024 * 1024
MAX_VALIDATE_BODY_BYTES = 5 * 1024 * 1024

_DECKS_LOCK = threading.Lock()
_ENGINE_STATUS_LOCK = threading.Lock()
_ENGINE_AVAILABLE_CACHE: dict[str, Any] | None = None


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _check_engine_available(force: bool = False) -> dict[str, Any]:
    global _ENGINE_AVAILABLE_CACHE
    with _ENGINE_STATUS_LOCK:
        if _ENGINE_AVAILABLE_CACHE is not None and not force:
            return dict(_ENGINE_AVAILABLE_CACHE)
        node_bin = shutil.which("node")
        if not node_bin or not VALIDATOR_SCRIPT.is_file():
            res = {"available": False, "reason": "node or deck_validator.mjs missing"}
            _ENGINE_AVAILABLE_CACHE = res
            return dict(res)
        try:
            proc = subprocess.run(
                [node_bin, str(VALIDATOR_SCRIPT), "check"],
                cwd=str(ROOT_DIR),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                data = json.loads(proc.stdout.strip().splitlines()[-1])
                res = {
                    "available": bool(data.get("available")),
                    "assetsDir": data.get("assetsDir"),
                    "missing": data.get("missing") or [],
                }
            else:
                res = {
                    "available": False,
                    "reason": proc.stderr.strip() or f"exit {proc.returncode}",
                }
        except (OSError, subprocess.SubprocessError, json.JSONDecodeError) as exc:
            res = {"available": False, "reason": str(exc)}
        _ENGINE_AVAILABLE_CACHE = res
        return dict(res)


def _run_validator(cmd: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    node_bin = shutil.which("node")
    if not node_bin:
        return 503, {"ok": False, "error": "Node.js is not available on PATH"}
    if not VALIDATOR_SCRIPT.is_file():
        return 500, {"ok": False, "error": "tools/deck_validator.mjs is missing"}
    try:
        proc = subprocess.run(
            [node_bin, str(VALIDATOR_SCRIPT), cmd],
            cwd=str(ROOT_DIR),
            input=json.dumps(payload, ensure_ascii=False),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except subprocess.TimeoutExpired:
        return 504, {"ok": False, "error": "Deck validation engine timed out"}
    except OSError as exc:
        return 500, {"ok": False, "error": str(exc)}

    out_text = proc.stdout.strip()
    if not out_text:
        return 500, {
            "ok": False,
            "error": proc.stderr.strip() or f"Validator exited with {proc.returncode}",
        }
    try:
        parsed = json.loads(out_text.splitlines()[-1])
    except json.JSONDecodeError:
        return 500, {"ok": False, "error": f"Invalid JSON from validator: {out_text[:200]}"}
    return (200 if parsed.get("ok") else 422), parsed


def _read_user_decks() -> dict[str, Any]:
    with _DECKS_LOCK:
        if not USER_DECKS_PATH.is_file():
            return {"version": 1, "updated_at": None, "decks": []}
        try:
            data = json.loads(USER_DECKS_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError(f"Failed to read user_decks.json: {exc}") from exc
        if not isinstance(data, dict) or not isinstance(data.get("decks"), list):
            return {"version": 1, "updated_at": None, "decks": []}
        return data


def _write_user_decks(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Request body must be a JSON object")
    decks = payload.get("decks")
    if not isinstance(decks, list):
        raise ValueError("'decks' must be an array")
    for idx, deck in enumerate(decks):
        if not isinstance(deck, dict):
            raise ValueError(f"Deck at index {idx} must be an object")
        if not deck.get("id") or not isinstance(deck.get("id"), str):
            raise ValueError(f"Deck at index {idx} missing string 'id'")
        if not isinstance(deck.get("name"), str) or not deck["name"].strip():
            raise ValueError(f"Deck at index {idx} missing 'name'")
        if not deck.get("investigator_code") or not isinstance(deck.get("investigator_code"), str):
            raise ValueError(f"Deck at index {idx} missing string 'investigator_code'")
        if not isinstance(deck.get("slots"), dict):
            raise ValueError(f"Deck at index {idx} missing object 'slots'")

    now_iso = _utc_now_iso()
    record = {
        "version": 1,
        "updated_at": now_iso,
        "decks": decks,
    }
    with _DECKS_LOCK:
        USER_DECKS_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = USER_DECKS_PATH.with_suffix(".json.tmp")
        tmp_path.write_text(
            json.dumps(record, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        os.replace(tmp_path, USER_DECKS_PATH)
    return {"ok": True, "count": len(decks), "saved_at": now_iso}


class ArkhamRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler + localhost deck persistence & validation API."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        "": "application/octet-stream",
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".jsonl": "application/x-ndjson; charset=utf-8",
        ".md": "text/markdown; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".ico": "image/x-icon",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, status: int, body: dict[str, Any]) -> None:
        raw = (json.dumps(body, ensure_ascii=False) + "\n").encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self, max_bytes: int) -> dict[str, Any]:
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            raise ValueError("Missing Content-Length header")
        try:
            length = int(raw_len)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header") from exc
        if length < 0 or length > max_bytes:
            raise ValueError(f"Payload size {length} out of bounds (max {max_bytes} bytes)")
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError(f"Invalid UTF-8 JSON body: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        return parsed

    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path == "/api/health":
            eng = _check_engine_available()
            self._send_json(
                200,
                {
                    "ok": True,
                    "mode": "server",
                    "decks_file": "data/user_decks.json",
                    "local_art_pack": (ROOT_DIR / "assets" / "cards").is_dir(),
                    "apk_available": APK_PATH.is_file(),
                    "engine_available": bool(eng.get("available")),
                    "engine_info": eng,
                },
            )
            return
        if parsed.path == "/api/apk/download":
            if not APK_PATH.is_file():
                self._send_json(404, {"ok": False, "error": "APK has not been built yet"})
                return
            raw = APK_PATH.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.android.package-archive")
            self.send_header("Content-Disposition", f'attachment; filename="{APK_PATH.name}"')
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        if parsed.path == "/api/decks":
            try:
                data = _read_user_decks()
                self._send_json(200, {"ok": True, **data})
            except ValueError as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return
        if parsed.path.startswith("/api/"):
            self._send_json(404, {"ok": False, "error": "Unknown API endpoint"})
            return

        if parsed.path in ("", "/", "/index.html"):
            target = "/web/index.html"
            if parsed.query:
                target = f"{target}?{parsed.query}"
            self.send_response(302)
            self.send_header("Location", target)
            self.end_headers()
            return
        if parsed.path == "/favicon.ico" and not (ROOT_DIR / "favicon.ico").exists():
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def do_PUT(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path != "/api/decks":
            self._send_json(404, {"ok": False, "error": "Unknown API endpoint"})
            return
        try:
            body = self._read_json_body(MAX_DECKS_BODY_BYTES)
            result = _write_user_decks(body)
            self._send_json(200, result)
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})

    def do_POST(self) -> None:
        parsed = urlsplit(self.path)
        cmd_map = {
            "/api/decks/validate": "validate",
            "/api/decks/upgrade": "upgrade",
            "/api/decks/access": "access",
        }
        cmd = cmd_map.get(parsed.path)
        if not cmd:
            self._send_json(404, {"ok": False, "error": "Unknown API endpoint"})
            return
        try:
            body = self._read_json_body(MAX_VALIDATE_BODY_BYTES)
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
            return
        status, result = _run_validator(cmd, body)
        self._send_json(status, result)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Serve ArkhamLibrary (web/ + data/ + docs/) over local HTTP."
    )
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="Bind host address (default: 127.0.0.1)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8765,
        help="Listen port (default: 8765; when taken, the next free port is used)",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Do not automatically open the Web browser.",
    )
    return parser.parse_args(argv)


class ArkhamHTTPServer(http.server.ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
    # On Windows SO_REUSEADDR lets two programs listen on the same port without an error,
    # and the one that bound first gets every request: this server would look started
    # while the browser talks to the other program. Elsewhere the option only lets a
    # restarted server take its port back at once, which is what we want.
    allow_reuse_address = os.name != "nt"

    def server_bind(self) -> None:
        exclusive = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
        if os.name == "nt" and exclusive is not None:
            self.socket.setsockopt(socket.SOL_SOCKET, exclusive, 1)
        # Not HTTPServer.server_bind: it looks the host name up with socket.getfqdn(),
        # which can take half a minute on machines whose reverse DNS is slow (seen on
        # macOS), and the name is not used for anything here.
        socketserver.TCPServer.server_bind(self)
        host, port = self.server_address[:2]
        self.server_name = str(host)
        self.server_port = port


PORT_FALLBACK_TRIES = 20


def _bind_server(host: str, port: int, handler: Any) -> ArkhamHTTPServer:
    """Listen on the asked port, or on the next free one when another program has it."""
    last_error: OSError | None = None
    candidates = [port] if port == 0 else range(port, min(port + PORT_FALLBACK_TRIES, 65535) + 1)
    for candidate in candidates:
        try:
            server = ArkhamHTTPServer((host, candidate), handler)
        except OSError as exc:
            last_error = exc
            print(f"Port {candidate} is in use by another program, trying the next one.", file=sys.stderr)
            continue
        if candidate != port:
            print(f"NOTE: port {port} was taken, using {candidate} instead.", file=sys.stderr)
        return server
    raise SystemExit(
        f"ERROR: no free port between {port} and {port + PORT_FALLBACK_TRIES} ({last_error}). "
        "Pick one with --port."
    )


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    handler = functools.partial(ArkhamRequestHandler, directory=str(ROOT_DIR))
    server = _bind_server(args.host, args.port, handler)
    actual_host, actual_port = server.server_address[:2]
    url = f"http://{actual_host}:{actual_port}/web/index.html"

    print(f"Serving ArkhamLibrary root: {ROOT_DIR}")
    print(f"Open in browser: {url}")
    if not (ROOT_DIR / "web" / "index.html").exists():
        print("Warning: web/index.html not found yet.", file=sys.stderr)
    print("Press Ctrl+C to stop.", flush=True)

    if not args.no_open:
        timer = threading.Timer(0.3, webbrowser.open, args=(url,))
        timer.daemon = True
        timer.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

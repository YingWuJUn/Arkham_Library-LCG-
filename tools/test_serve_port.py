#!/usr/bin/env python3
"""tools/serve.py must not share its port with another program.

Reproduces the report "StartLibrary.cmd no longer opens": another local server was
already listening on 8765. On Windows both programs ended up bound to the port, this
one printed "Serving ..." as usual, and the browser got the other program's 404.
"""

from __future__ import annotations

import http.server
import json
import queue
import re
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

LIB_ROOT = Path(__file__).resolve().parent.parent


class OtherProgram(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:  # noqa: N802 (name set by http.server)
        body = b'{"error": "not found"}'
        self.send_response(404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args: object) -> None:
        pass


class OtherServer(http.server.HTTPServer):
    def server_bind(self) -> None:
        # Skip HTTPServer's host name lookup, which is slow on some machines.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "127.0.0.1", self.server_address[1]


STARTUP_SECONDS = 15


def fetch(url: str) -> tuple[int, bytes]:
    try:
        with urllib.request.urlopen(url, timeout=5) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as err:
        return err.code, err.read()


def main() -> int:
    # http.server.HTTPServer sets SO_REUSEADDR, like the program in the report did.
    other = OtherServer(("127.0.0.1", 0), OtherProgram)
    port = other.server_address[1]
    threading.Thread(target=other.serve_forever, daemon=True).start()

    proc = subprocess.Popen(
        [sys.executable, "-X", "utf8", "tools/serve.py", "--port", str(port), "--no-open"],
        cwd=str(LIB_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
    )
    lines: list[str] = []
    url = None
    try:
        assert proc.stdout is not None
        # Read on a thread so that a server that hangs while starting fails the test
        # after STARTUP_SECONDS instead of blocking it.
        output: queue.Queue[str | None] = queue.Queue()

        def pump() -> None:
            for text in proc.stdout:
                output.put(text)
            output.put(None)

        threading.Thread(target=pump, daemon=True).start()
        started = time.monotonic()
        deadline = started + STARTUP_SECONDS
        while True:
            try:
                line = output.get(timeout=max(0.0, deadline - time.monotonic()))
            except queue.Empty:
                break
            if line is None:
                break
            lines.append(line.rstrip())
            match = re.search(r"Open in browser: (http://\S+)", line)
            if match:
                url = match.group(1)
            if "Press Ctrl+C" in line:
                break
        if url is None:
            print("\n".join(lines))
            print(f"FAIL: serve.py did not report where it is listening within {STARTUP_SECONDS} s")
            return 1
        print(f"serve.py was ready after {time.monotonic() - started:.1f} s")
        served_port = int(re.search(r":(\d+)/", url).group(1))
        if served_port == port:
            print("\n".join(lines))
            print(f"FAIL: serve.py says it listens on {port}, which another program already has")
            return 1

        status, body = fetch(f"http://127.0.0.1:{served_port}/api/health")
        health = json.loads(body) if status == 200 else {}
        if status != 200 or health.get("ok") is not True:
            print(f"FAIL: /api/health on the fallback port answered {status} {body[:120]!r}")
            return 1
        status, _ = fetch(url)
        if status != 200:
            print(f"FAIL: {url} answered {status}")
            return 1
        status, body = fetch(f"http://127.0.0.1:{port}/api/health")
        if status != 404 or b"not found" not in body:
            print(f"FAIL: the other program on {port} no longer answers for itself ({status})")
            return 1

        # Nobody else may take the port while this server is running either.
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", served_port))
            probe.listen(1)
            status, body = fetch(f"http://127.0.0.1:{served_port}/api/health")
            if status != 200:
                print(f"FAIL: a second program could take over port {served_port}")
                return 1
        except OSError:
            pass  # refused outright: also fine
        finally:
            probe.close()

        print(f"PASS: port {port} was taken, serve.py moved to {served_port} and answers there.")
        return 0
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        other.shutdown()
        other.server_close()


if __name__ == "__main__":
    raise SystemExit(main())

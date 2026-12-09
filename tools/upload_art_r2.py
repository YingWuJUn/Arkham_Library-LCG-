#!/usr/bin/env python3
"""Provision Cloudflare R2 bucket and upload/verify ArkhamLibrary artwork assets.

Reads the Cloudflare API Bearer Token from environment variable ``Cloudflare_API``
(falling back to Windows user/machine registry environment variables when needed).
Never prints, logs, or writes tokens or derived S3 secret keys.
"""

from __future__ import annotations

import argparse
from concurrent.futures import CancelledError, ThreadPoolExecutor, FIRST_COMPLETED, wait
import datetime
import hashlib
import hmac
import mimetypes
import os
from pathlib import Path
import sys
import threading
import time
from typing import Any
from urllib.parse import quote
import xml.etree.ElementTree as ET

import requests
from requests.adapters import HTTPAdapter

LIB_ROOT = Path(__file__).resolve().parent.parent
ART_SUBDIRS = ("assets/cards", "assets/portraits", "assets/portraits-wide")
DEFAULT_BUCKET = "arkham-library-assets"
CF_API_BASE = "https://api.cloudflare.com/client/v4"
VERIFY_SAMPLES = (
    ("assets/cards/01016.webp", "image/webp"),
    ("assets/portraits/01001.webp", "image/webp"),
    ("assets/portraits-wide/01001.png", "image/png"),
)

_THREAD_LOCAL = threading.local()


def load_cloudflare_token() -> str:
    """Resolve Cloudflare_API token from process env or Windows registry."""
    tok = os.environ.get("Cloudflare_API", "").strip()
    if tok:
        return tok

    if sys.platform == "win32":
        import winreg

        locations = (
            (winreg.HKEY_CURRENT_USER, r"Environment"),
            (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
        )
        for hive, subkey in locations:
            try:
                with winreg.OpenKey(hive, subkey) as handle:
                    val, _ = winreg.QueryValueEx(handle, "Cloudflare_API")
                    cleaned = str(val).strip()
                    if cleaned:
                        return cleaned
            except OSError:
                continue

    raise RuntimeError(
        "Environment variable 'Cloudflare_API' was not found in process environment or Windows registry."
    )


def cf_request(
    session: requests.Session,
    token: str,
    method: str,
    path: str,
    json_body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Cloudflare v4 API without ever leaking Authorization headers."""
    url = f"{CF_API_BASE}{path}"
    resp = session.request(
        method,
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        json=json_body,
        timeout=30,
    )
    try:
        data = resp.json()
    except ValueError as exc:
        raise RuntimeError(f"Cloudflare API {method} {path} returned HTTP {resp.status_code} (non-JSON)") from exc
    return data


def resolve_account_and_s3_creds(
    session: requests.Session, token: str, account_id_arg: str | None
) -> tuple[str, str, str]:
    """Resolve Cloudflare account ID, Token ID (S3 access key), and derived S3 secret."""
    if account_id_arg:
        account_id = account_id_arg.strip()
    else:
        acc_resp = cf_request(session, token, "GET", "/accounts")
        if not acc_resp.get("success"):
            raise RuntimeError(f"Failed to list Cloudflare accounts: {acc_resp.get('errors')}")
        accounts = acc_resp.get("result") or []
        if not accounts:
            raise RuntimeError("No Cloudflare accounts accessible for Cloudflare_API token.")
        account_id = str(accounts[0]["id"])

    ver_resp = cf_request(session, token, "GET", f"/accounts/{account_id}/tokens/verify")
    if not ver_resp.get("success"):
        raise RuntimeError(f"Cloudflare account token verification failed: {ver_resp.get('errors')}")
    token_id = str((ver_resp.get("result") or {}).get("id") or "").strip()
    if not token_id:
        raise RuntimeError("Cloudflare token verification response did not return result.id.")

    # R2 S3 secret key is SHA-256 hex digest of the Cloudflare API token
    secret_key = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return account_id, token_id, secret_key


def ensure_bucket_and_public_url(
    session: requests.Session, token: str, account_id: str, bucket: str
) -> str:
    """Create R2 bucket if absent, enable managed r2.dev public domain, and configure CORS."""
    list_resp = cf_request(session, token, "GET", f"/accounts/{account_id}/r2/buckets")
    if not list_resp.get("success"):
        raise RuntimeError(f"Failed to list R2 buckets: {list_resp.get('errors')}")
    res = list_resp.get("result")
    bucket_items = res.get("buckets", []) if isinstance(res, dict) else (res or [])
    existing_names = {str(item.get("name")) for item in bucket_items if isinstance(item, dict)}

    if bucket not in existing_names:
        create_resp = cf_request(
            session,
            token,
            "POST",
            f"/accounts/{account_id}/r2/buckets",
            json_body={"name": bucket},
        )
        if not create_resp.get("success"):
            raise RuntimeError(f"Failed to create bucket '{bucket}': {create_resp.get('errors')}")
        print(f"BUCKET_CREATED={bucket}")
    else:
        print(f"BUCKET_EXISTS={bucket}")

    managed_put = cf_request(
        session,
        token,
        "PUT",
        f"/accounts/{account_id}/r2/buckets/{bucket}/domains/managed",
        json_body={"enabled": True},
    )
    if not managed_put.get("success"):
        raise RuntimeError(
            f"Failed to enable r2.dev public domain on '{bucket}': {managed_put.get('errors')}"
        )

    managed_res = managed_put.get("result") or {}
    domain = str(managed_res.get("domain") or "").strip()
    enabled = bool(managed_res.get("enabled", False))
    if not domain or not enabled:
        managed_get = cf_request(
            session,
            token,
            "GET",
            f"/accounts/{account_id}/r2/buckets/{bucket}/domains/managed",
        )
        if not managed_get.get("success"):
            raise RuntimeError(
                f"Failed to read r2.dev public domain on '{bucket}': {managed_get.get('errors')}"
            )
        mres = managed_get.get("result") or {}
        domain = str(mres.get("domain") or "").strip()
        enabled = bool(mres.get("enabled", False))

    if not domain or not enabled:
        raise RuntimeError(f"Managed r2.dev public domain is not active on '{bucket}'.")

    clean_domain = domain.removeprefix("https://").removeprefix("http://").rstrip("/")
    public_base_url = f"https://{clean_domain}"

    cors_resp = cf_request(
        session,
        token,
        "PUT",
        f"/accounts/{account_id}/r2/buckets/{bucket}/cors",
        json_body={
            "rules": [
                {
                    "allowed": {
                        "origins": ["*"],
                        "methods": ["GET", "HEAD"],
                        "headers": ["*"],
                    },
                    "maxAgeSeconds": 86400,
                }
            ]
        },
    )
    if not cors_resp.get("success"):
        print(f"WARN: CORS update returned errors: {cors_resp.get('errors')}")
    else:
        print("CORS_CONFIGURED=ok")

    print(f"PUBLIC_BASE_URL={public_base_url}")
    return public_base_url


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def sign_s3_headers(
    method: str,
    host: str,
    canonical_path: str,
    query_params: dict[str, str],
    payload_sha256: str,
    access_key: str,
    secret_key: str,
) -> tuple[dict[str, str], str]:
    """Create AWS SigV4 Authorization headers for Cloudflare R2 S3 requests."""
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    encoded_path = quote(canonical_path, safe="/-_.~")
    sorted_qs = sorted(
        (quote(k, safe="-_.~"), quote(v, safe="-_.~")) for k, v in query_params.items()
    )
    canonical_query = "&".join(f"{k}={v}" for k, v in sorted_qs)

    canonical_headers = (
        f"host:{host}\n"
        f"x-amz-content-sha256:{payload_sha256}\n"
        f"x-amz-date:{amz_date}\n"
    )
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_request = (
        f"{method}\n"
        f"{encoded_path}\n"
        f"{canonical_query}\n"
        f"{canonical_headers}\n"
        f"{signed_headers}\n"
        f"{payload_sha256}"
    )

    credential_scope = f"{date_stamp}/auto/s3/aws4_request"
    string_to_sign = (
        f"AWS4-HMAC-SHA256\n"
        f"{amz_date}\n"
        f"{credential_scope}\n"
        f"{hashlib.sha256(canonical_request.encode('utf-8')).hexdigest()}"
    )

    k_date = _hmac_sha256(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, "auto")
    k_service = _hmac_sha256(k_region, "s3")
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    headers = {
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_sha256,
        "Authorization": (
            f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        ),
    }
    url = f"https://{host}{encoded_path}"
    if canonical_query:
        url = f"{url}?{canonical_query}"
    return headers, url


def list_remote_objects(
    session: requests.Session,
    s3_host: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    prefix: str = "assets/",
) -> dict[str, int]:
    """List existing R2 object keys and byte sizes via S3 ListObjectsV2."""
    remote_sizes: dict[str, int] = {}
    empty_hash = hashlib.sha256(b"").hexdigest()
    continuation_token: str | None = None

    while True:
        params: dict[str, str] = {"list-type": "2", "prefix": prefix}
        if continuation_token:
            params["continuation-token"] = continuation_token
        headers, url = sign_s3_headers(
            "GET", s3_host, f"/{bucket}", params, empty_hash, access_key, secret_key
        )
        resp = session.get(url, headers=headers, timeout=30)
        if resp.status_code != 200:
            raise RuntimeError(f"S3 ListObjectsV2 failed with HTTP {resp.status_code}: {resp.text[:400]}")

        root = ET.fromstring(resp.content)
        is_truncated = False
        next_token: str | None = None

        for child in root:
            tag = child.tag.rsplit("}", 1)[-1]
            if tag == "Contents":
                obj_key = ""
                obj_size = -1
                for sub in child:
                    stag = sub.tag.rsplit("}", 1)[-1]
                    if stag == "Key" and sub.text is not None:
                        obj_key = sub.text
                    elif stag == "Size" and sub.text is not None:
                        obj_size = int(sub.text)
                if obj_key and obj_size >= 0:
                    remote_sizes[obj_key] = obj_size
            elif tag == "IsTruncated" and child.text:
                is_truncated = child.text.strip().lower() == "true"
            elif tag == "NextContinuationToken" and child.text:
                next_token = child.text

        if not is_truncated or not next_token:
            break
        continuation_token = next_token

    return remote_sizes


def scan_local_art(lib_root: Path) -> list[tuple[str, Path, int]]:
    """Collect all card/portrait art files under ART_SUBDIRS."""
    items: list[tuple[str, Path, int]] = []
    for sub in ART_SUBDIRS:
        base_dir = lib_root / sub
        if not base_dir.is_dir():
            continue
        for file_path in sorted(base_dir.rglob("*")):
            if file_path.is_file():
                rel_key = file_path.relative_to(lib_root).as_posix()
                items.append((rel_key, file_path, file_path.stat().st_size))
    items.sort(key=lambda item: item[0])
    return items


def content_type_for(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".webp":
        return "image/webp"
    if ext == ".png":
        return "image/png"
    if ext == ".svg":
        return "image/svg+xml"
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def _get_worker_session() -> requests.Session:
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        adapter = HTTPAdapter(pool_connections=4, pool_maxsize=4)
        sess.mount("https://", adapter)
        _THREAD_LOCAL.session = sess
    return sess


def upload_one_file(
    rel_key: str,
    file_path: Path,
    s3_host: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    stop_event: threading.Event,
) -> str:
    """Upload one object to R2 via S3 PUT with exponential backoff retries."""
    if stop_event.is_set():
        return "stopped"

    data = file_path.read_bytes()
    payload_sha = hashlib.sha256(data).hexdigest()
    ctype = content_type_for(file_path)

    for attempt in range(5):
        if stop_event.is_set():
            return "stopped"
        headers, url = sign_s3_headers(
            "PUT",
            s3_host,
            f"/{bucket}/{rel_key}",
            {},
            payload_sha,
            access_key,
            secret_key,
        )
        headers["Content-Type"] = ctype
        headers["Cache-Control"] = "public, max-age=31536000, immutable"
        try:
            resp = _get_worker_session().put(url, headers=headers, data=data, timeout=45)
            if 200 <= resp.status_code < 300:
                return "uploaded"
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(0.5 * (2**attempt))
                continue
            raise RuntimeError(f"PUT {rel_key} failed HTTP {resp.status_code}: {resp.text[:240]}")
        except requests.RequestException as exc:
            if attempt < 4 and not stop_event.is_set():
                time.sleep(0.5 * (2**attempt))
                continue
            raise RuntimeError(f"PUT {rel_key} network error: {exc}") from exc

    return "stopped"


def verify_public_urls(public_base_url: str, lib_root: Path) -> None:
    """Verify sample card, portrait, and wide portrait URLs return HTTP 200 and exact bytes."""
    sess = requests.Session()
    for rel_key, expected_ctype in VERIFY_SAMPLES:
        local_file = lib_root / rel_key
        if not local_file.is_file():
            raise RuntimeError(f"Local sample file missing: {local_file}")
        expected_size = local_file.stat().st_size
        url = f"{public_base_url}/{rel_key}"
        resp = sess.head(url, headers={"Origin": "http://127.0.0.1"}, timeout=20, allow_redirects=True)
        if resp.status_code == 405:
            resp = sess.get(url, headers={"Origin": "http://127.0.0.1"}, timeout=20)
        if resp.status_code != 200:
            raise RuntimeError(f"Public URL verify failed for {url}: HTTP {resp.status_code}")
        clen = int(resp.headers.get("Content-Length", -1))
        ctype = resp.headers.get("Content-Type", "")
        if clen != expected_size:
            raise RuntimeError(f"Content-Length mismatch for {url}: expected {expected_size}, got {clen}")
        if not ctype.startswith(expected_ctype):
            raise RuntimeError(f"Content-Type mismatch for {url}: expected {expected_ctype}, got {ctype}")
        print(f"VERIFY_OK {url} status={resp.status_code} bytes={clen} type={ctype}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload ArkhamLibrary artwork directories to Cloudflare R2.")
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help=f"R2 bucket name (default: {DEFAULT_BUCKET})")
    parser.add_argument("--account-id", default=None, help="Optional Cloudflare Account ID override")
    parser.add_argument("--workers", type=int, default=24, help="Concurrent upload workers (default: 24)")
    parser.add_argument(
        "--time-limit",
        type=float,
        default=0.0,
        help="Optional soft time limit in seconds before stopping cleanly for resumption (0 = unlimited)",
    )
    parser.add_argument("--setup-only", action="store_true", help="Provision bucket/CORS/domain and exit")
    parser.add_argument("--verify-only", action="store_true", help="Verify remote object count and sample URLs only")
    args = parser.parse_args()

    token = load_cloudflare_token()
    cf_sess = requests.Session()
    account_id, access_key, secret_key = resolve_account_and_s3_creds(cf_sess, token, args.account_id)
    public_base_url = ensure_bucket_and_public_url(cf_sess, token, account_id, args.bucket)

    if args.setup_only:
        return 0

    s3_host = f"{account_id}.r2.cloudflarestorage.com"
    local_items = scan_local_art(LIB_ROOT)
    remote_sizes = list_remote_objects(cf_sess, s3_host, args.bucket, access_key, secret_key)

    pending = [(key, path, size) for (key, path, size) in local_items if remote_sizes.get(key) != size]
    already_remote = len(local_items) - len(pending)

    if args.verify_only:
        print(
            f"SUMMARY: total={len(local_items)} already_remote={already_remote} "
            f"uploaded=0 failed=0 remaining={len(pending)} public_url={public_base_url}"
        )
        if pending:
            return 1
        verify_public_urls(public_base_url, LIB_ROOT)
        return 0

    if not pending:
        print(
            f"SUMMARY: total={len(local_items)} already_remote={already_remote} "
            f"uploaded=0 failed=0 remaining=0 public_url={public_base_url}"
        )
        verify_public_urls(public_base_url, LIB_ROOT)
        return 0

    start = time.monotonic()
    stop_event = threading.Event()
    uploaded = 0
    failed = 0
    first_error: str | None = None
    max_workers = max(1, args.workers)
    max_in_flight = max_workers * 4
    soft_deadline = start + max(5.0, args.time_limit - 5.0) if args.time_limit > 0 else None

    pending_iter = iter(pending)
    in_flight: dict[Any, str] = {}

    def submit_next(pool: ThreadPoolExecutor) -> bool:
        if soft_deadline and time.monotonic() >= soft_deadline:
            return False
        try:
            key, path, _size = next(pending_iter)
        except StopIteration:
            return False
        fut = pool.submit(
            upload_one_file, key, path, s3_host, args.bucket, access_key, secret_key, stop_event
        )
        in_flight[fut] = key
        return True

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        for _ in range(max_in_flight):
            if not submit_next(pool):
                break

        try:
            while in_flight:
                done, _ = wait(in_flight.keys(), timeout=1.0, return_when=FIRST_COMPLETED)
                if soft_deadline and time.monotonic() >= soft_deadline and not stop_event.is_set():
                    stop_event.set()
                    for f in list(in_flight):
                        f.cancel()

                for fut in done:
                    key = in_flight.pop(fut)
                    outcome = ""
                    try:
                        outcome = fut.result()
                        if outcome == "uploaded":
                            uploaded += 1
                    except CancelledError:
                        pass
                    except Exception as exc:
                        failed += 1
                        if first_error is None:
                            first_error = f"{key}: {exc}"

                    if uploaded > 0 and uploaded % 500 == 0 and outcome == "uploaded":
                        elapsed = max(0.01, time.monotonic() - start)
                        rem = max(0, len(pending) - uploaded - failed)
                        print(
                            f"[progress] uploaded={uploaded} skipped={already_remote} "
                            f"failed={failed} remaining={rem} rate={uploaded / elapsed:.1f}/s",
                            flush=True,
                        )

                while len(in_flight) < max_in_flight and not stop_event.is_set():
                    if not submit_next(pool):
                        break
        except Exception:
            stop_event.set()
            raise

    remaining = max(0, len(pending) - uploaded)
    print(
        f"SUMMARY: total={len(local_items)} already_remote={already_remote} "
        f"uploaded={uploaded} failed={failed} remaining={remaining} public_url={public_base_url}"
    )
    if first_error:
        print(f"FIRST_ERROR: {first_error}")

    if failed > 0:
        return 1
    if remaining == 0:
        verify_public_urls(public_base_url, LIB_ROOT)
        return 0
    if args.time_limit > 0:
        print("TIME_LIMIT_REACHED: Run again to resume remaining uploads.")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

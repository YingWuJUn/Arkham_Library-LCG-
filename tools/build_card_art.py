#!/usr/bin/env python3
"""Export and index official Arkham Horror LCG card images for ArkhamLibrary.

Strictly reads from read-only source:
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\artstore\\index.json (role == "official-card" / "portrait")
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\诡镇奇谈.pck (Godot 4.5.1 PCK v3 assets/cards/*.ctex)
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\assets\\art-portrait-wide\\<code>.png

Never modifies ArkhamUI-New-win64. Never exports homebrew art ("homebrew-card" or non-official codes).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import sys
from pathlib import Path
from typing import Any

LIB_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = LIB_ROOT / "data"
ASSETS_DIR = LIB_ROOT / "assets"
CARDS_ART_DIR = ASSETS_DIR / "cards"
PORTRAITS_DIR = ASSETS_DIR / "portraits"
WIDE_PORTRAITS_DIR = ASSETS_DIR / "portraits-wide"
CARD_IMAGES_JSON = DATA_DIR / "card_images.json"

SOURCE_ROOT = Path(os.environ.get("ARKHAM_CLIENT_ROOT") or r"E:\AI\ArkhamOnline\ArkhamUI-New-win64")
ARTSTORE_DIR = SOURCE_ROOT / "game" / "artstore"
ARTSTORE_INDEX = ARTSTORE_DIR / "index.json"
PCK_PATH = SOURCE_ROOT / "诡镇奇谈.pck"
SOURCE_WIDE_PORTRAITS_DIR = SOURCE_ROOT / "game" / "assets" / "art-portrait-wide"


def detect_image_ext(header: bytes) -> str:
    """Detect canonical file extension from image magic bytes."""
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    raise ValueError(f"Unsupported image header: {header[:16]!r}")


def detect_file_image_ext(path: Path) -> str:
    with path.open("rb") as fh:
        return detect_image_ext(fh.read(16))


def read_webp_dimensions(path: Path) -> tuple[int, int] | None:
    """Parse width and height from a WebP RIFF container using stdlib only."""
    with path.open("rb") as fh:
        hdr = fh.read(32)
    if len(hdr) < 30 or hdr[:4] != b"RIFF" or hdr[8:12] != b"WEBP":
        return None
    chunk = hdr[12:16]
    if chunk == b"VP8X" and len(hdr) >= 30:
        w = 1 + int.from_bytes(hdr[24:27], "little")
        h = 1 + int.from_bytes(hdr[27:30], "little")
        return w, h
    if chunk == b"VP8 " and len(hdr) >= 30 and hdr[23:26] == b"\x9d\x01\x2a":
        w = int.from_bytes(hdr[26:28], "little") & 0x3FFF
        h = int.from_bytes(hdr[28:30], "little") & 0x3FFF
        return w, h
    if chunk == b"VP8L" and len(hdr) >= 25 and hdr[20] == 0x2F:
        bits = int.from_bytes(hdr[21:25], "little")
        w = (bits & 0x3FFF) + 1
        h = ((bits >> 14) & 0x3FFF) + 1
        return w, h
    return None


def load_pck_card_index(pck_path: Path) -> dict[str, tuple[int, int, int, int]]:
    """Index Godot PCK v2/v3 assets/cards/*.import -> (payload_offset, payload_len, width, height)."""
    if not pck_path.exists():
        return {}

    pck_cards: dict[str, tuple[int, int, int, int]] = {}
    with pck_path.open("rb") as fh:
        magic = fh.read(4)
        if magic != b"GDPC":
            raise RuntimeError(f"Invalid PCK magic in {pck_path}: {magic!r}")
        pack_ver, _maj, _min, _patch = struct.unpack("<4I", fh.read(16))
        if pack_ver == 3:
            _flags, file_base, dir_base = struct.unpack("<IQQ", fh.read(20))
            fh.seek(dir_base)
        elif pack_ver == 2:
            _flags, file_base = struct.unpack("<IQ", fh.read(12))
            fh.read(16 * 4)
        else:
            file_base = 0
            fh.read(16 * 4)

        file_count = struct.unpack("<I", fh.read(4))[0]
        entries: dict[str, tuple[int, int]] = {}
        for _ in range(file_count):
            plen = struct.unpack("<I", fh.read(4))[0]
            raw_path = fh.read(plen).rstrip(b"\x00").decode("utf-8", errors="replace")
            offset, size = struct.unpack("<QQ", fh.read(16))
            fh.read(20 if pack_ver >= 2 else 16)
            entries[raw_path] = (file_base + offset, size)

        for p, (off, sz) in entries.items():
            if not (p.startswith("assets/cards/") and p.endswith(".import")):
                continue
            fh.seek(off)
            imp_text = fh.read(sz).decode("utf-8", errors="replace")
            ctex_rel = None
            for line in imp_text.splitlines():
                if line.startswith("path=") and ".ctex" in line:
                    parts = line.split('"')
                    if len(parts) >= 2:
                        ctex_rel = parts[1].replace("res://", "")
                    break
            if not ctex_rel or ctex_rel not in entries:
                continue

            coff, _csz = entries[ctex_rel]
            fh.seek(coff)
            hdr = fh.read(64)
            if len(hdr) < 60 or hdr[:4] != b"GST2":
                continue
            data_format = struct.unpack("<I", hdr[36:40])[0]
            mip0_len = struct.unpack("<I", hdr[52:56])[0]
            if data_format != 2 or hdr[56:60] != b"RIFF":
                raise RuntimeError(
                    f"Unsupported .ctex encoding for {p}: format={data_format}, magic={hdr[56:60]!r}"
                )
            w, h = struct.unpack("<II", hdr[8:16])
            stem = Path(p[:-7]).stem
            if ":" in stem:
                continue
            pck_cards[stem] = (coff + 56, mip0_len, w, h)

    return pck_cards


def load_artstore_official_index(
    index_path: Path,
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    """Load official-card and portrait mappings from artstore/index.json, excluding homebrew."""
    with index_path.open("r", encoding="utf-8-sig") as fh:
        raw = json.load(fh)
    paths = raw.get("paths") or {}
    art_official: dict[str, dict[str, Any]] = {}
    art_portraits: dict[str, dict[str, Any]] = {}
    for key, entry in paths.items():
        if not isinstance(entry, dict):
            continue
        role = entry.get("role")
        stem = Path(key).stem
        if not stem or ":" in stem or stem.startswith("zdm_"):
            continue
        if role == "official-card" and key.startswith("cards/"):
            art_official[stem] = entry
        elif role == "portrait":
            art_portraits[stem] = entry
    return art_official, art_portraits


def link_or_copy(src: Path, dst: Path, *, copy_mode: bool) -> str:
    """Materialize src at dst using hardlink (default) or copy2, idempotently."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        if copy_mode:
            if dst.stat().st_size == src.stat().st_size:
                return "reused"
        else:
            try:
                if os.path.samefile(src, dst):
                    return "reused"
            except OSError:
                pass
        dst.unlink()

    if not copy_mode:
        try:
            os.link(src, dst)
            return "hardlink"
        except OSError:
            pass
    shutil.copy2(src, dst)
    return "copy"


def extract_pck_webp(pck_fh: Any, payload_off: int, payload_len: int, dst: Path) -> str:
    """Extract raw mip-0 WebP bytes from PCK archive to dst, idempotently."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and dst.stat().st_size == payload_len:
        with dst.open("rb") as existing_fh:
            hdr = existing_fh.read(12)
        if len(hdr) == 12 and hdr[:4] == b"RIFF" and hdr[8:12] == b"WEBP":
            return "reused"

    pck_fh.seek(payload_off)
    data = pck_fh.read(payload_len)
    if len(data) != payload_len or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise RuntimeError(f"Corrupt PCK WebP payload for {dst}")
    riff_size = struct.unpack("<I", data[4:8])[0]
    if riff_size + 8 != payload_len:
        raise RuntimeError(
            f"RIFF length mismatch for {dst}: header={riff_size + 8}, mip0={payload_len}"
        )
    tmp = dst.with_suffix(dst.suffix + ".tmp")
    if tmp.exists():
        tmp.unlink()
    dst.write_bytes(data)
    return "extracted"


def _prune_unexpected_files(directory: Path, expected_files: set[Path]) -> int:
    removed = 0
    if not directory.exists():
        return 0
    expected_resolved = {p.resolve() for p in expected_files}
    for p in directory.iterdir():
        if p.is_file() and p.resolve() not in expected_resolved:
            p.unlink()
            removed += 1
    return removed


def build_card_art(cards: list[dict[str, Any]], *, copy_mode: bool = False) -> dict[str, Any]:
    """Materialize official card art into assets/ and write data/card_images.json."""
    if not ARTSTORE_INDEX.exists():
        raise FileNotFoundError(f"Missing artstore index: {ARTSTORE_INDEX}")
    if not PCK_PATH.exists():
        raise FileNotFoundError(f"Missing Godot PCK archive: {PCK_PATH}")

    CARDS_ART_DIR.mkdir(parents=True, exist_ok=True)
    PORTRAITS_DIR.mkdir(parents=True, exist_ok=True)
    WIDE_PORTRAITS_DIR.mkdir(parents=True, exist_ok=True)

    art_official, art_portraits = load_artstore_official_index(ARTSTORE_INDEX)
    pck_cards = load_pck_card_index(PCK_PATH)

    card_codes = {str(c["code"]) for c in cards}
    if any(":" in code or code.startswith("zdm_") for code in card_codes):
        raise RuntimeError("Homebrew card code detected in official card list!")

    expected_card_files: set[Path] = set()
    expected_portrait_files: set[Path] = set()
    expected_wide_files: set[Path] = set()

    ops_counts = {"hardlink": 0, "copy": 0, "extracted": 0, "reused": 0}
    card_map: dict[str, dict[str, Any]] = {}

    with PCK_PATH.open("rb") as pck_fh:
        def _materialize_card_webp(stem: str) -> tuple[str, int | None, int | None, str]:
            dst = CARDS_ART_DIR / f"{stem}.webp"
            if stem in art_official:
                entry = art_official[stem]
                src = ARTSTORE_DIR / entry["file"]
                # Fast-path if already hardlinked / sized to avoid reopening thousands of files
                already_linked = False
                if dst.exists():
                    if copy_mode:
                        already_linked = dst.stat().st_size == entry.get("bytes")
                    else:
                        try:
                            already_linked = os.path.samefile(src, dst)
                        except OSError:
                            already_linked = False
                if already_linked:
                    op = "reused"
                    ops_counts[op] += 1
                else:
                    if not src.exists():
                        raise FileNotFoundError(f"Missing artstore object: {src}")
                    if detect_file_image_ext(src) != ".webp":
                        raise RuntimeError(f"Expected WebP in artstore object: {src}")
                    op = link_or_copy(src, dst, copy_mode=copy_mode)
                    ops_counts[op] += 1
                expected_card_files.add(dst)
                w = entry.get("width")
                h = entry.get("height")
                if not (w and h):
                    dims = read_webp_dimensions(dst)
                    if dims:
                        w, h = dims
                return dst.relative_to(LIB_ROOT).as_posix(), w, h, "artstore"
            if stem in pck_cards:
                off, length, w, h = pck_cards[stem]
                op = extract_pck_webp(pck_fh, off, length, dst)
                ops_counts[op] += 1
                expected_card_files.add(dst)
                return dst.relative_to(LIB_ROOT).as_posix(), w, h, "pck"
            raise KeyError(stem)

        # Pass 1: Materialize all 6,047 front card images
        missing_fronts: list[str] = []
        front_artstore = 0
        front_pck = 0
        landscape_count = 0

        for c in cards:
            code = str(c["code"])
            try:
                rel_path, w, h, src_kind = _materialize_card_webp(code)
            except KeyError:
                missing_fronts.append(code)
                continue

            if src_kind == "artstore":
                front_artstore += 1
            else:
                front_pck += 1

            is_landscape = bool(w and h and w > h)
            if is_landscape:
                landscape_count += 1

            card_map[code] = {
                "front": rel_path,
                "front_w": w,
                "front_h": h,
                "landscape": is_landscape,
                "front_source": src_kind,
                "back": None,
                "back_w": None,
                "back_h": None,
                "back_source": None,
                "portrait": None,
                "portrait_back": None,
                "portrait_wide": None,
            }

        if missing_fronts:
            raise RuntimeError(
                f"Missing front images for {len(missing_fronts)} official cards: {missing_fronts[:15]}"
            )

        # Pass 2: Link / materialize back card images
        back_artstore = 0
        back_pck = 0
        back_link_count = 0

        for c in cards:
            code = str(c["code"])
            info = card_map[code]
            bl = c.get("back_link_id")
            if bl and str(bl) in card_map:
                target = card_map[str(bl)]
                info["back"] = target["front"]
                info["back_w"] = target["front_w"]
                info["back_h"] = target["front_h"]
                info["back_source"] = "back_link"
                back_link_count += 1
                continue

            bk = f"{code}b"
            if bk not in card_codes and (bk in art_official or bk in pck_cards):
                rel_path, bw, bh, bsrc = _materialize_card_webp(bk)
                info["back"] = rel_path
                info["back_w"] = bw
                info["back_h"] = bh
                info["back_source"] = bsrc
                if bsrc == "artstore":
                    back_artstore += 1
                else:
                    back_pck += 1

        # Pass 3: Investigator portraits & wide portrait PNGs (strictly official investigator codes)
        portrait_front_count = 0
        portrait_back_count = 0
        portrait_wide_count = 0

        for c in cards:
            if c.get("type_code") != "investigator":
                continue
            code = str(c["code"])
            info = card_map[code]

            if code in art_portraits:
                src = ARTSTORE_DIR / art_portraits[code]["file"]
                if src.exists():
                    ext = detect_file_image_ext(src)
                    dst = PORTRAITS_DIR / f"{code}{ext}"
                    op = link_or_copy(src, dst, copy_mode=copy_mode)
                    ops_counts[op] += 1
                    expected_portrait_files.add(dst)
                    info["portrait"] = dst.relative_to(LIB_ROOT).as_posix()
                    portrait_front_count += 1

            bk = f"{code}b"
            if bk in art_portraits:
                src_b = ARTSTORE_DIR / art_portraits[bk]["file"]
                if src_b.exists():
                    ext_b = detect_file_image_ext(src_b)
                    dst_b = PORTRAITS_DIR / f"{bk}{ext_b}"
                    op = link_or_copy(src_b, dst_b, copy_mode=copy_mode)
                    ops_counts[op] += 1
                    expected_portrait_files.add(dst_b)
                    info["portrait_back"] = dst_b.relative_to(LIB_ROOT).as_posix()
                    portrait_back_count += 1

            wide_src = SOURCE_WIDE_PORTRAITS_DIR / f"{code}.png"
            if wide_src.exists():
                if detect_file_image_ext(wide_src) != ".png":
                    raise RuntimeError(f"Expected PNG in wide portrait: {wide_src}")
                wide_dst = WIDE_PORTRAITS_DIR / f"{code}.png"
                op = link_or_copy(wide_src, wide_dst, copy_mode=copy_mode)
                ops_counts[op] += 1
                expected_wide_files.add(wide_dst)
                info["portrait_wide"] = wide_dst.relative_to(LIB_ROOT).as_posix()
                portrait_wide_count += 1

    removed_stale = (
        _prune_unexpected_files(CARDS_ART_DIR, expected_card_files)
        + _prune_unexpected_files(PORTRAITS_DIR, expected_portrait_files)
        + _prune_unexpected_files(WIDE_PORTRAITS_DIR, expected_wide_files)
    )

    with_back_count = sum(1 for v in card_map.values() if v.get("back"))
    summary = {
        "total_cards": len(cards),
        "front_total": len(card_map),
        "front_artstore": front_artstore,
        "front_pck": front_pck,
        "landscape_cards": landscape_count,
        "back_total": with_back_count,
        "back_artstore": back_artstore,
        "back_pck": back_pck,
        "back_link_refs": back_link_count,
        "investigator_portraits": portrait_front_count,
        "investigator_portrait_backs": portrait_back_count,
        "investigator_wide_portraits": portrait_wide_count,
        "asset_files_cards": len(expected_card_files),
        "asset_files_portraits": len(expected_portrait_files),
        "asset_files_wide": len(expected_wide_files),
        "mode": "copy" if copy_mode else "hardlink+pck_extract",
        "ops": ops_counts,
        "removed_stale": removed_stale,
    }

    payload = {
        "version": "2026.12",
        "source_root": str(SOURCE_ROOT),
        "summary": summary,
        "cards": card_map,
    }
    CARD_IMAGES_JSON.parent.mkdir(parents=True, exist_ok=True)
    with CARD_IMAGES_JSON.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    return payload


def _load_cards_from_jsonl() -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    for sub in ("player", "encounter"):
        d = DATA_DIR / "cards" / sub
        if not d.exists():
            continue
        for p in sorted(d.glob("*.jsonl")):
            for line in p.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    cards.append(json.loads(line))
    cards.sort(key=lambda c: str(c["code"]))
    return cards


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export official card art into ArkhamLibrary/assets/.")
    parser.add_argument(
        "--copy-art",
        action="store_true",
        help="Copy artstore/portrait files instead of creating NTFS hardlinks.",
    )
    args = parser.parse_args(argv)

    cards = _load_cards_from_jsonl()
    if len(cards) != 6047:
        print(f"ERROR: Expected 6047 cards in data/cards/**/*.jsonl, found {len(cards)}", file=sys.stderr)
        return 1

    res = build_card_art(cards, copy_mode=args.copy_art)
    s = res["summary"]
    print(
        f"Card art built: fronts={s['front_total']} (artstore={s['front_artstore']}, pck={s['front_pck']}), "
        f"backs={s['back_total']} (artstore={s['back_artstore']}, pck={s['back_pck']}, link={s['back_link_refs']}), "
        f"portraits={s['investigator_portraits']}, wide={s['investigator_wide_portraits']}, ops={s['ops']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

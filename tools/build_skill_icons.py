#!/usr/bin/env python3
"""Extract official Arkham Horror skill icon glyphs as crisp standalone SVGs.

Strictly reads from the read-only client PCK font asset:
  E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\诡镇奇谈.pck (.godot/imported/arkhamicons.ttf-*.fontdata)

Outputs 5 vector SVG icons under assets/icons/:
  skill_willpower.svg, skill_intellect.svg, skill_combat.svg, skill_agility.svg, skill_wild.svg
"""

from __future__ import annotations

import os
import io
import struct
from pathlib import Path

import zstandard
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

LIB_ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = LIB_ROOT / "assets" / "icons"
SOURCE_ROOT = Path(os.environ.get("ARKHAM_CLIENT_ROOT") or r"E:\AI\ArkhamOnline\ArkhamUI-New-win64")
PCK_PATH = SOURCE_ROOT / "诡镇奇谈.pck"

# Exact Unicode codepoints inside arkhamicons.ttf paired with Arkham diamond colors
SKILL_GLYPHS = (
    (0xE905, "skill_willpower.svg", "Willpower", "#134e73", "#2b7eb3"),
    (0xE906, "skill_intellect.svg", "Intellect", "#5d2659", "#944b8f"),
    (0xE907, "skill_combat.svg", "Combat", "#7d271d", "#b54336"),
    (0xE908, "skill_agility.svg", "Agility", "#176335", "#2f9457"),
    (0xE909, "skill_wild.svg", "Wild", "#473c2e", "#c8a253"),
)


def _locate_pck() -> Path:
    if PCK_PATH.exists():
        return PCK_PATH
    pcks = sorted(SOURCE_ROOT.glob("*.pck"))
    if not pcks:
        raise FileNotFoundError(f"No .pck file found under {SOURCE_ROOT}")
    return pcks[0]


def _read_pck_entries(pck_path: Path) -> dict[str, tuple[int, int]]:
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
        return entries


def _unpack_rscc_zstd(data: bytes) -> bytes:
    if len(data) < 16 or data[:4] != b"RSCC":
        raise RuntimeError(f"Unexpected fontdata container header: {data[:8]!r}")
    _mode, block_size, raw_size = struct.unpack("<III", data[4:16])
    num_blocks = (raw_size + block_size - 1) // block_size
    chunk_sizes = struct.unpack(f"<{num_blocks}I", data[16 : 16 + 4 * num_blocks])
    pos = 16 + 4 * num_blocks
    dctx = zstandard.ZstdDecompressor()
    out = bytearray()
    for cs in chunk_sizes:
        expected = min(block_size, raw_size - len(out))
        out.extend(dctx.decompress(data[pos : pos + cs], max_output_size=expected))
        pos += cs
    return bytes(out)


def _extract_embedded_ttf(raw_fontdata: bytes) -> bytes:
    os2_pos = raw_fontdata.find(b"OS/2")
    if os2_pos < 16:
        raise RuntimeError("Could not locate TrueType table directory inside fontdata")
    start = os2_pos - 12
    ttf_size = struct.unpack("<I", raw_fontdata[start - 4 : start])[0]
    ttf_bytes = raw_fontdata[start : start + ttf_size]
    if len(ttf_bytes) < 64:
        raise RuntimeError("Truncated embedded TrueType payload")
    return ttf_bytes


def build_skill_icons() -> list[Path]:
    """Extract all 5 skill icon SVGs into assets/icons/ and return written paths."""
    pck_path = _locate_pck()
    entries = _read_pck_entries(pck_path)
    font_keys = [
        k for k in sorted(entries) if "arkhamicons.ttf" in k and k.endswith(".fontdata")
    ]
    if not font_keys:
        raise RuntimeError("arkhamicons.ttf fontdata entry not found in client PCK")

    off, sz = entries[font_keys[0]]
    with pck_path.open("rb") as fh:
        fh.seek(off)
        raw_fontdata = _unpack_rscc_zstd(fh.read(sz))

    ttf_bytes = _extract_embedded_ttf(raw_fontdata)
    font = TTFont(io.BytesIO(ttf_bytes))
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()

    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    fmt = lambda v: f"{v:.1f}".rstrip("0").rstrip(".")  # noqa: E731
    written: list[Path] = []

    for cp, filename, title, bg, border in SKILL_GLYPHS:
        glyph_name = cmap.get(cp)
        if not glyph_name:
            raise RuntimeError(f"Glyph 0x{cp:x} missing from arkhamicons.ttf")
        glyph = glyph_set[glyph_name]
        bp = BoundsPen(glyph_set)
        glyph.draw(bp)
        if not bp.bounds:
            raise RuntimeError(f"Empty glyph bounds for 0x{cp:x}")
        x0, y0, x1, y1 = bp.bounds
        sc = 72.0 / max(x1 - x0, y1 - y0)
        tx = 50.0 - (x0 + x1) * 0.5 * sc
        ty = 50.0 + (y0 + y1) * 0.5 * sc

        sp = SVGPathPen(glyph_set, ntos=fmt)
        tp = TransformPen(sp, (sc, 0, 0, -sc, tx, ty))
        glyph.draw(tp)
        path_d = sp.getCommands()
        if not path_d:
            raise RuntimeError(f"Empty SVG path generated for 0x{cp:x}")

        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" '
            f'width="100" height="100" role="img" aria-label="{title}">\n'
            f'  <polygon points="50,3 97,50 50,97 3,50" fill="{bg}" stroke="{border}" stroke-width="3"/>\n'
            f'  <path d="{path_d}" fill="#ffffff" stroke="{bg}" stroke-width="4" '
            f'stroke-linejoin="round" paint-order="stroke fill"/>\n'
            f'</svg>\n'
        )
        out_path = ICONS_DIR / filename
        out_path.write_text(svg, encoding="utf-8")
        written.append(out_path)

    return written


if __name__ == "__main__":
    paths = build_skill_icons()
    print(f"Generated {len(paths)} skill icons: {[p.name for p in paths]}")

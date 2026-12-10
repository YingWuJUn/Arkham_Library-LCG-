#!/usr/bin/env python3
"""Generate anti-aliased Android launcher PNG icons for Arkham Library.

Pure Python 3 stdlib (no Pillow dependency) producing crisp 2x supersampled
rounded-square and circular launcher icons across mdpi..xxxhdpi mipmap folders.
"""

from __future__ import annotations

import math
import os
import struct
import zlib

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES_DIR = os.path.join(ROOT_DIR, "android", "res")

DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

# Theme palette matching Arkham Library dark obsidian + antique brass
BG_CENTER = (22, 34, 42)
BG_EDGE = (11, 16, 20)
RING_OUTER = (200, 162, 83)
RING_INNER = (138, 109, 51)
STAR_GOLD = (227, 194, 120)
STAR_HIGHLIGHT = (246, 226, 168)
CORE_DARK = (11, 16, 20)


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def blend(dst: tuple[float, float, float, float], src: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    sa = src[3]
    da = dst[3]
    out_a = sa + da * (1.0 - sa)
    if out_a <= 1e-6:
        return (0.0, 0.0, 0.0, 0.0)
    r = (src[0] * sa + dst[0] * da * (1.0 - sa)) / out_a
    g = (src[1] * sa + dst[1] * da * (1.0 - sa)) / out_a
    b = (src[2] * sa + dst[2] * da * (1.0 - sa)) / out_a
    return (r, g, b, out_a)


def sd_rounded_box(px: float, py: float, bx: float, by: float, r: float) -> float:
    qx = abs(px) - bx + r
    qy = abs(py) - by + r
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def sd_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    pax, pay = px - ax, py - ay
    bax, bay = bx - ax, by - ay
    denom = bax * bax + bay * bay
    h = clamp((pax * bax + pay * bay) / denom) if denom > 0 else 0.0
    return math.hypot(pax - bax * h, pay - bay * h)


def point_in_poly(px: float, py: float, pts: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(pts)
    j = n - 1
    for i in range(n):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def sd_polygon(px: float, py: float, pts: list[tuple[float, float]]) -> float:
    min_d = 1e9
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        d = sd_segment(px, py, ax, ay, bx, by)
        if d < min_d:
            min_d = d
    return -min_d if point_in_poly(px, py, pts) else min_d


# Normalized 4-point Arkham arcane star polygon in [-1, 1] space
STAR_POLY = [
    (0.0, -0.58),
    (0.115, -0.14),
    (0.58, 0.0),
    (0.115, 0.14),
    (0.0, 0.58),
    (-0.115, 0.14),
    (-0.58, 0.0),
    (-0.115, -0.14),
]

# Secondary diagonal rays
DIAG_POLY = [
    (0.0, -0.26),
    (0.075, -0.075),
    (0.28, -0.28),
    (0.075, 0.075),
    (0.26, 0.0),
    (0.075, 0.075),
    (0.28, 0.28),
    (0.0, 0.26),
    (-0.28, 0.28),
    (-0.075, 0.075),
    (-0.26, 0.0),
    (-0.075, -0.075),
    (-0.28, -0.28),
]


def sample_icon(nx: float, ny: float, is_round: bool, aa: float) -> tuple[float, float, float, float]:
    r = math.hypot(nx, ny)
    if is_round:
        mask_d = r - 0.94
    else:
        mask_d = sd_rounded_box(nx, ny, 0.91, 0.91, 0.24)

    mask_a = clamp(0.5 - mask_d / aa)
    if mask_a <= 0.0:
        return (0.0, 0.0, 0.0, 0.0)

    # Radial dark obsidian backdrop
    bg_t = clamp(r / 1.05)
    col = (
        lerp(BG_CENTER[0], BG_EDGE[0], bg_t),
        lerp(BG_CENTER[1], BG_EDGE[1], bg_t),
        lerp(BG_CENTER[2], BG_EDGE[2], bg_t),
        mask_a,
    )

    # Subtle outer border along badge silhouette
    rim_a = clamp(1.0 - abs(mask_d + 0.032) / (0.022 + aa * 0.6)) * 0.55 * mask_a
    if rim_a > 0.0:
        col = blend(col, (RING_OUTER[0], RING_OUTER[1], RING_OUTER[2], rim_a))

    # Outer brass compass ring
    outer_ring_d = abs(r - 0.66) - 0.026
    outer_ring_a = clamp(0.5 - outer_ring_d / aa) * 0.92 * mask_a
    if outer_ring_a > 0.0:
        col = blend(col, (RING_OUTER[0], RING_OUTER[1], RING_OUTER[2], outer_ring_a))

    # Inner hairline ring
    inner_ring_d = abs(r - 0.555) - 0.011
    inner_ring_a = clamp(0.5 - inner_ring_d / aa) * 0.55 * mask_a
    if inner_ring_a > 0.0:
        col = blend(col, (RING_INNER[0], RING_INNER[1], RING_INNER[2], inner_ring_a))

    # Subtle diagonal rays behind primary star
    d_ray1 = sd_segment(nx, ny, -0.34, -0.34, 0.34, 0.34) - 0.022
    d_ray2 = sd_segment(nx, ny, -0.34, 0.34, 0.34, -0.34) - 0.022
    diag_a = clamp(0.5 - min(d_ray1, d_ray2) / aa) * 0.52 * mask_a
    if diag_a > 0.0:
        col = blend(col, (RING_OUTER[0], RING_OUTER[1], RING_OUTER[2], diag_a))

    # Main 4-point arcane star with warm vertical brass gradient
    star_d = sd_polygon(nx, ny, STAR_POLY)
    star_a = clamp(0.5 - star_d / aa) * mask_a
    if star_a > 0.0:
        gt = clamp((ny + 0.58) / 1.16)
        sr = lerp(STAR_HIGHLIGHT[0], RING_OUTER[0], gt)
        sg = lerp(STAR_HIGHLIGHT[1], RING_OUTER[1], gt)
        sb = lerp(STAR_HIGHLIGHT[2], RING_OUTER[2], gt)
        col = blend(col, (sr, sg, sb, star_a))

    # Dark obsidian eye/core at center of star
    core_d = r - 0.125
    core_a = clamp(0.5 - core_d / aa) * mask_a
    if core_a > 0.0:
        col = blend(col, (CORE_DARK[0], CORE_DARK[1], CORE_DARK[2], core_a))

    # Inner gold pinpoint spark
    spark_d = r - 0.052
    spark_a = clamp(0.5 - spark_d / aa) * mask_a
    if spark_a > 0.0:
        col = blend(col, (STAR_HIGHLIGHT[0], STAR_HIGHLIGHT[1], STAR_HIGHLIGHT[2], spark_a))

    return col


def encode_png(width: int, height: int, rgba_rows: list[bytes]) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = b"".join(b"\x00" + row for row in rgba_rows)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, level=9))
        + chunk(b"IEND", b"")
    )


def render_icon_png(size: int, is_round: bool) -> bytes:
    aa = 2.2 / size
    offsets = (-0.25, 0.25)
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray(size * 4)
        for x in range(size):
            ar = ag = ab = aa_acc = 0.0
            for oy in offsets:
                ny = ((y + 0.5 + oy) / size) * 2.0 - 1.0
                for ox in offsets:
                    nx = ((x + 0.5 + ox) / size) * 2.0 - 1.0
                    r, g, b, a = sample_icon(nx, ny, is_round, aa)
                    ar += r * a
                    ag += g * a
                    ab += b * a
                    aa_acc += a
            aa_avg = aa_acc * 0.25
            if aa_avg > 1e-6:
                r_out = int(clamp(ar / aa_acc, 0.0, 255.0) + 0.5)
                g_out = int(clamp(ag / aa_acc, 0.0, 255.0) + 0.5)
                b_out = int(clamp(ab / aa_acc, 0.0, 255.0) + 0.5)
                a_out = int(clamp(aa_avg * 255.0, 0.0, 255.0) + 0.5)
            else:
                r_out = g_out = b_out = a_out = 0
            idx = x * 4
            row[idx] = r_out
            row[idx + 1] = g_out
            row[idx + 2] = b_out
            row[idx + 3] = a_out
        rows.append(bytes(row))
    return encode_png(size, size, rows)


def flatten_png_rows(size: int, is_round: bool, background: tuple[int, int, int]) -> bytes:
    """Icon composited onto an opaque background (iOS rejects icons with transparency)."""
    png = render_icon_png(size, is_round)
    # Decode our own PNG (filter type 0 rows, 8-bit RGBA) and blend each pixel.
    pos, idat = 8, b""
    while pos < len(png):
        length = struct.unpack(">I", png[pos:pos + 4])[0]
        tag = png[pos + 4:pos + 8]
        if tag == b"IDAT":
            idat += png[pos + 8:pos + 8 + length]
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = size * 4 + 1
    rows = []
    for y in range(size):
        src = raw[y * stride + 1:(y + 1) * stride]
        row = bytearray(size * 4)
        for x in range(size):
            i = x * 4
            a = src[i + 3] / 255.0
            row[i] = int(src[i] * a + background[0] * (1 - a) + 0.5)
            row[i + 1] = int(src[i + 1] * a + background[1] * (1 - a) + 0.5)
            row[i + 2] = int(src[i + 2] * a + background[2] * (1 - a) + 0.5)
            row[i + 3] = 255
        rows.append(bytes(row))
    return encode_png(size, size, rows)


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", help="Write one icon to this path instead of the Android mipmaps")
    parser.add_argument("--size", type=int, default=1024, help="Pixel size for --out (default 1024)")
    parser.add_argument("--opaque", action="store_true", help="Flatten --out onto the dark background (iOS)")
    args = parser.parse_args()
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        data = (
            flatten_png_rows(args.size, False, BG_EDGE) if args.opaque else render_icon_png(args.size, is_round=False)
        )
        with open(args.out, "wb") as f:
            f.write(data)
        print(f"Generated {args.size}px icon at {args.out}")
        return

    for folder, size in DENSITIES.items():
        out_dir = os.path.join(RES_DIR, folder)
        os.makedirs(out_dir, exist_ok=True)
        sq_path = os.path.join(out_dir, "ic_launcher.png")
        rd_path = os.path.join(out_dir, "ic_launcher_round.png")
        with open(sq_path, "wb") as f:
            f.write(render_icon_png(size, is_round=False))
        with open(rd_path, "wb") as f:
            f.write(render_icon_png(size, is_round=True))
    print(f"Generated Android launcher icons across {len(DENSITIES)} densities.")


if __name__ == "__main__":
    main()

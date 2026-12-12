#!/usr/bin/env python3
"""Build the public static website (GitHub Pages or any static host) into dist/site/.

The site is the web/ front end and the skill icons only. It has no server, so:
  - decks are kept in each visitor's browser (the page falls back to localStorage
    when /api/health does not answer), and nobody can overwrite anybody else's;
  - card art is always loaded from the image host (--art-base, default: the one in
    web/art_config.js), because the 760 MB art pack is not part of the site.

Usage:
  python -X utf8 tools/build_static_site.py [--out dist/site] [--art-base https://...]
The image host can also come from the ARKHAM_SITE_ART_BASE environment variable.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from pathlib import Path

LIB_ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = LIB_ROOT / "web"
ICONS_DIR = LIB_ROOT / "assets" / "icons"

# Front-end files the page loads; anything else in web/ (package.json) stays out.
WEB_FILES = (
    "index.html",
    "styles.css",
    "data-bundle.js",
    "card-faq.js",
    "art_config.js",
    "filters.js",
    "deck_rules.js",
    "deck_store.js",
    "deck_builder.js",
    "app.js",
)

ART_CONFIG_ANCHOR = '<script src="./art_config.js"></script>'

NOTICE_HTML = (
    '<footer class="site-notice" style="margin:2rem auto 1.5rem;max-width:960px;padding:0 1rem;'
    'font-size:12px;line-height:1.6;opacity:.7;text-align:center">'
    "非官方粉丝作品，与 Fantasy Flight Games、Asmodee 及中文版发行方无关，也未获其认可。"
    "卡牌文字与图片的版权归各自权利人所有。"
    "</footer>"
)

REDIRECT_HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>阿卡姆图书馆</title>
  <meta http-equiv="refresh" content="0; url=web/index.html">
  <link rel="canonical" href="web/index.html">
  <script>location.replace("web/index.html" + location.search + location.hash);</script>
</head>
<body><p><a href="web/index.html">进入阿卡姆图书馆</a></p></body>
</html>
"""


def site_config(art_base: str | None) -> dict[str, str]:
    config = {"defaultMode": "remote"}
    if art_base:
        config["defaultRemoteBase"] = art_base.rstrip("/")
    return config


def build(out_dir: Path, art_base: str | None) -> Path:
    missing = [name for name in WEB_FILES if not (WEB_DIR / name).is_file()]
    if missing:
        raise SystemExit(f"ERROR: web/ is missing {', '.join(missing)}")
    if art_base and not art_base.startswith("https://"):
        raise SystemExit("ERROR: --art-base must be an https:// URL (the site itself is served over https)")

    if out_dir.exists():
        shutil.rmtree(out_dir)
    (out_dir / "web").mkdir(parents=True)
    (out_dir / "assets").mkdir()

    for name in WEB_FILES:
        shutil.copy2(WEB_DIR / name, out_dir / "web" / name)
    shutil.copytree(ICONS_DIR, out_dir / "assets" / "icons")

    page_path = out_dir / "web" / "index.html"
    page = page_path.read_text(encoding="utf-8")
    if page.count(ART_CONFIG_ANCHOR) != 1:
        raise SystemExit(f"ERROR: web/index.html must load art_config.js exactly once as {ART_CONFIG_ANCHOR}")
    config_json = json.dumps(site_config(art_base), ensure_ascii=False)
    # "</" cannot appear inside the inline script.
    config_json = config_json.replace("</", "<\\/")
    page = page.replace(
        ART_CONFIG_ANCHOR,
        f"<script>window.ARKHAM_ART_CONFIG = {config_json};</script>\n  {ART_CONFIG_ANCHOR}",
    )
    if page.count("</body>") != 1:
        raise SystemExit("ERROR: web/index.html must have exactly one </body>")
    page = page.replace("</body>", f"  {NOTICE_HTML}\n</body>")
    page_path.write_text(page, encoding="utf-8")

    (out_dir / "index.html").write_text(REDIRECT_HTML, encoding="utf-8")
    return out_dir


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", default=str(LIB_ROOT / "dist" / "site"), help="output folder (default: dist/site)")
    parser.add_argument(
        "--art-base",
        default=os.environ.get("ARKHAM_SITE_ART_BASE") or None,
        help="https URL of the card-art host (default: the one built into web/art_config.js)",
    )
    args = parser.parse_args(argv)
    out = build(Path(args.out).resolve(), args.art_base)
    files = [p for p in out.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files)
    art = args.art_base or "the default in web/art_config.js"
    print(f"Static site: {out} ({len(files)} files, {size / 1e6:.1f} MB), card art from {art}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

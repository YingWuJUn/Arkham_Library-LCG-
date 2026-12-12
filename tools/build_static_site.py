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
import hashlib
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
BUNDLE_TAG = '<script src="./data-bundle.js" onerror="window.ArkhamBoot.fail()"></script>'
BUNDLE_PREFIX = "window.ARKHAM_DATA = "

# On the website data-bundle.js is fetched with a progress bar, because on a slow
# connection (github.io from mainland China can be ~25 KB/s) the page would otherwise sit
# empty for a minute. app.js waits for window.ARKHAM_DATA_READY. __SRC__ / __TOTAL__ are
# filled in by build().
BUNDLE_LOADER = """<script>
    window.ARKHAM_DATA_READY = (function () {
      var src = __SRC__;
      var total = __TOTAL__;
      function runScript(url) {
        return new Promise(function (resolve, reject) {
          var s = document.createElement("script");
          s.src = url;
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      var loading;
      if (window.fetch && window.ReadableStream && window.TextDecoder && window.Blob && window.URL && URL.createObjectURL) {
        loading = fetch(src).then(function (resp) {
          if (!resp.ok || !resp.body) throw new Error("HTTP " + resp.status);
          var reader = resp.body.getReader();
          var chunks = [];
          var loaded = 0;
          function pump() {
            return reader.read().then(function (r) {
              if (r.done) return;
              chunks.push(r.value);
              loaded += r.value.length;
              window.ArkhamBoot.progress(loaded, total);
              return pump();
            });
          }
          return pump().then(function () {
            var url = URL.createObjectURL(new Blob(chunks, { type: "text/javascript" }));
            return runScript(url).then(function () { URL.revokeObjectURL(url); });
          });
        });
      } else {
        loading = runScript(src);
      }
      return loading.then(function () {
        if (!window.ARKHAM_DATA) throw new Error("data-bundle.js did not define ARKHAM_DATA");
      }).catch(function (err) {
        window.ArkhamBoot.fail();
        throw err;
      });
    })();
  </script>"""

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


def _versioned(name: str, data: bytes) -> str:
    # GitHub Pages caches for 10 minutes; a content hash in the URL keeps the data in step
    # with app.js right after a deploy.
    return f"./{name}?v={hashlib.sha256(data).hexdigest()[:12]}"


def split_bundle(web_out: Path) -> tuple[str, int]:
    """Move the encounter cards out of data-bundle.js into data-encounter.js.

    They are about half of the data and hidden behind the spoiler switch by default, so the
    page starts with the rest and app.js loads them in the background. Each moved card keeps
    its place in the list as [index, card]. Returns the bundle URL and its size in bytes.
    """
    bundle_path = web_out / "data-bundle.js"
    text = bundle_path.read_text(encoding="utf-8").strip()
    if not text.startswith(BUNDLE_PREFIX):
        raise SystemExit(f"ERROR: data-bundle.js must start with {BUNDLE_PREFIX!r}")
    data = json.loads(text[len(BUNDLE_PREFIX):].rstrip().rstrip(";"))
    cards = data.get("cards") or []
    kept, moved = [], []
    for index, card in enumerate(cards):
        (moved if card.get("is_encounter") else kept).append(card if not card.get("is_encounter") else [index, card])
    if not moved:
        raise SystemExit("ERROR: data-bundle.js has no encounter cards to split off")

    encounter_js = (
        "window.ARKHAM_ENCOUNTER_CARDS = "
        + json.dumps(moved, ensure_ascii=False, separators=(",", ":"))
        + ";\n"
    ).encode("utf-8")
    (web_out / "data-encounter.js").write_bytes(encounter_js)

    data["cards"] = kept
    data.setdefault("meta", {})["encounter_deferred"] = {
        "src": _versioned("data-encounter.js", encounter_js),
        "count": len(moved),
    }
    bundle_js = (BUNDLE_PREFIX + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n").encode("utf-8")
    bundle_path.write_bytes(bundle_js)
    return _versioned("data-bundle.js", bundle_js), len(bundle_js)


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
    bundle_src, bundle_size = split_bundle(out_dir / "web")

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
    if page.count(BUNDLE_TAG) != 1:
        raise SystemExit(f"ERROR: web/index.html must load data-bundle.js exactly once as {BUNDLE_TAG}")
    loader = BUNDLE_LOADER.replace("__SRC__", json.dumps(bundle_src)).replace("__TOTAL__", str(bundle_size))
    page = page.replace(BUNDLE_TAG, loader)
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

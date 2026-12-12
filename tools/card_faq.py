#!/usr/bin/env python3
"""Card FAQ data: ArkhamDB per-card FAQ entries, with the library's own Chinese translation.

data/card_faq.json is the single source.  Each entry keeps the English original (md_en, the
library's markdown dialect), the Chinese translation (md_zh, unofficial, made for this
library) and where the ruling comes from.

Commands:
  python tools/card_faq.py sync            Re-crawl https://arkhamdb.com/faqs and merge into
                                           data/card_faq.json.  Entries whose English text is
                                           unchanged keep their translation; new or changed ones
                                           get an empty md_zh (the page then shows English).
  python tools/card_faq.py import-zh DIR   Merge translation files DIR/*.json, each a JSON array
                                           of {"id": <entry id>, "md_zh": "..."}.
  python tools/card_faq.py untranslated    Print entries still waiting for a translation.
  python tools/card_faq.py sqlite          Rewrite the card_faq table in data/arkham_library.sqlite.

Card rulings from the Arkham Grimoire (its "Frequently Asked Questions" and "Card Errata"
sections) live in data/grimoire_card_rulings.json.  They are shown first, above the FAQ entries:
where rules conflict the latest Grimoire wins.  A Grimoire entry may list FAQ entry ids in
"supersedes"; those FAQ entries are then shown in a collapsed "FAQ：" block under it.

build_library.py also writes the card_faq table when it rebuilds the database, and
build_web_bundle.py turns the files into web/card-faq.js plus a small index in data-bundle.js.
"""

from __future__ import annotations

import argparse
import datetime
import glob
import html as H
import json
import re
import sqlite3
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

LIB_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = LIB_ROOT / "data"
FAQ_PATH = DATA_DIR / "card_faq.json"
GRIMOIRE_PATH = DATA_DIR / "grimoire_card_rulings.json"
GRIMOIRE_ROW_ID_BASE = 900000  # SQLite ids for Grimoire rows, clear of ArkhamDB FAQ ids
DB_PATH = DATA_DIR / "arkham_library.sqlite"
FAQ_INDEX_URL = "https://arkhamdb.com/faqs"
USER_AGENT = "Mozilla/5.0 (ArkhamLibrary card FAQ sync; +https://github.com/YingWuJUn/Arkham_Library-LCG-)"

ICONS = {
    "intellect", "combat", "agility", "willpower", "wild", "per_investigator", "elder_sign", "auto_fail",
    "skull", "cultist", "tablet", "elder_thing", "bless", "curse", "frost", "guardian", "seeker", "rogue",
    "mystic", "survivor", "action", "reaction", "free", "fast",
}
# ArkhamDB draws the free-trigger glyph with icon-lightning (sometimes misspelled icon-lighting).
ICON_ALIAS = {"lighting": "free", "lightning": "free"}
MONTHS = (
    "January|February|March|April|May|June|July|August|September|October|November|December|"
    "Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec"
)


# ---------------------------------------------------------------------------
# Loading / saving
# ---------------------------------------------------------------------------

def load_cards() -> dict[str, dict[str, Any]]:
    cards: dict[str, dict[str, Any]] = {}
    for f in sorted(glob.glob(str(DATA_DIR / "cards" / "*" / "*.jsonl"))):
        with open(f, encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    c = json.loads(line)
                    cards[c["code"]] = c
    return cards


def load_rule_ids() -> set[str]:
    path = DATA_DIR / "rules_reference.json"
    if not path.exists():
        return set()
    return {e["id"] for e in json.loads(path.read_text(encoding="utf-8")).get("entries", [])}


def load_faq(path: Path = FAQ_PATH) -> dict[str, Any] | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def load_grimoire(path: Path = GRIMOIRE_PATH) -> dict[str, Any] | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def grimoire_sources(g: dict[str, Any], version: str) -> list[dict[str, Any]]:
    src = {"kind": "grimoire", "ref": version, "section": g.get("section"), "added": g.get("added")}
    if g.get("page"):
        src["page"] = g["page"]
    return [src]


def save_faq(doc: dict[str, Any], path: Path = FAQ_PATH) -> None:
    doc["entries"].sort(key=lambda e: (e["code"], e["id"]))
    doc["count"] = len(doc["entries"])
    doc["card_count"] = len({e["code"] for e in doc["entries"]})
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


# ---------------------------------------------------------------------------
# HTML -> library markdown, source detection
# ---------------------------------------------------------------------------

def html_to_md(src: str, cards: dict[str, dict[str, Any]], rule_ids: set[str]) -> str:
    """Convert one ArkhamDB FAQ body to the markdown dialect web/app.js renders.

    Card links become {{CARD:code|label}}, rules-page anchors become [label](#Rule_Id),
    ArkhamDB icon spans become [icon] tokens.
    """
    s = src.replace("\r", "")

    def icon(m: re.Match) -> str:
        name = ICON_ALIAS.get(m.group(1), m.group(1))
        return f"[{name}]" if name in ICONS else ""

    s = re.sub(r'<span[^>]*class="icon-([a-z_]+)"[^>]*>\s*</span>', icon, s)

    def link(m: re.Match) -> str:
        href, label = m.group(1), re.sub(r"<[^>]+>", "", m.group(2)).strip()
        cm = re.search(r"/card/([0-9a-z]+)", href)
        if cm and cm.group(1) in cards:
            return f"{{{{CARD:{cm.group(1)}|{label}}}}}"
        rm = re.search(r"/rules#([A-Za-z0-9_]+)", href)
        if rm and rm.group(1) in rule_ids:
            return f"[{label}](#{rm.group(1)})"
        return label

    s = re.sub(r'<a\s[^>]*href="([^"]*)"[^>]*>(.*?)</a>', link, s, flags=re.S)
    s = re.sub(r"<(?:strong|b)>(.*?)</(?:strong|b)>",
               lambda m: f"**{m.group(1).strip()}**" if m.group(1).strip() else "", s, flags=re.S)
    s = re.sub(r"<(?:em|i)>(.*?)</(?:em|i)>",
               lambda m: f"*{m.group(1).strip()}*" if m.group(1).strip() else "", s, flags=re.S)
    s = re.sub(r"<(?:s|del)>(.*?)</(?:s|del)>", r"~~\1~~", s, flags=re.S)
    s = re.sub(r"<u>(.*?)</u>", r"\1", s, flags=re.S)
    s = re.sub(r"<br\s*/?>", "\n", s)

    def li(m: re.Match) -> str:
        inner = re.sub(r"</?p>", "\n", m.group(1))
        inner = re.sub(r"\n\s*\n+", "\n", inner).strip()
        lines = [x.strip() for x in inner.split("\n") if x.strip()]
        return "\n- " + "\n  ".join(lines) + "\n" if lines else ""

    s = re.sub(r"<li>(.*?)</li>", li, s, flags=re.S)
    s = re.sub(r"</?(?:ul|ol)>", "\n", s)
    s = re.sub(r"<p>(.*?)</p>", r"\n\1\n", s, flags=re.S)
    s = re.sub(r"<[^>]+>", "", s)
    s = H.unescape(s).replace(" ", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n[ \t]+(?!\S)", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def detect_sources(text: str) -> tuple[str, list[dict[str, str]]]:
    """Return (kind, sources).  kind: official (FAQ document), ruling (designer ruling), arkhamdb."""
    out: list[tuple[str, str]] = []
    for m in re.finditer(r"FAQ[\s,(]*(?:v|version)?\.?\s*(\d\.\d+)", text):
        out.append(("faq", m.group(1)))
    for m in re.finditer(r"(Feast of Hemlock Vale|The Drowned City|The Scarlet Keys|Edge of the Earth|"
                         r"[A-Z][A-Za-z' ]+? (?:Investigator|Campaign) Expansion)[A-Za-z ]*FAQ", text):
        out.append(("expansion_faq", m.group(1).strip()))
    for m in re.finditer(rf"[Rr]uling,?\s*(?:{MONTHS})\.?\s*\d{{0,2}},?\s*(\d{{4}})", text):
        out.append(("ruling", m.group(1)))
    if "Rules Reference" in text:
        out.append(("rr", ""))
    seen: set[tuple[str, str]] = set()
    uniq: list[dict[str, str]] = []
    for k, v in out:
        if (k, v) not in seen:
            seen.add((k, v))
            uniq.append({"kind": k, "ref": v})
    kinds = {s["kind"] for s in uniq}
    if kinds & {"faq", "expansion_faq"}:
        kind = "official"
    elif "ruling" in kinds:
        kind = "ruling"
    else:
        kind = "arkhamdb"
    return kind, uniq


# ---------------------------------------------------------------------------
# Crawl
# ---------------------------------------------------------------------------

def fetch(url: str) -> str:
    last: Exception | None = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read().decode("utf-8")
        except Exception as exc:  # network hiccups: back off and retry
            last = exc
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"failed to fetch {url}: {last}")


def crawl(delay: float = 1.0) -> list[dict[str, Any]]:
    """Walk every page of arkhamdb.com/faqs; return raw entries (code, review id, html, updated)."""
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    page = 1
    while True:
        s = fetch(FAQ_INDEX_URL if page == 1 else f"{FAQ_INDEX_URL}/{page}")
        blocks = re.findall(
            r'<h4><a href="/card/([0-9a-z]+)#review-(\d+)"[^>]*>(.*?)</a></h4>.*?'
            r'<div class="review-text2">(.*?)</div>\s*(?:<div[^>]*>)?\s*(.*?)</article>',
            s, re.S)
        new = 0
        for code, rid, _name, body, tail in blocks:
            if rid in seen:
                continue
            seen.add(rid)
            new += 1
            upd = re.search(r"Last updated\s*([0-9/]+)", H.unescape(re.sub(r"<[^>]+>", " ", tail)))
            out.append({"code": code, "id": int(rid), "html": body.strip(), "updated": upd.group(1) if upd else None})
        print(f"  page {page}: {len(blocks)} entries", file=sys.stderr)
        if not blocks or new == 0:
            break
        page += 1
        time.sleep(delay)
    return out


def us_date_to_iso(d: str | None) -> str | None:
    if not d:
        return None
    try:
        m, day, y = (int(x) for x in d.split("/"))
        return f"{2000 + y if y < 100 else y:04d}-{m:02d}-{day:02d}"
    except ValueError:
        return d


def new_doc() -> dict[str, Any]:
    return {
        "source": "ArkhamDB card FAQ (https://arkhamdb.com/faqs)",
        "synced_at": None,
        "official_faq_version": "2.5",
        "grimoire_version": "1.1",
        "translation_note": "中文为阿卡姆图书馆自行翻译，非官方译文；如有出入以英文原文为准。",
        "entries": [],
    }


def cmd_sync(args: argparse.Namespace) -> int:
    cards = load_cards()
    rule_ids = load_rule_ids()
    doc = load_faq() or new_doc()
    old = {e["id"]: e for e in doc["entries"]}
    raw = crawl(args.delay)
    if len(raw) < 0.8 * max(1, len(old)):
        print(f"ERROR: crawl returned {len(raw)} entries, far fewer than the {len(old)} on file; not saving.",
              file=sys.stderr)
        return 1
    entries = []
    changed = added = 0
    for r in raw:
        if r["code"] not in cards:
            print(f"  skip {r['code']}: not in data/cards", file=sys.stderr)
            continue
        md_en = html_to_md(r["html"], cards, rule_ids)
        kind, sources = detect_sources(md_en)
        prev = old.get(r["id"])
        md_zh = ""
        if prev and prev.get("md_en") == md_en:
            md_zh = prev.get("md_zh", "")
        elif prev:
            changed += 1
        else:
            added += 1
        entries.append({
            "id": r["id"], "code": r["code"], "updated": us_date_to_iso(r["updated"]),
            "source_kind": kind, "sources": sources, "md_en": md_en, "md_zh": md_zh,
        })
    doc["entries"] = entries
    doc["synced_at"] = datetime.date.today().isoformat()
    save_faq(doc)
    removed = len(set(old) - {e["id"] for e in entries})
    print(f"card_faq.json: {len(entries)} entries ({added} new, {changed} changed, {removed} removed); "
          f"{sum(1 for e in entries if not e['md_zh'])} need a translation.")
    return 0


TOKEN_RE = re.compile(r"\{\{CARD:([0-9a-z]+)\|")


def cmd_import_zh(args: argparse.Namespace) -> int:
    doc = load_faq()
    if not doc:
        print("ERROR: data/card_faq.json missing; run sync first.", file=sys.stderr)
        return 1
    by_id = {e["id"]: e for e in doc["entries"]}
    n = 0
    problems = []
    for f in sorted(glob.glob(str(Path(args.dir) / "*.json"))):
        for item in json.loads(Path(f).read_text(encoding="utf-8")):
            e = by_id.get(int(item["id"]))
            zh = (item.get("md_zh") or "").strip()
            if not e or not zh:
                continue
            if sorted(TOKEN_RE.findall(e["md_en"])) != sorted(TOKEN_RE.findall(zh)):
                problems.append(e["id"])
            e["md_zh"] = zh
            n += 1
    save_faq(doc)
    print(f"imported {n} translations; card links differ from the English in {len(problems)} entries"
          + (f": {problems[:20]}" if problems else ""))
    return 0


def cmd_untranslated(_args: argparse.Namespace) -> int:
    doc = load_faq() or new_doc()
    todo = [e for e in doc["entries"] if not e.get("md_zh")]
    for e in todo:
        print(e["id"], e["code"])
    print(f"{len(todo)} of {len(doc['entries'])} entries need a translation.", file=sys.stderr)
    return 0


# ---------------------------------------------------------------------------
# SQLite
# ---------------------------------------------------------------------------

def write_sqlite(conn: sqlite3.Connection, doc: dict[str, Any] | None = None) -> int:
    """(Re)create the card_faq table (+ FTS) from data/card_faq.json.  Returns rows written."""
    doc = doc if doc is not None else load_faq()
    cur = conn.cursor()
    cur.executescript(
        """
        DROP TABLE IF EXISTS card_faq;
        DROP TABLE IF EXISTS card_faq_fts;
        CREATE TABLE card_faq (
            id INTEGER PRIMARY KEY,
            card_code TEXT NOT NULL,
            updated TEXT,
            source_kind TEXT,
            sources_json TEXT,
            md_en TEXT,
            md_zh TEXT
        );
        CREATE INDEX idx_card_faq_code ON card_faq(card_code);
        CREATE VIRTUAL TABLE card_faq_fts USING fts5(card_code, md_zh, md_en);
        """
    )
    if not doc:
        return 0
    rows = [
        (e["id"], e["code"], e.get("updated"), e.get("source_kind"),
         json.dumps(e.get("sources") or [], ensure_ascii=False), e.get("md_en"), e.get("md_zh"))
        for e in doc["entries"]
    ]
    grim = load_grimoire()
    if grim:
        version = grim.get("grimoire_version") or "1.1"
        n = GRIMOIRE_ROW_ID_BASE
        for g in grim["entries"]:
            for code in g["codes"]:
                n += 1
                rows.append((n, code, None, "grimoire", json.dumps(grimoire_sources(g, version), ensure_ascii=False),
                             g.get("md_en"), g.get("md_zh")))
    cur.executemany("INSERT INTO card_faq VALUES (?,?,?,?,?,?,?)", rows)
    cur.executemany("INSERT INTO card_faq_fts VALUES (?,?,?)", [(r[1], r[6] or "", r[5] or "") for r in rows])
    return len(rows)


def cmd_sqlite(_args: argparse.Namespace) -> int:
    if not DB_PATH.exists():
        print("ERROR: data/arkham_library.sqlite missing; run build_library.py first.", file=sys.stderr)
        return 1
    conn = sqlite3.connect(str(DB_PATH))
    try:
        n = write_sqlite(conn)
        conn.commit()
        conn.execute("VACUUM")
    finally:
        conn.close()
    print(f"card_faq table: {n} rows")
    return 0


# ---------------------------------------------------------------------------
# Web bundle helpers (used by build_web_bundle.py)
# ---------------------------------------------------------------------------

def web_payload(cards: list[dict[str, Any]]) -> tuple[dict[str, str], dict[str, Any]]:
    """Return (index, full).

    index maps every card code that has FAQ entries (directly, or through the card it reprints)
    to the code the entries are filed under; it goes into data-bundle.js.  full holds the
    entries per filed code and goes into web/card-faq.js, loaded the first time it is needed.
    """
    doc = load_faq()
    if not doc:
        return {}, {}
    by_code: dict[str, list[dict[str, Any]]] = {}
    grim = load_grimoire()
    superseded: set[int] = set()
    if grim:
        version = grim.get("grimoire_version") or "1.1"
        for g in grim["entries"]:
            superseded.update(int(x) for x in g.get("supersedes") or [])
            for code in g["codes"]:
                item = {"id": g["id"], "k": "grimoire", "en": g.get("md_en", ""), "s": grimoire_sources(g, version)}
                if g.get("md_zh"):
                    item["zh"] = g["md_zh"]
                by_code.setdefault(code, []).append(item)
    for e in doc["entries"]:
        item = {"id": e["id"], "k": e.get("source_kind"), "u": e.get("updated"), "en": e.get("md_en", "")}
        if e.get("md_zh"):
            item["zh"] = e["md_zh"]
        if e.get("sources"):
            item["s"] = e["sources"]
        if e["id"] in superseded:
            item["x"] = 1  # replaced by a Grimoire ruling: shown collapsed under "FAQ："
        by_code.setdefault(e["code"], []).append(item)
    index: dict[str, str] = {}
    for c in cards:
        code = c.get("code")
        if code in by_code:
            index[code] = code
            continue
        for ref in (c.get("duplicate_of_code"), c.get("reprint_of")):
            if ref and ref in by_code:
                index[code] = ref
                break
    full = {
        "meta": {
            "source": doc.get("source"),
            "synced_at": doc.get("synced_at"),
            "official_faq_version": doc.get("official_faq_version"),
            "grimoire_version": (grim or {}).get("grimoire_version"),
            "translation_note": doc.get("translation_note"),
        },
        "byCode": by_code,
    }
    return index, full


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("sync", help="re-crawl arkhamdb.com/faqs into data/card_faq.json")
    p.add_argument("--delay", type=float, default=1.0, help="seconds between page requests (default 1)")
    p.set_defaults(func=cmd_sync)
    p = sub.add_parser("import-zh", help="merge translation files")
    p.add_argument("dir")
    p.set_defaults(func=cmd_import_zh)
    sub.add_parser("untranslated", help="list entries without a translation").set_defaults(func=cmd_untranslated)
    sub.add_parser("sqlite", help="rewrite the card_faq table").set_defaults(func=cmd_sqlite)
    args = ap.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())

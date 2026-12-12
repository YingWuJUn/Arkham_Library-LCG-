#!/usr/bin/env python3
"""Build the Arkham Horror LCG Official Chinese Library (data/, SQLite FTS5, docs/).

Reads strictly from:
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\assets\\build-data\\cards-zh-cn.json
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\assets\\build-data\\metadata-zh-cn.json
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\assets\\data\\campaigns-catalog.json
  - E:\\AI\\ArkhamOnline\\ArkhamUI-New-win64\\game\\assets\\data\\keyword-tips.json
  - E:\\AI\\ArkhamOnline\\ArkhamLibrary\\data\\keywords_spec.json
  - E:\\AI\\ArkhamOnline\\ArkhamLibrary\\data\\rules_parts\\part_1_intro_a_h.json
  - E:\\AI\\ArkhamOnline\\ArkhamLibrary\\data\\rules_parts\\part_2_i_z_appendices.json

Never modifies ArkhamUI-New-win64. Never includes homebrew cards or preset decks.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import shutil
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import card_faq  # noqa: E402
import source_fingerprint  # noqa: E402
from markdown_markup import (  # noqa: E402
    ICON_EN_TO_ZH,
    ICON_ZH_ALIASES,
    KeywordAnnotator,
    clean_html_to_markdown,
    format_doc_icons,
    format_en_doc_icons,
    render_keyword_links,
    render_rule_and_keyword_links,
    strip_placeholders_plain,
)

LIB_ROOT = TOOLS_DIR.parent
SOURCE_ROOT = Path(os.environ.get("ARKHAM_CLIENT_ROOT") or r"E:\AI\ArkhamOnline\ArkhamUI-New-win64")
SOURCE_CARDS_PATH = SOURCE_ROOT / "game" / "assets" / "build-data" / "cards-zh-cn.json"
SOURCE_META_PATH = SOURCE_ROOT / "game" / "assets" / "build-data" / "metadata-zh-cn.json"
SOURCE_CAMPAIGNS_PATH = SOURCE_ROOT / "game" / "assets" / "data" / "campaigns-catalog.json"
SOURCE_TIPS_PATH = SOURCE_ROOT / "game" / "assets" / "data" / "keyword-tips.json"

DATA_DIR = LIB_ROOT / "data"
KEYWORDS_SPEC_PATH = DATA_DIR / "keywords_spec.json"
RULES_PART_1_PATH = DATA_DIR / "rules_parts" / "part_1_intro_a_h.json"
RULES_PART_2_PATH = DATA_DIR / "rules_parts" / "part_2_i_z_appendices.json"
DOCS_DIR = LIB_ROOT / "docs"
SQLITE_PATH = DATA_DIR / "arkham_library.sqlite"

FACTION_ZH: dict[str, str] = {
    "guardian": "守护者 (Guardian)",
    "seeker": "探求者 (Seeker)",
    "rogue": "流浪者 (Rogue)",
    "mystic": "潜修者 (Mystic)",
    "survivor": "求生者 (Survivor)",
    "neutral": "中立 (Neutral)",
    "mythos": "神话遭遇 (Mythos)",
}

TYPE_ZH: dict[str, str] = {
    "investigator": "调查员 (Investigator)",
    "asset": "支援 (Asset)",
    "event": "事件 (Event)",
    "skill": "技能 (Skill)",
    "treachery": "诡计 (Treachery)",
    "enemy": "敌人 (Enemy)",
    "enemy_location": "敌人/地点 (Enemy-Location)",
    "location": "地点 (Location)",
    "act": "场景 (Act)",
    "agenda": "密谋 (Agenda)",
    "scenario": "冒险参考 (Scenario)",
    "story": "剧情 (Story)",
    "key": "钥匙 (Key)",
}

SUBTYPE_ZH: dict[str, str] = {
    "weakness": "专属弱点 (Weakness)",
    "basicweakness": "基础弱点 (Basic Weakness)",
}


def read_json_sig(path: Path) -> Any:
    with path.open("r", encoding="utf-8-sig") as fh:
        return json.load(fh)


def write_text_utf8(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(content)


def write_json_utf8(path: Path, data: Any, *, indent: int | None = 2) -> None:
    text = json.dumps(data, ensure_ascii=False, indent=indent) + "\n"
    write_text_utf8(path, text)


def write_jsonl_utf8(path: Path, rows: list[dict[str, Any]]) -> None:
    lines = [json.dumps(r, ensure_ascii=False) for r in rows]
    write_text_utf8(path, "\n".join(lines) + ("\n" if lines else ""))


def slugify_ascii(text: str, fallback: str = "card") -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s or fallback


def md_cell(val: Any) -> str:
    """Sanitize a value for safe single-line Markdown table cell rendering."""
    if val is None or val == "":
        return "-"
    s = str(val).replace("\r\n", " ").replace("\n", " ").replace("|", "\\|").strip()
    return re.sub(r"\s{2,}", " ", s) or "-"


def md_alt(text: str | None) -> str:
    """Sanitize image alt text so Markdown ![alt](url) never breaks."""
    return re.sub(r"[\[\]()\r\n]+", " ", text or "").strip() or "card"


def rel_link(from_file: Path, to_file: Path, anchor: str = "") -> str:
    rel = os.path.relpath(to_file, from_file.parent).replace("\\", "/")
    return f"{rel}#{anchor}" if anchor else rel


def split_traits(traits_str: str | None) -> list[str]:
    if not traits_str:
        return []
    parts = re.split(r"[.。、]+", traits_str)
    return [p.strip() for p in parts if p.strip()]


def normalize_rule_text(text: str) -> str:
    """Normalize upstream rule ID aliases and inline icon tokens in rule Markdown."""
    if not text:
        return ""
    out = text.replace("{{RULE:Evade|", "{{RULE:Evade_Action|")
    out = out.replace("{{RULE:Per Investigator|", "{{RULE:Per_Investigator|")
    out = out.replace("{{RULE:Evade}}", "{{RULE:Evade_Action|躲避}}")
    out = out.replace("{{RULE:Per Investigator}}", "{{RULE:Per_Investigator|每位调查员}}")

    # Normalize English [icon] tokens inside rules JSON to canonical ZH [图标] without backticks
    def _icon_repl(m: re.Match[str]) -> str:
        tok = m.group(1).strip()
        low = tok.lower()
        if low in ICON_EN_TO_ZH:
            return f"[{ICON_EN_TO_ZH[low]}]"
        if tok in ICON_ZH_ALIASES:
            return f"[{ICON_ZH_ALIASES[tok]}]"
        return m.group(0)

    out = re.sub(r"(?<!\[)\[([^\[\]\n]{1,40})\](?!\]|\()", _icon_repl, out)
    return out


def format_skill_icons(card: dict[str, Any]) -> str:
    if card.get("type_code") == "investigator":
        return "-"
    parts = []
    for field, lbl in (
        ("skill_willpower", "意志"),
        ("skill_intellect", "智力"),
        ("skill_combat", "战力"),
        ("skill_agility", "敏捷"),
        ("skill_wild", "狂野"),
    ):
        val = card.get(field)
        if isinstance(val, int) and val > 0:
            parts.append(f"`[{lbl}]`×{val}")
    return " ".join(parts) if parts else "-"


def format_deck_options_md(card: dict[str, Any]) -> list[str]:
    """Render structured deckbuilding requirements & options into clean Markdown bullets."""
    lines: list[str] = []
    req = card.get("deck_requirements")
    if isinstance(req, dict):
        if req.get("size") is not None:
            lines.append(f"- **牌库基础张数**：{req['size']} 张")
        req_cards = req.get("card")
        if isinstance(req_cards, dict) and req_cards:
            lines.append(f"- **必带专属卡牌代码**：{', '.join(sorted(req_cards.keys()))}")
        if req.get("random"):
            lines.append("- **随机弱点**：包含 1 张随机基础弱点")

    opts = card.get("deck_options")
    if isinstance(opts, list) and opts:
        lines.append("- **牌库构筑选项 (结构化规则)**：")
        for opt in opts:
            if not isinstance(opt, dict):
                continue
            pieces = []
            if opt.get("name"):
                pieces.append(f"*{opt['name']}*")
            if opt.get("faction"):
                pieces.append("职阶: " + "/".join(opt["faction"]))
            if opt.get("faction_select"):
                pieces.append("自选次级职阶: " + "/".join(opt["faction_select"]))
            if opt.get("trait"):
                pieces.append("特性: " + "/".join(opt["trait"]))
            if opt.get("type"):
                pieces.append("类型: " + "/".join(opt["type"]))
            if isinstance(opt.get("level"), dict):
                lv = opt["level"]
                pieces.append(f"等级 {lv.get('min', 0)}–{lv.get('max', 5)}")
            if opt.get("limit") is not None:
                pieces.append(f"上限 {opt['limit']} 张")
            if opt.get("not"):
                pieces.append("禁止/排除项")
            if pieces:
                lines.append(f"  - {' · '.join(pieces)}")
    return lines


def grimoire_doc_lines(r: dict[str, Any], render: Any = None) -> list[str]:
    """Source line for Grimoire-based entries plus the collapsed legacy wording ("旧版：" / "FAQ：")."""
    lines: list[str] = []
    refs = r.get("grimoire") or []
    if refs:
        parts = []
        for g in refs:
            bit = f"“{g.get('title_en', '')}”"
            if g.get("page"):
                bit += f"（第 {g['page']} 页）"
            parts.append(bit)
        lines += [f"*出处：《阿卡姆魔典》v1.1 {'、'.join(parts)}*", ""]
    legacy = [(k, r.get(k)) for k in ("legacy_rr_md", "legacy_faq_md") if r.get(k)]
    if legacy:
        lines += ["<details>", "<summary>规则勘误（旧版 / FAQ）</summary>", ""]
        for key, text in legacy:
            label = "旧版：" if key == "legacy_rr_md" else "FAQ："
            lines += [f"**{label}**", "", render(text) if render else text, ""]
        lines += ["</details>", ""]
    return lines


def build_rules_structure(
    part1: dict[str, Any], part2: dict[str, Any]
) -> tuple[list[dict[str, Any]], dict[str, Path], dict[str, str], dict[str, list[dict[str, Any]]]]:
    """Merge rules parts, verify the 285 Rules Reference entries plus the Arkham Grimoire additions,
    assign doc paths & anchor targets."""
    entries = list(part1.get("entries", [])) + list(part2.get("entries", []))
    # Grimoire additions carry int order 1001+ (unique, used as SQLite key) and a float sort_key that
    # places them among the A–Z glossary / after Appendix IV.
    entries.sort(key=lambda e: float(e.get("sort_key", e["order"])))
    rr_count = sum(1 for e in entries if e.get("origin") != "grimoire")
    if rr_count != 285:
        raise RuntimeError(f"Expected 285 Rules Reference entries, got {rr_count}")

    slugs = [e.get("slug") for e in entries]
    if len(slugs) != len(set(slugs)) or any(not s for s in slugs):
        raise RuntimeError("Rule slugs must be non-empty and unique across all 285 entries")

    rules_dir = DOCS_DIR / "rules"
    appendices_dir = rules_dir / "appendices"

    # Map every rule to its hosting .md file & anchor, grouping level 3/4 under level 2
    children_by_host_slug: dict[str, list[dict[str, Any]]] = defaultdict(list)
    host_pages: list[dict[str, Any]] = []

    current_l1: dict[str, Any] | None = None
    current_l2: dict[str, Any] | None = None

    # Track best target for duplicate IDs (prefer longest body_md_zh)
    best_by_id: dict[str, dict[str, Any]] = {}

    for entry in entries:
        entry["body_md_zh"] = normalize_rule_text(entry.get("body_md_zh") or "")
        entry["season2_notes"] = normalize_rule_text(entry.get("season2_notes") or "")
        for legacy_key in ("legacy_rr_md", "legacy_faq_md"):
            if entry.get(legacy_key):
                entry[legacy_key] = normalize_rule_text(entry[legacy_key])

        sec = entry.get("section", "glossary")
        lvl = int(entry.get("level", 2))
        slug = entry["slug"]
        rid = entry["id"]

        if sec == "intro":
            doc_file = rules_dir / f"{slug}.md"
            entry["doc_path"] = doc_file.relative_to(LIB_ROOT).as_posix()
            entry["doc_anchor"] = rid
            host_pages.append(entry)
        elif sec == "glossary":
            if lvl == 1:
                current_l1 = entry
                current_l2 = None
                doc_file = rules_dir / "glossary-index.md"
                entry["doc_path"] = doc_file.relative_to(LIB_ROOT).as_posix()
                entry["doc_anchor"] = rid
            elif lvl == 2:
                current_l2 = entry
                doc_file = rules_dir / f"{slug}.md"
                entry["doc_path"] = doc_file.relative_to(LIB_ROOT).as_posix()
                entry["doc_anchor"] = rid
                host_pages.append(entry)
            else:
                host = current_l2 or current_l1
                assert host is not None
                host_file = LIB_ROOT / host["doc_path"]
                entry["doc_path"] = f"{host['doc_path']}#{rid}"
                entry["doc_anchor"] = rid
                children_by_host_slug[host["slug"]].append(entry)
        else:  # appendix
            if lvl == 1:
                current_l1 = entry
                current_l2 = None
                doc_file = appendices_dir / f"{slug}.md"
                entry["doc_path"] = doc_file.relative_to(LIB_ROOT).as_posix()
                entry["doc_anchor"] = rid
                host_pages.append(entry)
            elif lvl == 2:
                current_l2 = entry
                doc_file = appendices_dir / f"{slug}.md"
                entry["doc_path"] = doc_file.relative_to(LIB_ROOT).as_posix()
                entry["doc_anchor"] = rid
                host_pages.append(entry)
            else:
                host = current_l2 or current_l1
                assert host is not None
                entry["doc_path"] = f"{host['doc_path']}#{rid}"
                entry["doc_anchor"] = rid
                children_by_host_slug[host["slug"]].append(entry)

        prev = best_by_id.get(rid)
        if prev is None or len(entry["body_md_zh"]) > len(prev["body_md_zh"]):
            best_by_id[rid] = entry

    rule_targets: dict[str, Path] = {}
    rule_anchors: dict[str, str] = {}
    for rid, target_entry in best_by_id.items():
        path_only = target_entry["doc_path"].split("#", 1)[0]
        rule_targets[rid] = LIB_ROOT / path_only
        rule_anchors[rid] = target_entry["doc_anchor"]
    # Also register every unique slug so slug-based {{RULE:...}} links resolve
    for entry in entries:
        path_only = entry["doc_path"].split("#", 1)[0]
        rule_targets.setdefault(entry["slug"], LIB_ROOT / path_only)
        rule_anchors.setdefault(entry["slug"], entry["doc_anchor"])

    return entries, rule_targets, rule_anchors, children_by_host_slug


def build_taboo_data(
    raw_taboo_rows: list[dict[str, Any]],
    taboo_sets_meta: list[dict[str, Any]],
    base_by_code: dict[str, dict[str, Any]],
    annotator: KeywordAnnotator,
) -> dict[str, Any]:
    """Normalize all 559 taboo rows across all 10 taboo versions."""
    set_meta_by_id = {int(s["id"]): s for s in taboo_sets_meta}
    entries_by_ver_id: dict[int, list[dict[str, Any]]] = defaultdict(list)

    for t in raw_taboo_rows:
        tid = int(t["taboo_set_id"])
        meta = set_meta_by_id[tid]
        ver = str(meta["name"])
        code = str(t["code"])
        base = base_by_code[code]

        raw_txt = t.get("text")
        raw_rtxt = t.get("real_text")
        ann_txt = raw_txt if raw_txt else raw_rtxt
        txt_tpl, _ = annotator.annotate_text(
            ann_txt, is_english=not bool(raw_txt), card_code=code, card=t
        )

        ttc_zh = clean_html_to_markdown(t.get("taboo_text_change") or "")
        ttc_en = clean_html_to_markdown(t.get("real_taboo_text_change") or "", en_plain=True)

        base_xp = base.get("xp")
        taboo_xp = t.get("taboo_xp")
        effective_xp = (
            (base_xp or 0) + int(taboo_xp) if taboo_xp is not None else base_xp
        )

        deck_limit = t.get("deck_limit")
        if deck_limit == 0:
            kind = "forbidden"
        elif isinstance(taboo_xp, int) and taboo_xp > 0:
            kind = "chained"
        elif isinstance(taboo_xp, int) and taboo_xp < 0:
            kind = "unchained"
        else:
            kind = "mutated"

        entry = {
            "code": code,
            "taboo_set_id": tid,
            "taboo_version": ver,
            "name": t.get("name") or base.get("name"),
            "real_name": t.get("real_name") or base.get("real_name"),
            "faction_code": t.get("faction_code") or base.get("faction_code"),
            "type_code": t.get("type_code") or base.get("type_code"),
            "pack_code": t.get("pack_code") or base.get("pack_code"),
            "cycle_code": base.get("cycle_code"),
            "partition": base.get("partition"),
            "kind": kind,
            "xp": base_xp,
            "taboo_xp": taboo_xp,
            "effective_xp": effective_xp,
            "deck_limit": deck_limit,
            "exceptional": bool(t.get("exceptional")),
            "taboo_text_change": ttc_zh,
            "real_taboo_text_change": ttc_en,
            "text": raw_txt,
            "real_text": clean_html_to_markdown(raw_rtxt, en_plain=True) if raw_rtxt else "",
            "text_md_tpl": txt_tpl,
        }
        entries_by_ver_id[tid].append(entry)

    sets_out: list[dict[str, Any]] = []
    versions_out: list[dict[str, Any]] = []
    flat_entries: list[dict[str, Any]] = []

    for s in sorted(taboo_sets_meta, key=lambda x: int(x["id"])):
        tid = int(s["id"])
        ver_entries = sorted(entries_by_ver_id[tid], key=lambda e: e["code"])
        ver_meta = {
            "id": tid,
            "name": str(s["name"]),
            "date": s.get("date", ""),
            "card_count": len(ver_entries),
            "official_listed_count": s.get("card_count"),
        }
        versions_out.append(ver_meta)
        sets_out.append({**ver_meta, "entries": ver_entries})
        flat_entries.extend(ver_entries)

    if len(flat_entries) != 559:
        raise RuntimeError(f"Expected 559 taboo entries, got {len(flat_entries)}")

    return {
        "sets": sets_out,
        "versions": versions_out,
        "entries": flat_entries,
    }


def write_sqlite_db(
    db_path: Path,
    *,
    cycles: list[dict[str, Any]],
    packs: list[dict[str, Any]],
    encounter_sets: list[dict[str, Any]],
    campaigns_data: dict[str, Any],
    cards: list[dict[str, Any]],
    keywords_spec: dict[str, Any],
    rules: list[dict[str, Any]],
    taboo_data: dict[str, Any],
) -> None:
    """Create and populate data/arkham_library.sqlite with FTS5 search indexes."""
    if db_path.exists():
        db_path.unlink()

    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        cur.executescript(
            """
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;

            CREATE TABLE cycles (
                code TEXT PRIMARY KEY,
                position INTEGER,
                name TEXT,
                real_name TEXT,
                player_count INTEGER,
                encounter_count INTEGER,
                total_count INTEGER
            );

            CREATE TABLE packs (
                code TEXT PRIMARY KEY,
                cycle_code TEXT,
                position INTEGER,
                type TEXT,
                chapter INTEGER,
                date_release TEXT,
                size INTEGER,
                reprint_type TEXT,
                name TEXT,
                real_name TEXT,
                player_count INTEGER,
                encounter_count INTEGER,
                total_count INTEGER
            );

            CREATE TABLE encounter_sets (
                code TEXT PRIMARY KEY,
                pack_code TEXT,
                cycle_code TEXT,
                name TEXT,
                real_name TEXT,
                card_count INTEGER
            );

            CREATE TABLE campaigns (
                code TEXT PRIMARY KEY,
                kind TEXT,
                cycle_code TEXT,
                variant_of_code TEXT,
                name TEXT,
                real_name TEXT,
                data_json TEXT
            );

            CREATE TABLE cards (
                code TEXT PRIMARY KEY,
                id TEXT,
                partition TEXT NOT NULL,
                is_encounter INTEGER NOT NULL,
                cycle_code TEXT,
                pack_code TEXT,
                encounter_code TEXT,
                encounter_position INTEGER,
                position INTEGER,
                quantity INTEGER,
                faction_code TEXT,
                faction2_code TEXT,
                faction3_code TEXT,
                type_code TEXT,
                subtype_code TEXT,
                name TEXT,
                real_name TEXT,
                subname TEXT,
                real_subname TEXT,
                back_name TEXT,
                real_back_name TEXT,
                traits TEXT,
                real_traits TEXT,
                slot TEXT,
                real_slot TEXT,
                cost INTEGER,
                xp INTEGER,
                deck_limit INTEGER,
                skill_willpower INTEGER,
                skill_intellect INTEGER,
                skill_combat INTEGER,
                skill_agility INTEGER,
                skill_wild INTEGER,
                health INTEGER,
                health_per_investigator INTEGER,
                sanity INTEGER,
                enemy_fight INTEGER,
                enemy_fight_per_investigator INTEGER,
                enemy_evade INTEGER,
                enemy_evade_per_investigator INTEGER,
                enemy_damage INTEGER,
                enemy_horror INTEGER,
                shroud INTEGER,
                shroud_per_investigator INTEGER,
                clues INTEGER,
                clues_fixed INTEGER,
                doom INTEGER,
                doom_per_investigator INTEGER,
                stage INTEGER,
                victory INTEGER,
                vengeance INTEGER,
                is_unique INTEGER,
                double_sided INTEGER,
                permanent INTEGER,
                exceptional INTEGER,
                myriad INTEGER,
                exile INTEGER,
                is_core_investigator INTEGER,
                duplicate_of_code TEXT,
                alternate_of_code TEXT,
                alt_art_investigator INTEGER,
                back_link_id TEXT,
                text TEXT,
                real_text TEXT,
                back_text TEXT,
                real_back_text TEXT,
                customization_text TEXT,
                real_customization_text TEXT,
                text_md_tpl TEXT,
                back_text_md_tpl TEXT,
                customization_text_md_tpl TEXT,
                text_en_md TEXT,
                back_text_en_md TEXT,
                flavor TEXT,
                real_flavor TEXT,
                back_flavor TEXT,
                real_back_flavor TEXT,
                illustrator TEXT,
                keywords_json TEXT,
                action_designators_json TEXT,
                trigger_designators_json TEXT,
                deck_requirements_json TEXT,
                deck_options_json TEXT,
                restrictions_json TEXT,
                customization_options_json TEXT,
                image_front TEXT,
                image_back TEXT,
                image_landscape INTEGER,
                image_portrait TEXT,
                image_portrait_wide TEXT,
                doc_path TEXT,
                raw_json TEXT
            );

            CREATE TABLE card_keywords (
                card_code TEXT NOT NULL,
                keyword_slug TEXT NOT NULL,
                PRIMARY KEY (card_code, keyword_slug)
            );

            CREATE TABLE keywords (
                slug TEXT PRIMARY KEY,
                category TEXT,
                name_zh TEXT,
                name_en TEXT,
                aliases_zh_json TEXT,
                introduced_in TEXT,
                summary_zh TEXT,
                rules_zh TEXT,
                season2_notes TEXT,
                pitfalls_zh TEXT,
                related_keywords_json TEXT,
                related_rules_json TEXT,
                sources_json TEXT,
                player_count INTEGER,
                encounter_count INTEGER
            );

            CREATE TABLE rules (
                order_num INTEGER PRIMARY KEY,
                id TEXT NOT NULL,
                slug TEXT UNIQUE NOT NULL,
                level INTEGER,
                section TEXT,
                letter TEXT,
                parent_section TEXT,
                title_en TEXT,
                title_zh TEXT,
                summary_zh TEXT,
                body_md_zh TEXT,
                season2_notes TEXT,
                related_keywords_json TEXT,
                sources_json TEXT,
                doc_path TEXT,
                legacy_rr_md TEXT,
                legacy_faq_md TEXT,
                grimoire_json TEXT
            );

            CREATE TABLE taboo_sets (
                id INTEGER PRIMARY KEY,
                name TEXT UNIQUE NOT NULL,
                date TEXT,
                card_count INTEGER
            );

            CREATE TABLE taboo_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                taboo_set_id INTEGER NOT NULL,
                taboo_version TEXT NOT NULL,
                card_code TEXT NOT NULL,
                kind TEXT,
                base_xp INTEGER,
                taboo_xp INTEGER,
                effective_xp INTEGER,
                deck_limit INTEGER,
                exceptional INTEGER,
                taboo_text_change TEXT,
                real_taboo_text_change TEXT,
                text TEXT,
                real_text TEXT,
                text_md_tpl TEXT
            );

            CREATE INDEX idx_cards_pack ON cards(pack_code);
            CREATE INDEX idx_cards_cycle ON cards(cycle_code);
            CREATE INDEX idx_cards_faction ON cards(faction_code);
            CREATE INDEX idx_cards_type ON cards(type_code);
            CREATE INDEX idx_cards_enc ON cards(encounter_code);
            CREATE INDEX idx_cards_partition ON cards(partition);
            CREATE INDEX idx_card_kw_slug ON card_keywords(keyword_slug);
            CREATE INDEX idx_rules_id ON rules(id);
            CREATE INDEX idx_rules_letter ON rules(letter);
            CREATE INDEX idx_taboo_ver_code ON taboo_entries(taboo_version, card_code);
            CREATE INDEX idx_taboo_code ON taboo_entries(card_code);

            CREATE VIRTUAL TABLE cards_fts USING fts5(
                code, name, real_name, subname, real_subname,
                traits, real_traits, text, real_text,
                back_text, real_back_text, keywords
            );
            CREATE VIRTUAL TABLE keywords_fts USING fts5(
                slug, name_zh, name_en, aliases_zh, summary_zh, rules_zh, season2_notes, pitfalls_zh
            );
            CREATE VIRTUAL TABLE rules_fts USING fts5(
                id, slug, title_zh, title_en, summary_zh, body_md_zh, season2_notes
            );
            """
        )

        cur.executemany(
            "INSERT INTO cycles VALUES (?,?,?,?,?,?,?)",
            [
                (
                    c["code"],
                    c.get("position"),
                    c.get("name"),
                    c.get("real_name"),
                    c.get("player_count", 0),
                    c.get("encounter_count", 0),
                    c.get("total_count", 0),
                )
                for c in cycles
            ],
        )

        cur.executemany(
            "INSERT INTO packs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
                (
                    p["code"],
                    p.get("cycle_code"),
                    p.get("position"),
                    p.get("type"),
                    p.get("chapter"),
                    p.get("date_release"),
                    p.get("size"),
                    p.get("reprint_type"),
                    p.get("name"),
                    p.get("real_name"),
                    p.get("player_count", 0),
                    p.get("encounter_count", 0),
                    p.get("total_count", 0),
                )
                for p in packs
            ],
        )

        cur.executemany(
            "INSERT INTO encounter_sets VALUES (?,?,?,?,?,?)",
            [
                (
                    e["code"],
                    e.get("pack_code"),
                    e.get("cycle_code"),
                    e.get("name"),
                    e.get("real_name"),
                    e.get("card_count", 0),
                )
                for e in encounter_sets
            ],
        )

        camp_rows = []
        for c in campaigns_data.get("campaigns", []):
            camp_rows.append(
                (
                    c.get("id") or c.get("key"),
                    "campaign",
                    c.get("cycle"),
                    c.get("variant_of_code"),
                    c.get("name"),
                    c.get("english"),
                    json.dumps(c, ensure_ascii=False),
                )
            )
        for s in campaigns_data.get("side_stories", []):
            camp_rows.append(
                (
                    s.get("id") or s.get("key"),
                    "side_story",
                    "side_stories",
                    None,
                    s.get("name"),
                    s.get("english"),
                    json.dumps(s, ensure_ascii=False),
                )
            )
        cur.executemany("INSERT OR REPLACE INTO campaigns VALUES (?,?,?,?,?,?,?)", camp_rows)

        card_rows = []
        card_fts_rows = []
        card_kw_rows = []
        for c in cards:
            kws = c.get("keywords") or []
            card_rows.append(
                (
                    c["code"],
                    c.get("id"),
                    c["partition"],
                    1 if c["is_encounter"] else 0,
                    c.get("cycle_code"),
                    c.get("pack_code"),
                    c.get("encounter_code"),
                    c.get("encounter_position"),
                    c.get("position"),
                    c.get("quantity"),
                    c.get("faction_code"),
                    c.get("faction2_code"),
                    c.get("faction3_code"),
                    c.get("type_code"),
                    c.get("subtype_code"),
                    c.get("name"),
                    c.get("real_name"),
                    c.get("subname"),
                    c.get("real_subname"),
                    c.get("back_name"),
                    c.get("real_back_name"),
                    c.get("traits"),
                    c.get("real_traits"),
                    c.get("slot"),
                    c.get("real_slot"),
                    c.get("cost"),
                    c.get("xp"),
                    c.get("deck_limit"),
                    c.get("skill_willpower"),
                    c.get("skill_intellect"),
                    c.get("skill_combat"),
                    c.get("skill_agility"),
                    c.get("skill_wild"),
                    c.get("health"),
                    1 if c.get("health_per_investigator") else 0,
                    c.get("sanity"),
                    c.get("enemy_fight"),
                    1 if c.get("enemy_fight_per_investigator") else 0,
                    c.get("enemy_evade"),
                    1 if c.get("enemy_evade_per_investigator") else 0,
                    c.get("enemy_damage"),
                    c.get("enemy_horror"),
                    c.get("shroud"),
                    1 if c.get("shroud_per_investigator") else 0,
                    c.get("clues"),
                    1 if c.get("clues_fixed") else 0,
                    c.get("doom"),
                    1 if c.get("doom_per_investigator") else 0,
                    c.get("stage"),
                    c.get("victory"),
                    c.get("vengeance"),
                    1 if c.get("is_unique") else 0,
                    1 if c.get("double_sided") else 0,
                    1 if c.get("permanent") else 0,
                    1 if c.get("exceptional") else 0,
                    1 if c.get("myriad") else 0,
                    1 if c.get("exile") else 0,
                    1 if c.get("is_core_investigator") else 0,
                    c.get("duplicate_of_code"),
                    c.get("alternate_of_code"),
                    1 if c.get("alt_art_investigator") else 0,
                    c.get("back_link_id"),
                    c.get("text"),
                    c.get("real_text"),
                    c.get("back_text"),
                    c.get("real_back_text"),
                    c.get("customization_text"),
                    c.get("real_customization_text"),
                    c.get("text_md_tpl"),
                    c.get("back_text_md_tpl"),
                    c.get("customization_text_md_tpl"),
                    c.get("text_en_md"),
                    c.get("back_text_en_md"),
                    c.get("flavor"),
                    c.get("real_flavor"),
                    c.get("back_flavor"),
                    c.get("real_back_flavor"),
                    c.get("illustrator"),
                    json.dumps(kws, ensure_ascii=False),
                    json.dumps(c.get("action_designators") or [], ensure_ascii=False),
                    json.dumps(c.get("trigger_designators") or [], ensure_ascii=False),
                    json.dumps(c.get("deck_requirements"), ensure_ascii=False)
                    if c.get("deck_requirements") is not None
                    else None,
                    json.dumps(c.get("deck_options"), ensure_ascii=False)
                    if c.get("deck_options") is not None
                    else None,
                    json.dumps(c.get("restrictions"), ensure_ascii=False)
                    if c.get("restrictions") is not None
                    else None,
                    json.dumps(c.get("customization_options"), ensure_ascii=False)
                    if c.get("customization_options") is not None
                    else None,
                    c.get("image_front"),
                    c.get("image_back"),
                    1 if c.get("image_landscape") else 0,
                    c.get("image_portrait"),
                    c.get("image_portrait_wide"),
                    c.get("doc_path"),
                    json.dumps(c, ensure_ascii=False),
                )
            )
            card_fts_rows.append(
                (
                    c["code"],
                    c.get("name") or "",
                    c.get("real_name") or "",
                    c.get("subname") or "",
                    c.get("real_subname") or "",
                    c.get("traits") or "",
                    c.get("real_traits") or "",
                    strip_placeholders_plain(c.get("text_md_tpl") or ""),
                    c.get("real_text") or "",
                    strip_placeholders_plain(c.get("back_text_md_tpl") or ""),
                    c.get("real_back_text") or "",
                    " ".join(kws),
                )
            )
            for slug in kws:
                card_kw_rows.append((c["code"], slug))

        cur.executemany(
            f"INSERT INTO cards VALUES ({','.join(['?'] * len(card_rows[0]))})",
            card_rows,
        )
        cur.executemany(
            "INSERT INTO cards_fts VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            card_fts_rows,
        )
        cur.executemany("INSERT INTO card_keywords VALUES (?,?)", card_kw_rows)

        kw_rows = []
        kw_fts_rows = []
        for kw in keywords_spec.get("keywords", []):
            aliases = kw.get("aliases_zh") or []
            kw_rows.append(
                (
                    kw["slug"],
                    kw.get("category"),
                    kw.get("name_zh"),
                    kw.get("name_en"),
                    json.dumps(aliases, ensure_ascii=False),
                    kw.get("introduced_in"),
                    kw.get("summary_zh"),
                    kw.get("rules_zh"),
                    kw.get("season2_notes"),
                    kw.get("pitfalls_zh"),
                    json.dumps(kw.get("related_keywords") or [], ensure_ascii=False),
                    json.dumps(kw.get("related_rules") or [], ensure_ascii=False),
                    json.dumps(kw.get("sources") or [], ensure_ascii=False),
                    kw.get("player_count", 0),
                    kw.get("encounter_count", 0),
                )
            )
            kw_fts_rows.append(
                (
                    kw["slug"],
                    kw.get("name_zh") or "",
                    kw.get("name_en") or "",
                    " ".join(aliases),
                    kw.get("summary_zh") or "",
                    kw.get("rules_zh") or "",
                    kw.get("season2_notes") or "",
                    kw.get("pitfalls_zh") or "",
                )
            )
        cur.executemany("INSERT INTO keywords VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", kw_rows)
        cur.executemany("INSERT INTO keywords_fts VALUES (?,?,?,?,?,?,?,?)", kw_fts_rows)

        rule_rows = []
        rule_fts_rows = []
        for r in rules:
            rule_rows.append(
                (
                    int(r["order"]),
                    r["id"],
                    r["slug"],
                    r.get("level"),
                    r.get("section"),
                    r.get("letter"),
                    r.get("parent_section"),
                    r.get("title_en"),
                    r.get("title_zh"),
                    r.get("summary_zh"),
                    r.get("body_md_zh"),
                    r.get("season2_notes"),
                    json.dumps(r.get("related_keywords") or [], ensure_ascii=False),
                    json.dumps(r.get("sources") or [], ensure_ascii=False),
                    r.get("doc_path"),
                    r.get("legacy_rr_md") or None,
                    r.get("legacy_faq_md") or None,
                    json.dumps(r.get("grimoire") or [], ensure_ascii=False),
                )
            )
            rule_fts_rows.append(
                (
                    r["id"],
                    r["slug"],
                    r.get("title_zh") or "",
                    r.get("title_en") or "",
                    r.get("summary_zh") or "",
                    strip_placeholders_plain(r.get("body_md_zh") or ""),
                    " ".join(
                        x for x in (r.get("season2_notes"), r.get("legacy_rr_md"), r.get("legacy_faq_md")) if x
                    ),
                )
            )
        cur.executemany("INSERT INTO rules VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rule_rows)
        cur.executemany("INSERT INTO rules_fts VALUES (?,?,?,?,?,?,?)", rule_fts_rows)

        cur.executemany(
            "INSERT INTO taboo_sets VALUES (?,?,?,?)",
            [
                (s["id"], s["name"], s.get("date"), s.get("card_count"))
                for s in taboo_data["versions"]
            ],
        )
        cur.executemany(
            "INSERT INTO taboo_entries (taboo_set_id, taboo_version, card_code, kind, base_xp, taboo_xp, effective_xp, deck_limit, exceptional, taboo_text_change, real_taboo_text_change, text, real_text, text_md_tpl) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
                (
                    e["taboo_set_id"],
                    e["taboo_version"],
                    e["code"],
                    e["kind"],
                    e.get("xp"),
                    e.get("taboo_xp"),
                    e.get("effective_xp"),
                    e.get("deck_limit"),
                    1 if e.get("exceptional") else 0,
                    e.get("taboo_text_change"),
                    e.get("real_taboo_text_change"),
                    e.get("text"),
                    e.get("real_text"),
                    e.get("text_md_tpl"),
                )
                for e in taboo_data["entries"]
            ],
        )
        # Per-card FAQ (data/card_faq.json, kept by tools/card_faq.py; not from the client).
        card_faq.write_sqlite(conn)
        conn.commit()
    finally:
        conn.close()


def _render_card_markdown_block(
    card: dict[str, Any],
    *,
    source_md_path: Path,
    kw_by_slug: dict[str, dict[str, Any]],
    pack_by_code: dict[str, dict[str, Any]],
    enc_set_by_code: dict[str, dict[str, Any]],
    taboo_by_code: dict[str, list[dict[str, Any]]],
    investigator_doc_by_code: dict[str, Path],
    is_encounter: bool,
) -> list[str]:
    """Render one card entry block cleanly (zero raw HTML outside <details>/<summary>/<a>)."""
    code = card["code"]
    name_zh = card.get("name") or card.get("real_name") or code
    name_en = card.get("real_name") or ""
    subname_zh = card.get("subname") or ""
    subname_en = card.get("real_subname") or ""
    uniq_mark = "✦ " if card.get("is_unique") else ""

    lines: list[str] = [f'<a id="card-{code}"></a>']
    sub_disp = f" —— {subname_zh}" if subname_zh else ""
    en_disp = f" (*{name_en}*" + (f": {subname_en}" if subname_en else "") + ")" if name_en else ""
    lines.append(f"### `{code}` · {uniq_mark}{name_zh}{sub_disp}{en_disp}")
    lines.append("")

    pack = pack_by_code.get(card.get("pack_code", ""), {})
    pack_lbl = f"{pack.get('name') or pack.get('real_name') or card.get('pack_code')} (`{card.get('pack_code')}`)"
    type_lbl = TYPE_ZH.get(card.get("type_code", ""), card.get("type_code", ""))
    faction_lbl = FACTION_ZH.get(card.get("faction_code", ""), card.get("faction_code", ""))
    if card.get("faction2_code"):
        faction_lbl += f" / {FACTION_ZH.get(card['faction2_code'], card['faction2_code'])}"
    if card.get("faction3_code"):
        faction_lbl += f" / {FACTION_ZH.get(card['faction3_code'], card['faction3_code'])}"

    meta_parts = [f"**类型**：{type_lbl}", f"**职阶**：{faction_lbl}", f"**扩充包**：{pack_lbl}"]
    if card.get("subtype_code"):
        meta_parts.append(f"**子类型**：{SUBTYPE_ZH.get(card['subtype_code'], card['subtype_code'])}")
    if card.get("encounter_code"):
        eset = enc_set_by_code.get(card["encounter_code"], {})
        es_lbl = eset.get("name") or eset.get("real_name") or card["encounter_code"]
        meta_parts.append(f"**遭遇组**：{es_lbl} (`{card['encounter_code']}`)")
    if card.get("traits"):
        meta_parts.append(f"**特性**：{card['traits']}" + (f" (*{card['real_traits']}*)" if card.get("real_traits") else ""))
    lines.append("- " + " ｜ ".join(meta_parts))

    # Numeric stats line
    stat_parts: list[str] = []
    if not is_encounter:
        if card.get("cost") is not None:
            stat_parts.append(f"**费用**：{card['cost']}")
        if card.get("xp") is not None:
            stat_parts.append(f"**经验值**：{card['xp']} XP")
        if card.get("slot"):
            stat_parts.append(f"**槽位**：{card['slot']}")
        if card.get("deck_limit") is not None:
            stat_parts.append(f"**构筑上限**：{card['deck_limit']}")
        if card.get("type_code") == "investigator":
            stat_parts.append(
                f"**属性**：意志 {card.get('skill_willpower','-')} / 智力 {card.get('skill_intellect','-')} / "
                f"战力 {card.get('skill_combat','-')} / 敏捷 {card.get('skill_agility','-')}"
            )
            stat_parts.append(f"**生命/神智**：{card.get('health','-')} / {card.get('sanity','-')}")
            if code in investigator_doc_by_code:
                inv_rel = rel_link(source_md_path, investigator_doc_by_code[code])
                stat_parts.append(f"[→ 调查员档案页]({inv_rel})")
        else:
            icons_str = format_skill_icons(card)
            if icons_str != "-":
                stat_parts.append(f"**投入图标**：{icons_str}")
            if card.get("health") is not None or card.get("sanity") is not None:
                h_val = "-" if card.get("health") is None else card["health"]
                s_val = "-" if card.get("sanity") is None else card["sanity"]
                stat_parts.append(f"**生命/神智**：{h_val} / {s_val}")
    else:
        tc = card.get("type_code")
        if tc in ("enemy", "enemy_location"):
            f_val = "-" if card.get("enemy_fight") is None else card["enemy_fight"]
            h_val = "-" if card.get("health") is None else card["health"]
            e_val = "-" if card.get("enemy_evade") is None else card["enemy_evade"]
            f_str = f"{f_val}{'`[每位调查员]`' if card.get('enemy_fight_per_investigator') else ''}"
            h_str = f"{h_val}{'`[每位调查员]`' if card.get('health_per_investigator') else ''}"
            e_str = f"{e_val}{'`[每位调查员]`' if card.get('enemy_evade_per_investigator') else ''}"
            stat_parts.append(f"**战/血/躲**：{f_str} / {h_str} / {e_str}")
            dmg_val = "-" if card.get("enemy_damage") is None else card["enemy_damage"]
            hor_val = "-" if card.get("enemy_horror") is None else card["enemy_horror"]
            stat_parts.append(f"**伤害/恐惧**：{dmg_val} / {hor_val}")
        if tc in ("location", "enemy_location"):
            sh_val = "-" if card.get("shroud") is None else card["shroud"]
            s_str = f"{sh_val}{'`[每位调查员]`' if card.get('shroud_per_investigator') else ''}"
            if card.get("clues") is not None:
                c_str = f"{card['clues']}{'' if card.get('clues_fixed') else '`[每位调查员]`'}"
            else:
                c_str = "-"
            stat_parts.append(f"**隐藏值/线索**：{s_str} / {c_str}")
        if tc in ("act", "agenda"):
            if card.get("stage") is not None:
                stat_parts.append(f"**序号**：第 {card['stage']} 幕")
            if card.get("clues") is not None:
                stat_parts.append(
                    f"**推进线索**：{card['clues']}{'' if card.get('clues_fixed') else '`[每位调查员]`'}"
                )
            if card.get("doom") is not None:
                stat_parts.append(
                    f"**毁灭阈值**：{card['doom']}{'`[每位调查员]`' if card.get('doom_per_investigator') else ''}"
                )
        if card.get("victory") is not None:
            stat_parts.append(f"**胜利点**：{card['victory']}")
        if card.get("vengeance") is not None:
            stat_parts.append(f"**复仇点**：{card['vengeance']}")
        if code in investigator_doc_by_code:
            inv_rel = rel_link(source_md_path, investigator_doc_by_code[code])
            stat_parts.append(f"[→ 调查员档案页]({inv_rel})")

    if stat_parts:
        lines.append("- " + " ｜ ".join(stat_parts))

    # Keywords links
    kws = [k for k in (card.get("keywords") or []) if k in kw_by_slug]
    if kws:
        kw_links = []
        for slug in kws:
            kw_obj = kw_by_slug[slug]
            kw_rel = rel_link(source_md_path, DOCS_DIR / "keywords" / f"{slug}.md")
            kw_links.append(f"[**{kw_obj['name_zh']}**]({kw_rel})")
        lines.append(f"- **关键词与标识**：{' · '.join(kw_links)}")

    if card.get("duplicate_of_code"):
        lines.append(f"- **重印自**：`{card['duplicate_of_code']}`")
    if card.get("alternate_of_code"):
        lines.append(f"- **平行/异画原版**：`{card['alternate_of_code']}`")
    if card.get("back_link_id"):
        lines.append(f"- **双面关联卡**：`{card['back_link_id']}`")

    img_front = card.get("image_front")
    img_back = card.get("image_back")
    if img_front:
        safe_alt = md_alt(name_zh)
        front_rel = rel_link(source_md_path, LIB_ROOT / img_front)
        lbl = "🖼️ 卡图预览（正面 / 背面）" if img_back else "🖼️ 卡图预览（正面）"
        if is_encounter:
            lbl = f"⚠️ {lbl}（含剧透）"
        lines.append("")
        lines.append("<details>")
        lines.append(f"<summary>{lbl}</summary>")
        lines.append("")
        lines.append(f"![{safe_alt} 正面]({front_rel})")
        if img_back:
            back_rel = rel_link(source_md_path, LIB_ROOT / img_back)
            lines.append("")
            lines.append(f"![{safe_alt} 背面]({back_rel})")
        lines.append("")
        lines.append("</details>")

    # Card text (with Markdown keyword markup)
    if card.get("text_md_tpl"):
        lines.append("")
        if card.get("text_is_fallback_en"):
            lines.append("> *注：该新扩展卡牌尚无官方中文文本，以下展示英文原版规则文本并已标记关键词。*")
            lines.append("")
        lines.append(render_keyword_links(card["text_md_tpl"], source_md_path, DOCS_DIR))

    if card.get("back_text_md_tpl"):
        back_title = card.get("back_name") or card.get("real_back_name") or "背面"
        lines.append("")
        lines.append(f"**背面（{back_title}）**：")
        lines.append("")
        lines.append(render_keyword_links(card["back_text_md_tpl"], source_md_path, DOCS_DIR))

    if card.get("customization_text_md_tpl"):
        lines.append("")
        lines.append("**定制选项 (Customization)**：")
        lines.append("")
        lines.append(
            render_keyword_links(card["customization_text_md_tpl"], source_md_path, DOCS_DIR)
        )

    # Taboo history note
    t_hist = taboo_by_code.get(code)
    if t_hist:
        latest = t_hist[-1]
        taboo_rel = rel_link(source_md_path, DOCS_DIR / "taboo" / f"v{latest['taboo_version']}.md")
        ver_list = ", ".join(f"[v{t['taboo_version']}]({rel_link(source_md_path, DOCS_DIR / 'taboo' / ('v' + t['taboo_version'] + '.md'))})" for t in t_hist)
        lines.append("")
        lines.append(f"- **禁限表记录**：{ver_list}（最新：`v{latest['taboo_version']}` · [{latest['kind']}]({taboo_rel})）")

    # Cleaned flavor
    flavor_zh = format_doc_icons(clean_html_to_markdown(card.get("flavor") or ""))
    if flavor_zh:
        lines.append("")
        q_lines = [f"> {ln}" if ln.strip() else ">" for ln in flavor_zh.split("\n")]
        lines.extend(q_lines)

    # English original inside <details> (strictly cleaned HTML & icon typos!)
    en_blocks: list[str] = []
    if card.get("text_en_md"):
        en_blocks.append(format_en_doc_icons(card["text_en_md"]))
    if card.get("back_text_en_md"):
        en_blocks.append(f"**Back ({card.get('real_back_name') or 'Reverse'}):**\n\n{format_en_doc_icons(card['back_text_en_md'])}")
    if card.get("customization_text_en_md"):
        en_blocks.append(f"**Customization:**\n\n{format_en_doc_icons(card['customization_text_en_md'])}")
    en_flav = format_en_doc_icons(clean_html_to_markdown(card.get("real_flavor") or "", en_plain=True))
    if en_flav:
        en_blocks.append("*" + en_flav.replace("\n", " ") + "*")
    if en_blocks:
        lines.append("")
        lines.append("<details>")
        lines.append("<summary>英文原文 (English Original)</summary>")
        lines.append("")
        lines.append("\n\n".join(en_blocks))
        lines.append("")
        lines.append("</details>")

    lines.append("")
    lines.append("---")
    lines.append("")
    return lines


def generate_docs(
    *,
    cycles: list[dict[str, Any]],
    packs: list[dict[str, Any]],
    encounter_sets: list[dict[str, Any]],
    cards: list[dict[str, Any]],
    keywords_data: dict[str, Any],
    rules: list[dict[str, Any]],
    rule_targets: dict[str, Path],
    rule_anchors: dict[str, str],
    children_by_host_slug: dict[str, list[dict[str, Any]]],
    taboo_data: dict[str, Any],
) -> None:
    """Generate all Markdown encyclopedia pages under docs/."""
    if DOCS_DIR.exists():
        shutil.rmtree(DOCS_DIR)
    DOCS_DIR.mkdir(parents=True, exist_ok=True)

    card_by_code = {c["code"]: c for c in cards}
    cycle_by_code = {c["code"]: c for c in cycles}
    pack_by_code = {p["code"]: p for p in packs}
    enc_set_by_code = {e["code"]: e for e in encounter_sets}
    kw_by_slug = {k["slug"]: k for k in keywords_data["keywords"]}
    taboo_by_code: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for te in taboo_data["entries"]:
        taboo_by_code[te["code"]].append(te)

    # Pre-compute investigator page paths for all 111 investigators
    investigators = [c for c in cards if c.get("type_code") == "investigator"]
    investigators.sort(key=lambda c: c["code"])
    inv_doc_by_code: dict[str, Path] = {}
    for inv in investigators:
        inv_slug = slugify_ascii(inv.get("real_name") or inv["code"], fallback="investigator")
        inv_doc_by_code[inv["code"]] = DOCS_DIR / "investigators" / f"{inv['code']}-{inv_slug}.md"

    # Pre-compute canonical card doc Path + #anchor for all 6,047 cards
    card_target_by_code: dict[str, tuple[Path, str]] = {}
    for c in cards:
        if c["is_encounter"]:
            p = DOCS_DIR / "cards" / "encounter" / c["cycle_code"] / f"{c['encounter_code']}.md"
        else:
            p = DOCS_DIR / "cards" / "player" / c["cycle_code"] / f"{c['pack_code']}.md"
        card_target_by_code[c["code"]] = (p, f"card-{c['code']}")

    # ------------------------------------------------------------------
    # 1. docs/keywords/README.md + docs/keywords/<slug>.md
    # ------------------------------------------------------------------
    kw_readme_path = DOCS_DIR / "keywords" / "README.md"
    kw_readme: list[str] = [
        "# 关键词与标识百科 (Keywords & Designators)",
        "",
        f"共收录 **{len(keywords_data['keywords'])}** 个官方核心关键词、构筑关键词、循环扩展关键词、第二季新关键词与行动/触发标识。",
        "",
        "> 提示：每个关键词页面的**遭遇/剧本卡牌**列表默认折叠在 `<details>` 剧透保护区域内。",
        "",
        f"- [← 返回图书馆首页]({rel_link(kw_readme_path, LIB_ROOT / 'README.md')})",
        "",
    ]

    for cat in keywords_data.get("categories", []):
        cat_kws = [k for k in keywords_data["keywords"] if k.get("category") == cat["id"]]
        if not cat_kws:
            continue
        kw_readme.append(f"## {cat['name_zh']} ({cat['name_en']})")
        kw_readme.append("")
        kw_readme.append("| 中文名称 | English | 历代/繁中译名 | 玩家卡 | 遭遇卡 | 简介 |")
        kw_readme.append("| --- | --- | --- | ---: | ---: | --- |")
        for k in cat_kws:
            aliases = " / ".join(k.get("aliases_zh") or [])
            kw_link = f"[**{k['name_zh']}**]({k['slug']}.md)"
            kw_readme.append(
                f"| {kw_link} | {md_cell(k['name_en'])} | {md_cell(aliases)} | "
                f"{k['player_count']} | {k['encounter_count']} | {md_cell(k.get('summary_zh'))} |"
            )
        kw_readme.append("")
    write_text_utf8(kw_readme_path, "\n".join(kw_readme))

    cat_zh_map = {c["id"]: f"{c['name_zh']} ({c['name_en']})" for c in keywords_data.get("categories", [])}
    for kw in keywords_data["keywords"]:
        slug = kw["slug"]
        kw_path = DOCS_DIR / "keywords" / f"{slug}.md"
        lines: list[str] = [
            f"# {kw['name_zh']} · {kw['name_en']}",
            "",
            f"[← 返回关键词百科](README.md) ｜ [图书馆首页]({rel_link(kw_path, LIB_ROOT / 'README.md')})",
            "",
            f"- **分类**：{cat_zh_map.get(kw.get('category',''), kw.get('category',''))}",
            f"- **简繁与历代译名**：{' / '.join(kw.get('aliases_zh') or [kw['name_zh']])}",
        ]
        if kw.get("introduced_in"):
            lines.append(f"- **首次登场**：{kw['introduced_in']}")
        if kw.get("sources"):
            lines.append(f"- **参考来源**：`{', '.join(kw['sources'])}`")
        lines.append("")

        if kw.get("summary_zh"):
            lines.append(f"> {kw['summary_zh']}")
            lines.append("")

        lines.append("## 权威规则说明")
        lines.append("")
        lines.append(
            render_rule_and_keyword_links(
                kw.get("rules_zh") or "",
                kw_path,
                DOCS_DIR,
                rule_targets,
                rule_anchors,
                format_icons=True,
            )
        )
        lines.append("")

        if kw.get("season2_notes"):
            lines.append("## 第二季 / FAQ 补充说明")
            lines.append("")
            lines.append(
                render_rule_and_keyword_links(
                    kw["season2_notes"],
                    kw_path,
                    DOCS_DIR,
                    rule_targets,
                    rule_anchors,
                    format_icons=True,
                )
            )
            lines.append("")

        if kw.get("pitfalls_zh"):
            lines.append("## 常见结算误区与提示")
            lines.append("")
            lines.append(
                render_rule_and_keyword_links(
                    kw["pitfalls_zh"],
                    kw_path,
                    DOCS_DIR,
                    rule_targets,
                    rule_anchors,
                    format_icons=True,
                )
            )
            lines.append("")

        # Related keywords & rules (verified against valid targets!)
        rel_kws = [rk for rk in (kw.get("related_keywords") or []) if rk in kw_by_slug and rk != slug]
        rel_rules = []
        for rr in kw.get("related_rules") or []:
            if rr in rule_targets:
                rel_rules.append(rr)
            else:
                for cand in rule_targets:
                    if cand.lower() == str(rr).lower():
                        rel_rules.append(cand)
                        break

        if rel_kws or rel_rules:
            lines.append("## 相关词条与规则")
            lines.append("")
            if rel_kws:
                rk_links = [
                    f"[**{kw_by_slug[rk]['name_zh']}**]({rk}.md)" for rk in rel_kws
                ]
                lines.append(f"- **关联关键词**：{' · '.join(rk_links)}")
            if rel_rules:
                rr_links = [
                    f"[{rr}]({rel_link(kw_path, rule_targets[rr], rule_anchors.get(rr, ''))})"
                    for rr in rel_rules
                ]
                lines.append(f"- **关联规则条目**：{' · '.join(rr_links)}")
            lines.append("")

        p_codes = kw.get("player_codes") or []
        e_codes = kw.get("encounter_codes") or []
        lines.append(f"## 玩家卡牌列表 ({len(p_codes)} 张)")
        lines.append("")
        if p_codes:
            lines.append("| 编号 | 卡牌名称 | 英文名 | 职阶 | 类型 | XP | 扩充包 |")
            lines.append("| --- | --- | --- | --- | --- | --- | --- |")
            for code in p_codes:
                c = card_by_code[code]
                target_file, anchor = card_target_by_code[code]
                href = rel_link(kw_path, target_file, anchor)
                pack = pack_by_code.get(c["pack_code"], {})
                p_name = pack.get("name") or pack.get("real_name") or c["pack_code"]
                xp_s = f"{c['xp']} XP" if c.get("xp") is not None else "-"
                lines.append(
                    f"| `{code}` | [{md_cell(c.get('name') or c.get('real_name'))}]({href}) | "
                    f"{md_cell(c.get('real_name'))} | {md_cell(c.get('faction_code'))} | "
                    f"{md_cell(c.get('type_code'))} | {xp_s} | {md_cell(p_name)} |"
                )
        else:
            lines.append("*暂无带有该关键词的玩家卡牌。*")
        lines.append("")

        lines.append(f"## 遭遇 / 剧本卡牌列表 ({len(e_codes)} 张 · 剧透折叠)")
        lines.append("")
        if e_codes:
            lines.append("<details>")
            lines.append(f"<summary>⚠️ 剧透折叠：点击展开 {len(e_codes)} 张遭遇 / 剧本卡牌</summary>")
            lines.append("")
            lines.append("| 编号 | 卡牌名称 | 英文名 | 类型 | 遭遇组 | 扩充包 |")
            lines.append("| --- | --- | --- | --- | --- | --- |")
            for code in e_codes:
                c = card_by_code[code]
                target_file, anchor = card_target_by_code[code]
                href = rel_link(kw_path, target_file, anchor)
                eset = enc_set_by_code.get(c.get("encounter_code", ""), {})
                es_name = eset.get("name") or eset.get("real_name") or c.get("encounter_code") or "-"
                pack = pack_by_code.get(c["pack_code"], {})
                p_name = pack.get("name") or pack.get("real_name") or c["pack_code"]
                lines.append(
                    f"| `{code}` | [{md_cell(c.get('name') or c.get('real_name'))}]({href}) | "
                    f"{md_cell(c.get('real_name'))} | {md_cell(c.get('type_code'))} | "
                    f"{md_cell(es_name)} | {md_cell(p_name)} |"
                )
            lines.append("")
            lines.append("</details>")
        else:
            lines.append("*暂无带有该关键词的遭遇或剧本卡牌。*")
        lines.append("")
        write_text_utf8(kw_path, "\n".join(lines))

    # ------------------------------------------------------------------
    # 2. docs/rules/** (README, glossary-index, per-entry, appendices/)
    # ------------------------------------------------------------------
    rules_dir = DOCS_DIR / "rules"
    rules_readme_path = rules_dir / "README.md"
    glossary_index_path = rules_dir / "glossary-index.md"

    intro_entries = [r for r in rules if r["section"] == "intro"]
    glossary_entries = [r for r in rules if r["section"] == "glossary"]
    appendix_entries = [r for r in rules if r["section"] == "appendix"]

    # Group glossary level-2 entries by letter
    letters_seen: list[str] = []
    glossary_by_letter: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in glossary_entries:
        if r.get("level") == 2:
            ltr = r.get("letter") or "#"
            if ltr not in glossary_by_letter:
                letters_seen.append(ltr)
            glossary_by_letter[ltr].append(r)

    # docs/rules/README.md
    r_readme: list[str] = [
        "# 规则参考手册 (Rules Reference)",
        "",
        f"完整收录 ArkhamDB Rules Reference 全部 **{len(rules)}** 条官方条目（导论 + A–Z 词汇表 + 附录 I–IV），并附 FAQ v2.5 与第二季补充说明。",
        "",
        f"- [← 返回图书馆首页]({rel_link(rules_readme_path, LIB_ROOT / 'README.md')})",
        "- [📖 词汇表 A–Z 完整目录 (Glossary Index)](glossary-index.md)",
        "",
        "## 一、导论 (Introduction)",
        "",
    ]
    for r in intro_entries:
        target = LIB_ROOT / r["doc_path"].split("#", 1)[0]
        r_readme.append(
            f"- [{r['title_zh']}]({rel_link(rules_readme_path, target, r['doc_anchor'])}) — *{r['title_en']}*"
        )
    r_readme.extend(["", "## 二、词汇表字母快速跳转 (Glossary A–Z)", ""])
    r_readme.append(
        " · ".join(f"[{ltr}](glossary-index.md#letter-{ltr.lower() if ltr.isalpha() else 'sym'})" for ltr in letters_seen)
    )
    r_readme.extend(["", "## 三、四大附录 (Appendices I–IV)", ""])
    for r in appendix_entries:
        if int(r.get("level", 2)) <= 2:
            target = LIB_ROOT / r["doc_path"].split("#", 1)[0]
            indent = "  " if int(r.get("level", 2)) == 2 else ""
            r_readme.append(
                f"{indent}- [{r['title_zh']}]({rel_link(rules_readme_path, target, r['doc_anchor'])}) — *{r['title_en']}*"
            )
    r_readme.append("")
    write_text_utf8(rules_readme_path, "\n".join(r_readme))

    # docs/rules/glossary-index.md
    g_lines: list[str] = [
        '<a id="Glossary"></a>',
        "# 规则词汇表总目 (Glossary A–Z)",
        "",
        f"[← 返回规则参考首页](README.md) ｜ [图书馆首页]({rel_link(glossary_index_path, LIB_ROOT / 'README.md')})",
        "",
        " · ".join(f"[{ltr}](#letter-{ltr.lower() if ltr.isalpha() else 'sym'})" for ltr in letters_seen),
        "",
    ]
    current_host_slug = ""
    for r in glossary_entries:
        if r.get("level") == 1:
            g_lines.append(
                render_rule_and_keyword_links(
                    r.get("body_md_zh") or "",
                    glossary_index_path,
                    DOCS_DIR,
                    rule_targets,
                    rule_anchors,
                )
            )
            g_lines.append("")
            break

    for ltr in letters_seen:
        anc = f"letter-{ltr.lower() if ltr.isalpha() else 'sym'}"
        g_lines.append(f'<a id="{anc}"></a>')
        g_lines.append(f"## {ltr}")
        g_lines.append("")
        for r in glossary_by_letter[ltr]:
            target_file = LIB_ROOT / r["doc_path"].split("#", 1)[0]
            href = rel_link(glossary_index_path, target_file, r["doc_anchor"])
            g_lines.append(f"- [**{r['title_zh']}**]({href}) (*{r['title_en']}*) — {r.get('summary_zh','')}")
            for sub in children_by_host_slug.get(r["slug"], []):
                sub_href = rel_link(glossary_index_path, target_file, sub["doc_anchor"])
                g_lines.append(f"  - [{sub['title_zh']}]({sub_href}) (*{sub['title_en']}*)")
        g_lines.append("")
    write_text_utf8(glossary_index_path, "\n".join(g_lines))

    # Individual rule pages (intro + glossary level-2 + appendix level-1/2)
    def _kw_slug_filter(raw_kws: list[str]) -> list[str]:
        mapped: list[str] = []
        for rk in raw_kws:
            if rk == "action" and "activate" in kw_by_slug and "action" not in kw_by_slug:
                rk = "activate"
            if rk in kw_by_slug and rk not in mapped:
                mapped.append(rk)
        return mapped

    for r in rules:
        # Skip Glossary level-1 (handled by glossary-index.md) and level-3/4 (embedded in host page)
        if r["section"] == "glossary" and int(r["level"]) == 1:
            continue
        if int(r.get("level", 2)) >= 3:
            continue

        page_path = LIB_ROOT / r["doc_path"].split("#", 1)[0]
        p_lines: list[str] = [
            f'<a id="{r["id"]}"></a>',
            f'<a id="{r["slug"]}"></a>',
            f"# {r['title_zh']}",
            "",
            f"*{r['title_en']}* · `#{r['id']}` (条目 #{r['order']})",
            "",
            f"[← 返回规则参考]({rel_link(page_path, rules_readme_path)}) ｜ [词汇表 A–Z]({rel_link(page_path, glossary_index_path)}) ｜ [图书馆首页]({rel_link(page_path, LIB_ROOT / 'README.md')})",
            "",
        ]
        if r.get("summary_zh"):
            p_lines.append(f"> {r['summary_zh']}")
            p_lines.append("")

        if r.get("body_md_zh"):
            p_lines.append(
                render_rule_and_keyword_links(
                    r["body_md_zh"],
                    page_path,
                    DOCS_DIR,
                    rule_targets,
                    rule_anchors,
                )
            )
            p_lines.append("")

        p_lines.extend(
            grimoire_doc_lines(
                r, lambda t: render_rule_and_keyword_links(t, page_path, DOCS_DIR, rule_targets, rule_anchors)
            )
        )

        if r.get("season2_notes"):
            p_lines.append("## 补充说明")
            p_lines.append("")
            p_lines.append(
                render_rule_and_keyword_links(
                    r["season2_notes"],
                    page_path,
                    DOCS_DIR,
                    rule_targets,
                    rule_anchors,
                )
            )
            p_lines.append("")

        r_kws = _kw_slug_filter(r.get("related_keywords") or [])
        if r_kws:
            links = [
                f"[**{kw_by_slug[rk]['name_zh']}**]({rel_link(page_path, DOCS_DIR / 'keywords' / f'{rk}.md')})"
                for rk in r_kws
            ]
            p_lines.append(f"**关联关键词**：{' · '.join(links)}")
            p_lines.append("")

        # If this is a level-1 Appendix page, link to its level-2 appendix subpages
        if r["section"] == "appendix" and int(r["level"]) == 1:
            sub_l2 = [
                sub
                for sub in appendix_entries
                if int(sub.get("level", 2)) == 2 and sub.get("parent_section") == r["title_en"]
            ]
            if sub_l2:
                p_lines.append("## 本附录章节")
                p_lines.append("")
                for sub in sub_l2:
                    sub_path = LIB_ROOT / sub["doc_path"].split("#", 1)[0]
                    p_lines.append(
                        f"- [{sub['title_zh']}]({rel_link(page_path, sub_path, sub['doc_anchor'])}) — {sub.get('summary_zh','')}"
                    )
                p_lines.append("")

        # Embedded level 3/4 sub-entries belonging to this host page
        subs = children_by_host_slug.get(r["slug"], [])
        if subs:
            p_lines.append("---")
            p_lines.append("")
            for sub in subs:
                p_lines.append(f'<a id="{sub["id"]}"></a>')
                p_lines.append(f'<a id="{sub["slug"]}"></a>')
                p_lines.append(f"## {sub['title_zh']}")
                p_lines.append("")
                p_lines.append(f"*{sub['title_en']}* · `#{sub['id']}` (条目 #{sub['order']})")
                p_lines.append("")
                if sub.get("summary_zh"):
                    p_lines.append(f"> {sub['summary_zh']}")
                    p_lines.append("")
                if sub.get("body_md_zh"):
                    p_lines.append(
                        render_rule_and_keyword_links(
                            sub["body_md_zh"],
                            page_path,
                            DOCS_DIR,
                            rule_targets,
                            rule_anchors,
                        )
                    )
                    p_lines.append("")
                p_lines.extend(
                    grimoire_doc_lines(
                        sub,
                        lambda t: render_rule_and_keyword_links(t, page_path, DOCS_DIR, rule_targets, rule_anchors),
                    )
                )
                if sub.get("season2_notes"):
                    p_lines.append(
                        "**补充说明**："
                        + render_rule_and_keyword_links(
                            sub["season2_notes"],
                            page_path,
                            DOCS_DIR,
                            rule_targets,
                            rule_anchors,
                        )
                    )
                    p_lines.append("")
                s_kws = _kw_slug_filter(sub.get("related_keywords") or [])
                if s_kws:
                    s_links = [
                        f"[**{kw_by_slug[rk]['name_zh']}**]({rel_link(page_path, DOCS_DIR / 'keywords' / f'{rk}.md')})"
                        for rk in s_kws
                    ]
                    p_lines.append(f"**关联关键词**：{' · '.join(s_links)}")
                    p_lines.append("")

        write_text_utf8(page_path, "\n".join(p_lines))

    # ------------------------------------------------------------------
    # 3. docs/investigators/README.md + 111 investigator files
    # ------------------------------------------------------------------
    inv_readme_path = DOCS_DIR / "investigators" / "README.md"
    core_invs = [c for c in investigators if c.get("is_core_investigator")]
    variant_invs = [
        c for c in investigators if not c.get("is_core_investigator") and not c.get("is_encounter")
    ]
    enc_invs = [c for c in investigators if c.get("is_encounter")]

    inv_readme: list[str] = [
        "# 调查员档案库 (Investigators)",
        "",
        f"共收录 **{len(investigators)}** 张官方调查员卡牌（核心调查员 **{len(core_invs)}** 位 + 平行/异画/重印 **{len(variant_invs)}** 张 + 剧本特殊调查员 **{len(enc_invs)}** 张）。",
        "",
        f"- [← 返回图书馆首页]({rel_link(inv_readme_path, LIB_ROOT / 'README.md')})",
        "",
        f"## 核心调查员 ({len(core_invs)} 位)",
        "",
        "| 编号 | 中文名 | 英文名 | 职阶 | 意志/智力/战力/敏捷 | 生命/神智 | 扩充包 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for inv in core_invs:
        href = rel_link(inv_readme_path, inv_doc_by_code[inv["code"]])
        pack = pack_by_code.get(inv["pack_code"], {})
        p_name = pack.get("name") or pack.get("real_name") or inv["pack_code"]
        stats = f"{inv.get('skill_willpower','-')}/{inv.get('skill_intellect','-')}/{inv.get('skill_combat','-')}/{inv.get('skill_agility','-')}"
        hs = f"{inv.get('health','-')}/{inv.get('sanity','-')}"
        inv_readme.append(
            f"| `{inv['code']}` | [**{md_cell(inv.get('name'))}**]({href}) | {md_cell(inv.get('real_name'))} | "
            f"{md_cell(FACTION_ZH.get(inv.get('faction_code',''), inv.get('faction_code','')))} | {stats} | {hs} | {md_cell(p_name)} |"
        )
    inv_readme.extend(["", f"## 平行 / 异画 / 重印调查员 ({len(variant_invs)} 张)", ""])
    inv_readme.extend([
        "| 编号 | 中文名 | 英文名 | 职阶 | 说明 | 扩充包 |",
        "| --- | --- | --- | --- | --- | --- |",
    ])
    for inv in variant_invs:
        href = rel_link(inv_readme_path, inv_doc_by_code[inv["code"]])
        pack = pack_by_code.get(inv["pack_code"], {})
        p_name = pack.get("name") or pack.get("real_name") or inv["pack_code"]
        tag = "平行调查员" if inv.get("alternate_of_code") else ("新版重印" if inv.get("duplicate_of_code") else "异画/特殊形态")
        inv_readme.append(
            f"| `{inv['code']}` | [**{md_cell(inv.get('name'))}**]({href}) | {md_cell(inv.get('real_name'))} | "
            f"{md_cell(inv.get('faction_code'))} | {tag} | {md_cell(p_name)} |"
        )
    inv_readme.extend(["", f"## 剧本特殊调查员 ({len(enc_invs)} 张 · 剧透折叠)", "", "<details>", f"<summary>⚠️ 剧透折叠：点击查看 {len(enc_invs)} 张剧本特殊调查员</summary>", ""])
    inv_readme.extend([
        "| 编号 | 中文名 | 英文名 | 扩充包 | 遭遇组 |",
        "| --- | --- | --- | --- | --- |",
    ])
    for inv in enc_invs:
        href = rel_link(inv_readme_path, inv_doc_by_code[inv["code"]])
        pack = pack_by_code.get(inv["pack_code"], {})
        p_name = pack.get("name") or pack.get("real_name") or inv["pack_code"]
        eset = enc_set_by_code.get(inv.get("encounter_code", ""), {})
        es_name = eset.get("name") or eset.get("real_name") or inv.get("encounter_code") or "-"
        inv_readme.append(
            f"| `{inv['code']}` | [**{md_cell(inv.get('name'))}**]({href}) | {md_cell(inv.get('real_name'))} | {md_cell(p_name)} | {md_cell(es_name)} |"
        )
    inv_readme.extend(["", "</details>", ""])
    write_text_utf8(inv_readme_path, "\n".join(inv_readme))

    # Build investigator -> signature card codes lookup
    inv_sigs: dict[str, list[str]] = {}
    for inv in investigators:
        sigs: list[str] = []
        req_cards = (inv.get("deck_requirements") or {}).get("card")
        if isinstance(req_cards, dict):
            for k, v in req_cards.items():
                if k in card_by_code and k not in sigs:
                    sigs.append(k)
                if isinstance(v, dict):
                    for sub_c in v.keys():
                        if sub_c in card_by_code and sub_c not in sigs:
                            sigs.append(sub_c)
        inv_sigs[inv["code"]] = sigs
    for c in cards:
        rest_inv = (c.get("restrictions") or {}).get("investigator")
        if isinstance(rest_inv, dict):
            for inv_code in rest_inv:
                if inv_code in inv_sigs and c["code"] not in inv_sigs[inv_code]:
                    inv_sigs[inv_code].append(c["code"])

    for inv in investigators:
        code = inv["code"]
        inv_path = inv_doc_by_code[code]
        pack = pack_by_code.get(inv["pack_code"], {})
        cyc = cycle_by_code.get(inv["cycle_code"], {})
        card_file, card_anchor = card_target_by_code[code]

        lines = [
            f"# {inv.get('name') or inv.get('real_name')} ({inv.get('real_name') or code})",
            "",
            f"[← 返回调查员库](README.md) ｜ [在图鉴页中定位]({rel_link(inv_path, card_file, card_anchor)}) ｜ [图书馆首页]({rel_link(inv_path, LIB_ROOT / 'README.md')})",
            "",
        ]
        if inv.get("is_encounter"):
            lines.append("> **⚠️ 剧透提示**：本卡牌属于剧本/遭遇组特殊调查员卡。")
            lines.append("")

        inv_alt = md_alt(inv.get("name") or inv.get("real_name") or code)
        if inv.get("image_front") or inv.get("image_back"):
            lines.append("## 卡图 (Card Art)")
            lines.append("")
            if inv.get("image_front"):
                lines.append(f"![{inv_alt} 正面卡图]({rel_link(inv_path, LIB_ROOT / inv['image_front'])})")
                lines.append("")
            if inv.get("image_back"):
                lines.append(f"![{inv_alt} 背面卡图]({rel_link(inv_path, LIB_ROOT / inv['image_back'])})")
                lines.append("")
        if inv.get("image_portrait_wide") or inv.get("image_portrait"):
            lines.append("<details>")
            lines.append("<summary>🖼️ 立绘素材 (Portrait Art)</summary>")
            lines.append("")
            if inv.get("image_portrait_wide"):
                lines.append(f"![{inv_alt} 横幅立绘]({rel_link(inv_path, LIB_ROOT / inv['image_portrait_wide'])})")
                lines.append("")
            if inv.get("image_portrait"):
                lines.append(f"![{inv_alt} 头像立绘]({rel_link(inv_path, LIB_ROOT / inv['image_portrait'])})")
                lines.append("")
            lines.append("</details>")
            lines.append("")

        lines.extend([
            "## 基本档案",
            "",
            "| 项目 | 内容 |",
            "| --- | --- |",
            f"| 卡牌编号 | `{code}` |",
            f"| 副标题 | {md_cell(inv.get('subname'))} ({md_cell(inv.get('real_subname'))}) |",
            f"| 职阶 | {md_cell(FACTION_ZH.get(inv.get('faction_code',''), inv.get('faction_code','')))} |",
            f"| 特性 | {md_cell(inv.get('traits'))} ({md_cell(inv.get('real_traits'))}) |",
            f"| 所属循环 / 扩充包 | {md_cell(cyc.get('name') or cyc.get('real_name'))} / {md_cell(pack.get('name') or pack.get('real_name'))} (`{inv['pack_code']}`) |",
            f"| 技能面板 | `意志` {inv.get('skill_willpower','-')} ｜ `智力` {inv.get('skill_intellect','-')} ｜ `战力` {inv.get('skill_combat','-')} ｜ `敏捷` {inv.get('skill_agility','-')} |",
            f"| 生命 / 神智 | {inv.get('health','-')} / {inv.get('sanity','-')} |",
            "",
            "## 正面能力与旧印效果",
            "",
            render_keyword_links(inv.get("text_md_tpl") or "", inv_path, DOCS_DIR) or "*（无）*",
            "",
        ])

        if inv.get("back_text_md_tpl"):
            lines.append("## 背面：牌库构筑需求与选项")
            lines.append("")
            lines.append(render_keyword_links(inv["back_text_md_tpl"], inv_path, DOCS_DIR))
            lines.append("")
            opt_lines = format_deck_options_md(inv)
            if opt_lines:
                lines.extend(opt_lines)
                lines.append("")

        # Linked signature cards & weaknesses
        sig_codes = inv_sigs.get(code, [])
        lines.append(f"## 专属卡牌与专属弱点 ({len(sig_codes)} 张)")
        lines.append("")
        if sig_codes:
            for sc in sig_codes:
                sc_card = card_by_code[sc]
                sc_file, sc_anchor = card_target_by_code[sc]
                sc_href = rel_link(inv_path, sc_file, sc_anchor)
                lines.append(
                    f"### `{sc}` · [{sc_card.get('name') or sc_card.get('real_name')}]({sc_href}) (*{sc_card.get('real_name','')}*)"
                )
                lines.append("")
                if sc_card.get("traits"):
                    lines.append(f"- **类型/特性**：{TYPE_ZH.get(sc_card['type_code'], sc_card['type_code'])} · {sc_card['traits']}")
                if sc_card.get("text_md_tpl"):
                    lines.append("")
                    lines.append(render_keyword_links(sc_card["text_md_tpl"], inv_path, DOCS_DIR))
                if sc_card.get("image_front"):
                    sc_alt = md_alt(sc_card.get("name") or sc_card.get("real_name") or sc)
                    lines.append("")
                    lines.append("<details>")
                    lines.append("<summary>🖼️ 查看专属卡图</summary>")
                    lines.append("")
                    lines.append(f"![{sc_alt} 正面]({rel_link(inv_path, LIB_ROOT / sc_card['image_front'])})")
                    if sc_card.get("image_back"):
                        lines.append("")
                        lines.append(f"![{sc_alt} 背面]({rel_link(inv_path, LIB_ROOT / sc_card['image_back'])})")
                    lines.append("")
                    lines.append("</details>")
                lines.append("")
        else:
            lines.append("*无绑定专属卡牌。*")
            lines.append("")

        # Taboo history
        t_hist = taboo_by_code.get(code)
        if t_hist:
            lines.append("## 禁限表变动记录")
            lines.append("")
            for te in t_hist:
                t_href = rel_link(inv_path, DOCS_DIR / "taboo" / f"v{te['taboo_version']}.md")
                note_raw = te.get("taboo_text_change") or te.get("real_taboo_text_change") or ""
                note_fmt = format_doc_icons(note_raw) if note_raw else ""
                lines.append(f"- [v{te['taboo_version']}]({t_href}) (`{te['kind']}`): {note_fmt}")
            lines.append("")

        flav_zh = format_doc_icons(clean_html_to_markdown(inv.get("flavor") or ""))
        back_flav_zh = format_doc_icons(clean_html_to_markdown(inv.get("back_flavor") or ""))
        if flav_zh or back_flav_zh:
            lines.append("## 背景故事")
            lines.append("")
            if flav_zh:
                lines.extend([f"> {ln}" if ln.strip() else ">" for ln in flav_zh.split("\n")])
                lines.append("")
            if back_flav_zh:
                lines.extend([f"> {ln}" if ln.strip() else ">" for ln in back_flav_zh.split("\n")])
                lines.append("")

        lines.append("<details>")
        lines.append("<summary>英文原文 (English Original)</summary>")
        lines.append("")
        if inv.get("text_en_md"):
            lines.append(format_en_doc_icons(inv["text_en_md"]))
            lines.append("")
        if inv.get("back_text_en_md"):
            lines.append(f"**Back:**\n\n{format_en_doc_icons(inv['back_text_en_md'])}")
            lines.append("")
        lines.append("</details>")
        lines.append("")
        write_text_utf8(inv_path, "\n".join(lines))

    # ------------------------------------------------------------------
    # 4. docs/cards/player/**
    # ------------------------------------------------------------------
    player_cards = [c for c in cards if not c["is_encounter"]]
    player_readme_path = DOCS_DIR / "cards" / "player" / "README.md"
    p_by_cycle_pack: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for c in player_cards:
        p_by_cycle_pack[c["cycle_code"]][c["pack_code"]].append(c)

    pr_lines: list[str] = [
        "# 玩家卡牌图鉴 (Player Cards)",
        "",
        f"共收录 **{len(player_cards)}** 张官方玩家卡牌（含调查员、支援、事件、技能、专属卡与弱点），按循环与扩充包归档。",
        "",
        f"- [← 返回图书馆首页]({rel_link(player_readme_path, LIB_ROOT / 'README.md')})",
        "",
    ]

    for cyc in sorted(cycles, key=lambda x: x.get("position") or 999):
        cc = cyc["code"]
        if cc not in p_by_cycle_pack:
            continue
        pr_lines.append(f"## {cyc.get('name') or cyc.get('real_name')} (*{cyc.get('real_name','')}*)")
        pr_lines.append("")
        pr_lines.append("| 扩充包 | 英文名 | 版本 | 卡牌数量 |")
        pr_lines.append("| --- | --- | --- | ---: |")
        cyc_packs = sorted(
            p_by_cycle_pack[cc].keys(),
            key=lambda pc: (pack_by_code.get(pc, {}).get("position") or 999, pc),
        )
        for pc in cyc_packs:
            pack = pack_by_code.get(pc, {})
            p_list = sorted(
                p_by_cycle_pack[cc][pc],
                key=lambda x: (x.get("position") or 9999, x["code"]),
            )
            pack_doc = DOCS_DIR / "cards" / "player" / cc / f"{pc}.md"
            href = rel_link(player_readme_path, pack_doc)
            ch_lbl = f"第{pack.get('chapter', 1)}季"
            pr_lines.append(
                f"| [**{md_cell(pack.get('name') or pack.get('real_name') or pc)}**]({href}) | "
                f"{md_cell(pack.get('real_name'))} | {ch_lbl} | {len(p_list)} |"
            )

            # Generate pack page
            pl: list[str] = [
                f"# {pack.get('name') or pack.get('real_name') or pc} · 玩家卡牌 ({len(p_list)} 张)",
                "",
                f"*{pack.get('real_name','')}* · 所属循环：{cyc.get('name') or cyc.get('real_name')} (`{cc}` / `{pc}`)",
                "",
                f"[← 返回玩家卡牌总目]({rel_link(pack_doc, player_readme_path)}) ｜ [图书馆首页]({rel_link(pack_doc, LIB_ROOT / 'README.md')})",
                "",
                "## 本包卡牌目录",
                "",
                "| 编号 | 卡牌名称 | 职阶 | 类型 | XP |",
                "| --- | --- | --- | --- | --- |",
            ]
            for c in p_list:
                xp_s = f"{c['xp']} XP" if c.get("xp") is not None else "-"
                pl.append(
                    f"| `{c['code']}` | [{md_cell(c.get('name') or c.get('real_name'))}](#card-{c['code']}) | "
                    f"{md_cell(c.get('faction_code'))} | {md_cell(c.get('type_code'))} | {xp_s} |"
                )
            pl.extend(["", "---", ""])

            for c in p_list:
                pl.extend(
                    _render_card_markdown_block(
                        c,
                        source_md_path=pack_doc,
                        kw_by_slug=kw_by_slug,
                        pack_by_code=pack_by_code,
                        enc_set_by_code=enc_set_by_code,
                        taboo_by_code=taboo_by_code,
                        investigator_doc_by_code=inv_doc_by_code,
                        is_encounter=False,
                    )
                )
            write_text_utf8(pack_doc, "\n".join(pl))
        pr_lines.append("")
    write_text_utf8(player_readme_path, "\n".join(pr_lines))

    # ------------------------------------------------------------------
    # 5. docs/cards/encounter/**
    # ------------------------------------------------------------------
    enc_cards = [c for c in cards if c["is_encounter"]]
    enc_readme_path = DOCS_DIR / "cards" / "encounter" / "README.md"
    e_by_cycle_set: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for c in enc_cards:
        e_by_cycle_set[c["cycle_code"]][c["encounter_code"]].append(c)

    er_lines: list[str] = [
        "# 遭遇与剧本卡牌图鉴 (Encounter & Scenario Cards)",
        "",
        "> **⚠️ 剧透警告 (Spoiler Warning)**：本目录包含全部 **{:,}** 张官方剧本、场景、密谋、地点、敌人与遭遇卡（含结局分支与反转文本）。首次游玩某剧本前请谨慎查阅！".format(len(enc_cards)),
        "",
        f"- [← 返回图书馆首页]({rel_link(enc_readme_path, LIB_ROOT / 'README.md')})",
        "",
    ]

    for cyc in sorted(cycles, key=lambda x: x.get("position") or 999):
        cc = cyc["code"]
        if cc not in e_by_cycle_set:
            continue
        er_lines.append(f"## {cyc.get('name') or cyc.get('real_name')} (*{cyc.get('real_name','')}*)")
        er_lines.append("")
        er_lines.append("| 遭遇组名称 | 英文名 | 遭遇组代码 | 扩充包 | 卡牌数 |")
        er_lines.append("| --- | --- | --- | --- | ---: |")
        for ec in sorted(e_by_cycle_set[cc].keys()):
            e_list = sorted(
                e_by_cycle_set[cc][ec],
                key=lambda x: (x.get("encounter_position") or 9999, x.get("position") or 9999, x["code"]),
            )
            eset = enc_set_by_code.get(ec, {})
            es_zh = eset.get("name") or eset.get("real_name") or ec
            es_en = eset.get("real_name") or ec
            pack = pack_by_code.get(e_list[0]["pack_code"], {})
            p_zh = pack.get("name") or pack.get("real_name") or e_list[0]["pack_code"]
            enc_doc = DOCS_DIR / "cards" / "encounter" / cc / f"{ec}.md"
            href = rel_link(enc_readme_path, enc_doc)
            er_lines.append(
                f"| [**{md_cell(es_zh)}**]({href}) | {md_cell(es_en)} | `{ec}` | {md_cell(p_zh)} | {len(e_list)} |"
            )

            el: list[str] = [
                f"# {es_zh} · 遭遇组 ({len(e_list)} 张)",
                "",
                f"> **⚠️ 剧透警告**：本页包含 *{es_en}* (`{ec}`) 遭遇组的全部剧本与遭遇卡牌。",
                "",
                f"[← 返回遭遇卡牌总目]({rel_link(enc_doc, enc_readme_path)}) ｜ [图书馆首页]({rel_link(enc_doc, LIB_ROOT / 'README.md')})",
                "",
                "## 卡牌目录",
                "",
                "| 编号 | 卡牌名称 | 类型 | 遭遇组序号 |",
                "| --- | --- | --- | --- |",
            ]
            for c in e_list:
                el.append(
                    f"| `{c['code']}` | [{md_cell(c.get('name') or c.get('real_name'))}](#card-{c['code']}) | "
                    f"{md_cell(c.get('type_code'))} | {c.get('encounter_position') or '-'} |"
                )
            el.extend(["", "---", ""])

            for c in e_list:
                el.extend(
                    _render_card_markdown_block(
                        c,
                        source_md_path=enc_doc,
                        kw_by_slug=kw_by_slug,
                        pack_by_code=pack_by_code,
                        enc_set_by_code=enc_set_by_code,
                        taboo_by_code=taboo_by_code,
                        investigator_doc_by_code=inv_doc_by_code,
                        is_encounter=True,
                    )
                )
            write_text_utf8(enc_doc, "\n".join(el))
        er_lines.append("")
    write_text_utf8(enc_readme_path, "\n".join(er_lines))

    # ------------------------------------------------------------------
    # 6. docs/taboo/README.md + docs/taboo/v<version>.md
    # ------------------------------------------------------------------
    taboo_readme_path = DOCS_DIR / "taboo" / "README.md"
    tr_lines: list[str] = [
        "# 官方禁限表档案 (Taboo Lists)",
        "",
        f"共收录全部 **{len(taboo_data['versions'])}** 个官方禁限表版本（`v1.5` 至 `v2.5`），累计 **{len(taboo_data['entries'])}** 条变动记录。",
        "",
        f"- [← 返回图书馆首页]({rel_link(taboo_readme_path, LIB_ROOT / 'README.md')})",
        "",
        "| 版本 | 发布日期 | 总条目数 | 变异 (Mutated) | 加费 (+XP) | 减费 (-XP) | 禁止 (Forbidden) |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]

    for tset in sorted(taboo_data["sets"], key=lambda s: int(s["id"]), reverse=True):
        ver = tset["name"]
        date_s = str(tset.get("date") or "")[:10] or "-"
        entries = tset["entries"]
        cnt_mut = sum(1 for e in entries if e["kind"] == "mutated")
        cnt_chain = sum(1 for e in entries if e["kind"] == "chained")
        cnt_unchain = sum(1 for e in entries if e["kind"] == "unchained")
        cnt_forb = sum(1 for e in entries if e["kind"] == "forbidden")
        v_doc = DOCS_DIR / "taboo" / f"v{ver}.md"
        tr_lines.append(
            f"| [**v{ver}**](v{ver}.md) | {date_s} | {len(entries)} | {cnt_mut} | {cnt_chain} | {cnt_unchain} | {cnt_forb} |"
        )

        vl: list[str] = [
            f"# 禁限表 v{ver} ({date_s})",
            "",
            f"[← 返回禁限表总目](README.md) ｜ [图书馆首页]({rel_link(v_doc, LIB_ROOT / 'README.md')})",
            "",
            f"共 **{len(entries)}** 条调整：变异 {cnt_mut} · 加费 {cnt_chain} · 减费 {cnt_unchain} · 禁止 {cnt_forb}",
            "",
            "| 编号 | 卡牌名称 | 职阶 | 调整类型 | 经验变化 | 勘误摘要 |",
            "| --- | --- | --- | --- | --- | --- |",
        ]
        for e in entries:
            target_file, anchor = card_target_by_code[e["code"]]
            href = rel_link(v_doc, target_file, anchor)
            if e["kind"] == "forbidden":
                xp_s = "禁止 (0张)"
            elif e.get("taboo_xp") is not None:
                sign = "+" if e["taboo_xp"] > 0 else ""
                xp_s = f"{sign}{e['taboo_xp']} XP ({e.get('xp',0)}→{e.get('effective_xp')})"
            else:
                xp_s = "-"
            note = e.get("taboo_text_change") or e.get("real_taboo_text_change") or "-"
            note_rendered = render_keyword_links(note, v_doc, DOCS_DIR) if "{{" in note else format_doc_icons(note)
            vl.append(
                f"| `{e['code']}` | [{md_cell(e.get('name') or e.get('real_name'))}]({href}) | "
                f"{md_cell(e.get('faction_code'))} | `{e['kind']}` | {xp_s} | {md_cell(note_rendered)} |"
            )

        mutated_items = [e for e in entries if e.get("text_md_tpl") and e["kind"] == "mutated"]
        if mutated_items:
            vl.extend(["", "## 文本勘误详情 (Mutated Text)", ""])
            for e in mutated_items:
                target_file, anchor = card_target_by_code[e["code"]]
                href = rel_link(v_doc, target_file, anchor)
                vl.append(f"### `{e['code']}` · [{e.get('name') or e.get('real_name')}]({href})")
                vl.append("")
                if e.get("taboo_text_change"):
                    vl.append(f"- **变动说明**：{format_doc_icons(e['taboo_text_change'])}")
                    vl.append("")
                vl.append(render_keyword_links(e["text_md_tpl"], v_doc, DOCS_DIR))
                vl.append("")

        write_text_utf8(v_doc, "\n".join(vl))
    tr_lines.append("")
    write_text_utf8(taboo_readme_path, "\n".join(tr_lines))


def build_all(*, skip_art: bool = False, copy_art: bool = False) -> dict[str, Any]:
    """Run the full ETL, card art export, keyword annotation, SQLite build, and docs generation."""
    for p in (
        SOURCE_CARDS_PATH,
        SOURCE_META_PATH,
        SOURCE_CAMPAIGNS_PATH,
        KEYWORDS_SPEC_PATH,
        RULES_PART_1_PATH,
        RULES_PART_2_PATH,
    ):
        if not p.exists():
            raise FileNotFoundError(f"Missing required input file: {p}")

    raw_cards_doc = read_json_sig(SOURCE_CARDS_PATH)
    all_raw = raw_cards_doc["data"]["all_card"] if isinstance(raw_cards_doc, dict) else raw_cards_doc
    raw_base = [c for c in all_raw if c.get("taboo_set_id") is None]
    raw_taboo = [c for c in all_raw if c.get("taboo_set_id") is not None]

    if len(raw_base) != 6047:
        raise RuntimeError(f"Expected 6047 official base cards, got {len(raw_base)}")
    if len(raw_taboo) != 559:
        raise RuntimeError(f"Expected 559 taboo records, got {len(raw_taboo)}")
    if any(":" in str(c.get("code", "")) for c in raw_base + raw_taboo):
        raise RuntimeError("Homebrew card codes detected in official slice!")

    meta = read_json_sig(SOURCE_META_PATH)["data"]
    campaigns_cat = read_json_sig(SOURCE_CAMPAIGNS_PATH)
    _tips = read_json_sig(SOURCE_TIPS_PATH) if SOURCE_TIPS_PATH.exists() else {}
    keywords_spec = read_json_sig(KEYWORDS_SPEC_PATH)
    rules_part1 = read_json_sig(RULES_PART_1_PATH)
    rules_part2 = read_json_sig(RULES_PART_2_PATH)

    cycles_by_code = {c["code"]: dict(c) for c in meta["cycle"]}
    packs_by_code = {p["code"]: dict(p) for p in meta["pack"]}
    enc_sets_by_code = {e["code"]: dict(e) for e in meta["card_encounter_set"]}

    annotator = KeywordAnnotator(keywords_spec)

    # Process all 6,047 base cards
    processed_cards: list[dict[str, Any]] = []
    kw_player_codes: dict[str, list[str]] = defaultdict(list)
    kw_enc_codes: dict[str, list[str]] = defaultdict(list)

    for raw in raw_base:
        code = str(raw["code"])
        pack = packs_by_code[raw["pack_code"]]
        cycle_code = pack["cycle_code"]
        cycle = cycles_by_code[cycle_code]
        enc_code = raw.get("encounter_code")
        is_enc = bool(enc_code)
        partition = "encounter" if is_enc else "player"
        eset = enc_sets_by_code.get(enc_code) if enc_code else None

        if is_enc:
            doc_path = f"docs/cards/encounter/{cycle_code}/{enc_code}.md#card-{code}"
        else:
            doc_path = f"docs/cards/player/{cycle_code}/{raw['pack_code']}.md#card-{code}"

        ann = annotator.process_card(raw)
        is_core_inv = bool(
            raw.get("type_code") == "investigator"
            and not is_enc
            and not raw.get("duplicate_of_code")
            and not raw.get("alternate_of_code")
        )

        card_obj: dict[str, Any] = {
            "code": code,
            "id": str(raw.get("id") or code),
            "partition": partition,
            "is_encounter": is_enc,
            "cycle_code": cycle_code,
            "cycle_name_zh": cycle.get("name") or cycle.get("real_name"),
            "cycle_name_en": cycle.get("real_name"),
            "pack_code": raw["pack_code"],
            "pack_name_zh": pack.get("name") or pack.get("real_name"),
            "pack_name_en": pack.get("real_name"),
            "chapter": pack.get("chapter", 1),
            "position": raw.get("position"),
            "quantity": raw.get("quantity"),
            "encounter_code": enc_code,
            "encounter_name_zh": (eset.get("name") or eset.get("real_name")) if eset else None,
            "encounter_name_en": eset.get("real_name") if eset else None,
            "encounter_position": raw.get("encounter_position"),
            "faction_code": raw.get("faction_code"),
            "faction2_code": raw.get("faction2_code"),
            "faction3_code": raw.get("faction3_code"),
            "type_code": raw.get("type_code"),
            "back_type": raw.get("back_type"),
            "subtype_code": raw.get("subtype_code"),
            "name": raw.get("name") or raw.get("real_name"),
            "real_name": raw.get("real_name"),
            "subname": raw.get("subname"),
            "real_subname": raw.get("real_subname"),
            "back_name": raw.get("back_name"),
            "real_back_name": raw.get("real_back_name"),
            "back_subname": raw.get("back_subname"),
            "real_back_subname": raw.get("real_back_subname"),
            "traits": raw.get("traits"),
            "real_traits": raw.get("real_traits"),
            "back_traits": raw.get("back_traits"),
            "real_back_traits": raw.get("real_back_traits"),
            "traits_list_zh": split_traits(raw.get("traits")),
            "traits_list_en": split_traits(raw.get("real_traits")),
            "slot": raw.get("slot"),
            "real_slot": raw.get("real_slot"),
            "cost": raw.get("cost"),
            "xp": raw.get("xp"),
            "deck_limit": raw.get("deck_limit"),
            "stage": raw.get("stage"),
            "shroud": raw.get("shroud"),
            "shroud_per_investigator": bool(raw.get("shroud_per_investigator")),
            "clues": raw.get("clues"),
            "clues_fixed": bool(raw.get("clues_fixed")),
            "doom": raw.get("doom"),
            "doom_per_investigator": bool(raw.get("doom_per_investigator")),
            "enemy_fight": raw.get("enemy_fight"),
            "enemy_fight_per_investigator": bool(raw.get("enemy_fight_per_investigator")),
            "enemy_evade": raw.get("enemy_evade"),
            "enemy_evade_per_investigator": bool(raw.get("enemy_evade_per_investigator")),
            "enemy_damage": raw.get("enemy_damage"),
            "enemy_horror": raw.get("enemy_horror"),
            "health": raw.get("health"),
            "health_per_investigator": bool(raw.get("health_per_investigator")),
            "sanity": raw.get("sanity"),
            "skill_willpower": raw.get("skill_willpower"),
            "skill_intellect": raw.get("skill_intellect"),
            "skill_combat": raw.get("skill_combat"),
            "skill_agility": raw.get("skill_agility"),
            "skill_wild": raw.get("skill_wild"),
            "victory": raw.get("victory"),
            "vengeance": raw.get("vengeance"),
            "is_unique": bool(raw.get("is_unique")),
            "double_sided": bool(raw.get("double_sided")),
            "hidden": bool(raw.get("hidden")),
            "permanent": bool(raw.get("permanent")),
            "exceptional": bool(raw.get("exceptional")),
            "exile": bool(raw.get("exile")),
            "myriad": bool(raw.get("myriad")),
            "starts_in_hand": bool(raw.get("starts_in_hand")),
            "starts_in_play": bool(raw.get("starts_in_play")),
            "sticky_mulligan": bool(raw.get("sticky_mulligan")),
            "is_core_investigator": is_core_inv,
            "alt_art_investigator": bool(raw.get("alt_art_investigator")),
            "alternate_of_code": raw.get("alternate_of_code"),
            "duplicate_of_code": raw.get("duplicate_of_code"),
            "reprint_of": raw.get("reprint_of"),
            "back_link_id": raw.get("back_link_id"),
            "errata_date": raw.get("errata_date"),
            "illustrator": raw.get("illustrator"),
            "back_illustrator": raw.get("back_illustrator"),
            "deck_options": raw.get("deck_options"),
            "deck_requirements": raw.get("deck_requirements"),
            "side_deck_options": raw.get("side_deck_options"),
            "side_deck_requirements": raw.get("side_deck_requirements"),
            "restrictions": raw.get("restrictions"),
            "customization_options": raw.get("customization_options"),
            "text": raw.get("text"),
            "real_text": raw.get("real_text"),
            "back_text": raw.get("back_text"),
            "real_back_text": raw.get("real_back_text"),
            "customization_text": raw.get("customization_text"),
            "real_customization_text": raw.get("real_customization_text"),
            "flavor": raw.get("flavor"),
            "real_flavor": raw.get("real_flavor"),
            "back_flavor": raw.get("back_flavor"),
            "real_back_flavor": raw.get("real_back_flavor"),
            "doc_path": doc_path,
            **ann,
        }
        processed_cards.append(card_obj)

        for slug in card_obj["keywords"]:
            if is_enc:
                kw_enc_codes[slug].append(code)
            else:
                kw_player_codes[slug].append(code)

    processed_cards.sort(key=lambda c: c["code"])
    base_by_code = {c["code"]: c for c in processed_cards}

    from build_card_art import CARD_IMAGES_JSON, build_card_art  # noqa: E402

    if skip_art and CARD_IMAGES_JSON.exists():
        card_images = json.loads(CARD_IMAGES_JSON.read_text(encoding="utf-8"))
    else:
        card_images = build_card_art(processed_cards, copy_mode=copy_art)

    img_by_code = card_images.get("cards", {})
    for c in processed_cards:
        im = img_by_code.get(c["code"]) or {}
        c["image_front"] = im.get("front")
        c["image_back"] = im.get("back")
        c["image_landscape"] = bool(im.get("landscape"))
        c["image_portrait"] = im.get("portrait")
        c["image_portrait_wide"] = im.get("portrait_wide")

    player_cards = [c for c in processed_cards if not c["is_encounter"]]
    encounter_cards = [c for c in processed_cards if c["is_encounter"]]
    if len(player_cards) + len(encounter_cards) != 6047:
        raise RuntimeError("Partition sum mismatch")

    # Compute counts for cycles, packs, encounter_sets
    cyc_p_cnt: dict[str, int] = defaultdict(int)
    cyc_e_cnt: dict[str, int] = defaultdict(int)
    pack_p_cnt: dict[str, int] = defaultdict(int)
    pack_e_cnt: dict[str, int] = defaultdict(int)
    eset_cnt: dict[str, int] = defaultdict(int)
    for c in processed_cards:
        if c["is_encounter"]:
            cyc_e_cnt[c["cycle_code"]] += 1
            pack_e_cnt[c["pack_code"]] += 1
            eset_cnt[c["encounter_code"]] += 1
        else:
            cyc_p_cnt[c["cycle_code"]] += 1
            pack_p_cnt[c["pack_code"]] += 1

    cycles_out = []
    for c in sorted(meta["cycle"], key=lambda x: x.get("position") or 999):
        cc = c["code"]
        cycles_out.append(
            {
                **c,
                "name": c.get("name") or c.get("real_name"),
                "player_count": cyc_p_cnt[cc],
                "encounter_count": cyc_e_cnt[cc],
                "total_count": cyc_p_cnt[cc] + cyc_e_cnt[cc],
            }
        )

    packs_out = []
    for p in meta["pack"]:
        pc = p["code"]
        packs_out.append(
            {
                **p,
                "name": p.get("name") or p.get("real_name"),
                "player_count": pack_p_cnt[pc],
                "encounter_count": pack_e_cnt[pc],
                "total_count": pack_p_cnt[pc] + pack_e_cnt[pc],
            }
        )

    esets_out = []
    for e in meta["card_encounter_set"]:
        ec = e["code"]
        p = packs_by_code.get(e.get("pack_code", ""), {})
        esets_out.append(
            {
                **e,
                "name": e.get("name") or e.get("real_name") or ec,
                "cycle_code": p.get("cycle_code"),
                "card_count": eset_cnt[ec],
            }
        )

    # Official campaigns ONLY (exclude fanCampaigns / fanScenarios!)
    meta_camp_map = {c["code"]: c for c in meta.get("campaign", [])}
    official_campaigns = []
    for camp in campaigns_cat.get("campaigns", []):
        if str(camp.get("id", "")).startswith(":"):
            continue
        official_campaigns.append(
            {
                **camp,
                "variant_of_code": meta_camp_map.get(camp.get("id", ""), {}).get("variant_of_code"),
            }
        )
    official_sides = [
        s for s in campaigns_cat.get("sideStories", []) if not str(s.get("id", "")).startswith(":")
    ]
    campaigns_out = {
        "campaigns": official_campaigns,
        "side_stories": official_sides,
        "meta_campaigns": meta.get("campaign", []),
        "meta_scenarios": meta.get("scenario", []),
    }

    # Build taboo data & attach taboo_versions list on cards
    taboo_data = build_taboo_data(raw_taboo, meta["taboo_set"], base_by_code, annotator)
    card_taboo_vers: dict[str, list[str]] = defaultdict(list)
    for te in taboo_data["entries"]:
        if te["taboo_version"] not in card_taboo_vers[te["code"]]:
            card_taboo_vers[te["code"]].append(te["taboo_version"])
    for c in processed_cards:
        c["taboo_versions"] = card_taboo_vers.get(c["code"], [])

    # Enrich keywords.json with card lists & counts
    keywords_enriched = {
        "version": keywords_spec.get("version", "2026.12"),
        "categories": keywords_spec.get("categories", []),
        "keywords": [],
    }
    for kw in keywords_spec.get("keywords", []):
        slug = kw["slug"]
        p_codes = sorted(kw_player_codes.get(slug, []))
        e_codes = sorted(kw_enc_codes.get(slug, []))
        keywords_enriched["keywords"].append(
            {
                **kw,
                "player_count": len(p_codes),
                "encounter_count": len(e_codes),
                "total_count": len(p_codes) + len(e_codes),
                "player_codes": p_codes,
                "encounter_codes": e_codes,
            }
        )

    # Merge & normalize rules reference
    rules_entries, rule_targets, rule_anchors, children_by_host_slug = build_rules_structure(
        rules_part1, rules_part2
    )
    rules_out = {
        "version": "2026.12",
        "count": len(rules_entries),
        "rules_versions": meta.get("rules_versions", []),
        "entries": rules_entries,
    }

    # Write JSON files
    write_json_utf8(DATA_DIR / "cycles.json", {"cycles": cycles_out})
    write_json_utf8(DATA_DIR / "packs.json", {"packs": packs_out})
    write_json_utf8(DATA_DIR / "encounter_sets.json", {"encounter_sets": esets_out})
    write_json_utf8(DATA_DIR / "campaigns.json", campaigns_out)
    write_json_utf8(DATA_DIR / "taboo.json", taboo_data)
    write_json_utf8(DATA_DIR / "keywords.json", keywords_enriched)
    write_json_utf8(DATA_DIR / "rules_reference.json", rules_out)

    # Write partitioned JSONL files per cycle
    for sub in ("player", "encounter"):
        target_dir = DATA_DIR / "cards" / sub
        if target_dir.exists():
            shutil.rmtree(target_dir)
        target_dir.mkdir(parents=True, exist_ok=True)

    p_by_cycle: dict[str, list[dict[str, Any]]] = defaultdict(list)
    e_by_cycle: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in player_cards:
        p_by_cycle[c["cycle_code"]].append(c)
    for c in encounter_cards:
        e_by_cycle[c["cycle_code"]].append(c)

    for cc, rows in sorted(p_by_cycle.items()):
        rows.sort(key=lambda r: (packs_by_code[r["pack_code"]].get("position") or 999, r.get("position") or 9999, r["code"]))
        write_jsonl_utf8(DATA_DIR / "cards" / "player" / f"{cc}.jsonl", rows)
    for cc, rows in sorted(e_by_cycle.items()):
        rows.sort(key=lambda r: (packs_by_code[r["pack_code"]].get("position") or 999, r.get("position") or 9999, r["code"]))
        write_jsonl_utf8(DATA_DIR / "cards" / "encounter" / f"{cc}.jsonl", rows)

    manifest = {
        "version": "2026.12",
        "built_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_root": str(SOURCE_ROOT),
        # What the library was built from: tools/verify_library.py compares the client
        # against these to tell whether a rebuild is due.
        "source_files": source_fingerprint.compute(SOURCE_ROOT),
        "counts": {
            "official_base_cards": len(processed_cards),
            "player_cards": len(player_cards),
            "encounter_cards": len(encounter_cards),
            "investigators_total": sum(1 for c in processed_cards if c.get("type_code") == "investigator"),
            "investigators_core": sum(1 for c in processed_cards if c.get("is_core_investigator")),
            "cycles": len(cycles_out),
            "packs": len(packs_out),
            "encounter_sets": len(esets_out),
            "campaigns": len(official_campaigns),
            "side_stories": len(official_sides),
            "keywords": len(keywords_enriched["keywords"]),
            "rules": len(rules_entries),
            "taboo_versions": len(taboo_data["versions"]),
            "taboo_entries": len(taboo_data["entries"]),
        },
        "partitions": {
            "player_cycles": {k: len(v) for k, v in sorted(p_by_cycle.items())},
            "encounter_cycles": {k: len(v) for k, v in sorted(e_by_cycle.items())},
        },
        "images": card_images.get("summary", {}),
    }
    write_json_utf8(DATA_DIR / "manifest.json", manifest)

    # Write SQLite DB
    write_sqlite_db(
        SQLITE_PATH,
        cycles=cycles_out,
        packs=packs_out,
        encounter_sets=esets_out,
        campaigns_data=campaigns_out,
        cards=processed_cards,
        keywords_spec=keywords_enriched,
        rules=rules_entries,
        taboo_data=taboo_data,
    )

    # Generate full docs/ Markdown encyclopedia
    generate_docs(
        cycles=cycles_out,
        packs=packs_out,
        encounter_sets=esets_out,
        cards=processed_cards,
        keywords_data=keywords_enriched,
        rules=rules_entries,
        rule_targets=rule_targets,
        rule_anchors=rule_anchors,
        children_by_host_slug=children_by_host_slug,
        taboo_data=taboo_data,
    )

    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build ArkhamLibrary data/, arkham_library.sqlite, and docs/ encyclopedia."
    )
    parser.add_argument(
        "--skip-art",
        action="store_true",
        help="Reuse existing data/card_images.json and assets/ instead of re-syncing card art.",
    )
    parser.add_argument(
        "--copy-art",
        action="store_true",
        help="Copy artstore/portrait files instead of creating NTFS hardlinks.",
    )
    args = parser.parse_args(argv)
    manifest = build_all(skip_art=args.skip_art, copy_art=args.copy_art)
    c = manifest["counts"]
    imgs = manifest.get("images", {})
    print(
        f"Build complete: {c['official_base_cards']} official cards "
        f"({c['player_cards']} player + {c['encounter_cards']} encounter), "
        f"{c['investigators_total']} investigators ({c['investigators_core']} core), "
        f"images={imgs.get('front_total', 0)} fronts/{imgs.get('back_total', 0)} backs, "
        f"{c['keywords']} keywords, {c['rules']} rules, "
        f"{c['taboo_entries']} taboo entries across {c['taboo_versions']} versions."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

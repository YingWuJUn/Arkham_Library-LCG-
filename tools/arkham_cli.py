#!/usr/bin/env python3
"""Offline CLI for ArkhamLibrary (Python standard library only).

Queries ``data/arkham_library.sqlite`` and ``data/manifest.json`` with zero
external dependencies or web access. Encounter/scenario cards are hidden by
default unless ``--spoilers`` is specified or an exact card code is queried.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path
from typing import Any

LIB_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = LIB_ROOT / "data"
DB_PATH = DATA_DIR / "arkham_library.sqlite"
MANIFEST_PATH = DATA_DIR / "manifest.json"

KW_PLACEHOLDER_RE = re.compile(r"\{\{KW:([^|}]+)\|([^}]+)\}\}")
RULE_PLACEHOLDER_RE = re.compile(r"\{\{RULE:([^|}]+)(?:\|([^}]+))?\}\}")

FACTION_ALIASES: dict[str, str] = {
    "guardian": "guardian",
    "守护者": "guardian",
    "守卫者": "guardian",
    "蓝": "guardian",
    "蓝色": "guardian",
    "seeker": "seeker",
    "探求者": "seeker",
    "黄": "seeker",
    "黄色": "seeker",
    "rogue": "rogue",
    "流浪者": "rogue",
    "绿": "rogue",
    "绿色": "rogue",
    "mystic": "mystic",
    "潜修者": "mystic",
    "紫": "mystic",
    "紫色": "mystic",
    "survivor": "survivor",
    "求生者": "survivor",
    "红": "survivor",
    "红色": "survivor",
    "neutral": "neutral",
    "中立": "neutral",
    "灰": "neutral",
    "灰色": "neutral",
    "mythos": "mythos",
    "神话": "mythos",
    "神话遭遇": "mythos",
    "遭遇": "mythos",
    "dual": "__dual__",
    "multi": "__dual__",
    "多职阶": "__dual__",
}

TYPE_ALIASES: dict[str, str] = {
    "investigator": "investigator",
    "调查员": "investigator",
    "asset": "asset",
    "支援": "asset",
    "支援卡": "asset",
    "event": "event",
    "事件": "event",
    "事件卡": "event",
    "skill": "skill",
    "技能": "skill",
    "技能卡": "skill",
    "treachery": "treachery",
    "诡计": "treachery",
    "诡计卡": "treachery",
    "enemy": "enemy",
    "敌人": "enemy",
    "敌人卡": "enemy",
    "enemy_location": "enemy_location",
    "敌人/地点": "enemy_location",
    "敌人地点": "enemy_location",
    "location": "location",
    "地点": "location",
    "地点卡": "location",
    "act": "act",
    "场景": "act",
    "场景卡": "act",
    "agenda": "agenda",
    "密谋": "agenda",
    "密谋卡": "agenda",
    "scenario": "scenario",
    "冒险参考": "scenario",
    "剧本参考": "scenario",
    "参考卡": "scenario",
    "story": "story",
    "剧情": "story",
    "故事": "story",
    "key": "key",
    "钥匙": "key",
}

FACTION_ZH: dict[str, str] = {
    "guardian": "守护者",
    "seeker": "探求者",
    "rogue": "流浪者",
    "mystic": "潜修者",
    "survivor": "求生者",
    "neutral": "中立",
    "mythos": "神话遭遇",
}

TYPE_ZH: dict[str, str] = {
    "investigator": "调查员",
    "asset": "支援",
    "event": "事件",
    "skill": "技能",
    "treachery": "诡计",
    "enemy": "敌人",
    "enemy_location": "敌人/地点",
    "location": "地点",
    "act": "场景",
    "agenda": "密谋",
    "scenario": "冒险参考",
    "story": "剧情",
    "key": "钥匙",
}

CATEGORY_ZH: dict[str, str] = {
    "core": "核心关键词",
    "deckbuilding": "牌库构筑关键词",
    "expansion": "扩展与剧本关键词",
    "season2": "第二季关键词",
    "action": "行动标识",
    "trigger": "触发与结构标识",
}

RULE_ID_ALIASES: dict[str, str] = {
    "Evade": "Evade_Action",
    "Per Investigator": "Per_Investigator",
    "Per_Investigator": "Per_Investigator",
}


def ensure_utf8_stdio() -> None:
    """Configure UTF-8 stdout/stderr on Windows so Chinese output never fails."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except OSError:
                pass


def open_db(db_path: Path = DB_PATH) -> sqlite3.Connection:
    if not db_path.exists():
        raise FileNotFoundError(
            f"Database not found: {db_path}. Run `python -X utf8 tools/build_library.py` first."
        )
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def display_width(text: str) -> int:
    """Return terminal display width accounting for wide East Asian characters."""
    w = 0
    for ch in text:
        if unicodedata.east_asian_width(ch) in ("W", "F"):
            w += 2
        elif unicodedata.combining(ch):
            w += 0
        else:
            w += 1
    return w


def truncate_display(text: str, max_width: int) -> str:
    """Truncate text to at most ``max_width`` terminal columns."""
    if max_width <= 0:
        return ""
    if display_width(text) <= max_width:
        return text
    if max_width <= 1:
        return text[:1]
    out: list[str] = []
    cur = 0
    for ch in text:
        cw = 2 if unicodedata.east_asian_width(ch) in ("W", "F") else (0 if unicodedata.combining(ch) else 1)
        if cur + cw + 1 > max_width:
            break
        out.append(ch)
        cur += cw
    return "".join(out) + "…"


def pad_display(text: str, width: int) -> str:
    pad = max(0, width - display_width(text))
    return text + (" " * pad)


def format_table(headers: list[str], rows: list[list[Any]], max_col_width: int = 48) -> str:
    str_rows = [
        [truncate_display(str(v if v is not None else "-").replace("\n", " "), max_col_width) for v in row]
        for row in rows
    ]
    widths = [display_width(h) for h in headers]
    for row in str_rows:
        for i, cell in enumerate(row):
            widths[i] = max(widths[i], display_width(cell))

    lines = [
        "  ".join(pad_display(h, widths[i]) for i, h in enumerate(headers)),
        "  ".join("-" * widths[i] for i in range(len(headers))),
    ]
    for row in str_rows:
        lines.append("  ".join(pad_display(cell, widths[i]) for i, cell in enumerate(row)))
    return "\n".join(lines)


def md_cell(val: Any) -> str:
    if val is None or val == "":
        return "-"
    s = str(val).replace("\r\n", " ").replace("\n", " ").replace("|", "\\|").strip()
    return re.sub(r"\s{2,}", " ", s) or "-"


def format_md_table(headers: list[str], rows: list[list[Any]]) -> str:
    lines = [
        "| " + " | ".join(md_cell(h) for h in headers) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
    ]
    for row in rows:
        lines.append("| " + " | ".join(md_cell(v) for v in row) + " |")
    return "\n".join(lines)


def json_loads_safe(raw: str | None, default: Any = None) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def load_rule_doc_map(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT id, slug, doc_path FROM rules").fetchall()
    mapping: dict[str, str] = {}
    for r in rows:
        dp = r["doc_path"] or ""
        if r["id"] and r["id"] not in mapping:
            mapping[r["id"]] = dp
        if r["slug"] and r["slug"] not in mapping:
            mapping[r["slug"]] = dp
    return mapping


def render_placeholders(
    template: str | None,
    rule_doc_map: dict[str, str] | None = None,
    *,
    plain: bool = False,
) -> str:
    """Resolve ``{{KW:slug|display}}`` and ``{{RULE:id|label}}`` tokens."""
    if not template:
        return ""
    if plain:
        out = KW_PLACEHOLDER_RE.sub(r"\2", template)
        out = RULE_PLACEHOLDER_RE.sub(lambda m: (m.group(2) or m.group(1)).strip(), out)
        return out

    rule_map = rule_doc_map or {}
    rule_map_low = {k.lower(): v for k, v in rule_map.items()}

    def _rule_repl(m: re.Match[str]) -> str:
        raw_id = m.group(1).strip()
        label = (m.group(2) or raw_id).strip()
        rid = RULE_ID_ALIASES.get(raw_id, raw_id)
        doc_path = rule_map.get(rid) or rule_map_low.get(rid.lower())
        if not doc_path:
            return f"**{label}**"
        return f"[{label}]({doc_path})"

    def _kw_repl(m: re.Match[str]) -> str:
        slug = m.group(1).strip()
        display = m.group(2).strip()
        return f"[**{display}**](docs/keywords/{slug}.md)"

    out = RULE_PLACEHOLDER_RE.sub(_rule_repl, template)
    out = KW_PLACEHOLDER_RE.sub(_kw_repl, out)
    return out


def print_json(payload: Any) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2))


def join_query(parts: list[str] | str | None) -> str:
    if parts is None:
        return ""
    if isinstance(parts, list):
        return " ".join(p.strip() for p in parts if p.strip()).strip()
    return parts.strip()


def tokenize_query(query: str) -> list[str]:
    return [tok for tok in query.strip().split() if tok]


def normalize_faction_arg(val: str) -> str:
    low = val.strip().lower()
    return FACTION_ALIASES.get(low, FACTION_ALIASES.get(val.strip(), low))


def normalize_type_arg(val: str) -> str:
    low = val.strip().lower()
    return TYPE_ALIASES.get(low, TYPE_ALIASES.get(val.strip(), low))


def parse_xp_filter(expr: str) -> tuple[int | None, int | None]:
    """Parse XP expression like ``0``, ``2``, ``0-2``, ``1..3``, ``3+``, ``<=2``."""
    s = expr.strip().lower().replace("xp", "").strip()
    if re.fullmatch(r"\d+", s):
        val = int(s)
        return val, val
    m_range = re.fullmatch(r"(\d+)\s*(?:-|~|\.\.)\s*(\d+)", s)
    if m_range:
        lo, hi = int(m_range.group(1)), int(m_range.group(2))
        if lo > hi:
            lo, hi = hi, lo
        return lo, hi
    m_plus = re.fullmatch(r"(?:>=)?\s*(\d+)\+", s) or re.fullmatch(r">=\s*(\d+)", s)
    if m_plus:
        return int(m_plus.group(1)), None
    m_gt = re.fullmatch(r">\s*(\d+)", s)
    if m_gt:
        return int(m_gt.group(1)) + 1, None
    m_le = re.fullmatch(r"(?:<=|-)\s*(\d+)", s)
    if m_le:
        return 0, int(m_le.group(1))
    m_lt = re.fullmatch(r"<\s*(\d+)", s)
    if m_lt:
        return 0, max(0, int(m_lt.group(1)) - 1)
    raise ValueError(f"Invalid --xp expression: {expr!r} (expected e.g. 0, 2, 0-2, 3+, <=2)")


def resolve_cycle_codes(conn: sqlite3.Connection, val: str) -> list[str]:
    q = val.strip()
    ql = q.lower()
    rows = conn.execute("SELECT code, name, real_name FROM cycles").fetchall()
    exact = [r["code"] for r in rows if r["code"].lower() == ql or (r["name"] or "").lower() == ql or (r["real_name"] or "").lower() == ql]
    if exact:
        return exact
    partial = [
        r["code"]
        for r in rows
        if ql in r["code"].lower()
        or ql in (r["name"] or "").lower()
        or ql in (r["real_name"] or "").lower()
    ]
    return partial or [q]


def resolve_pack_codes(conn: sqlite3.Connection, val: str) -> list[str]:
    q = val.strip()
    ql = q.lower()
    rows = conn.execute("SELECT code, name, real_name FROM packs").fetchall()
    exact = [r["code"] for r in rows if r["code"].lower() == ql or (r["name"] or "").lower() == ql or (r["real_name"] or "").lower() == ql]
    if exact:
        return exact
    partial = [
        r["code"]
        for r in rows
        if ql in r["code"].lower()
        or ql in (r["name"] or "").lower()
        or ql in (r["real_name"] or "").lower()
    ]
    return partial or [q]


def _normalize_kw_en_variants(name_en: str) -> set[str]:
    out: set[str] = set()
    for part in (name_en or "").split("/"):
        p = part.strip().lower()
        if not p:
            continue
        out.add(p)
        out.add(re.sub(r"\s*\([^)]*\)", "", p).strip())
        out.add(re.sub(r"\s+x$", "", p).strip())
        out.add(re.sub(r"\s+x$", "", re.sub(r"\s*\([^)]*\)", "", p)).strip())
    return {x for x in out if x}


def resolve_keywords(conn: sqlite3.Connection, query: str) -> list[sqlite3.Row]:
    """Resolve keyword slug, Chinese name, English name, or alias (with substring fallback)."""
    q = query.strip()
    ql = q.lower()
    rows = conn.execute("SELECT * FROM keywords ORDER BY rowid").fetchall()

    # 1. Exact slug match
    exact_slug = [r for r in rows if r["slug"].lower() == ql]
    if exact_slug:
        return exact_slug

    # 2. Exact name_zh / aliases_zh / normalized name_en match (may match >1 e.g. "隐匿")
    exact_other: list[sqlite3.Row] = []
    for r in rows:
        aliases = json_loads_safe(r["aliases_zh_json"], []) or []
        alias_low = {str(a).strip().lower() for a in aliases}
        en_vars = _normalize_kw_en_variants(r["name_en"] or "")
        if (
            (r["name_zh"] or "").strip().lower() == ql
            or ql in alias_low
            or ql in en_vars
        ):
            exact_other.append(r)
    if exact_other:
        return exact_other

    # 3. Partial match in names/aliases/slug
    partial_name: list[sqlite3.Row] = []
    for r in rows:
        aliases = " ".join(json_loads_safe(r["aliases_zh_json"], []) or [])
        hay = " ".join([r["slug"] or "", r["name_zh"] or "", r["name_en"] or "", aliases]).lower()
        if ql in hay:
            partial_name.append(r)
    if partial_name:
        return partial_name

    # 4. Full-text fallback in summary/rules/notes
    tokens = tokenize_query(ql)
    if not tokens:
        return []
    partial_body: list[sqlite3.Row] = []
    for r in rows:
        aliases = " ".join(json_loads_safe(r["aliases_zh_json"], []) or [])
        hay = " ".join(
            [
                r["slug"] or "",
                r["name_zh"] or "",
                r["name_en"] or "",
                aliases,
                r["summary_zh"] or "",
                r["rules_zh"] or "",
                r["season2_notes"] or "",
            ]
        ).lower()
        if all(t in hay for t in tokens):
            partial_body.append(r)
    return partial_body


def validate_taboo_version(conn: sqlite3.Connection, raw_ver: str) -> str:
    ver = raw_ver.strip().lstrip("vV")
    row = conn.execute("SELECT name FROM taboo_sets WHERE name = ?", (ver,)).fetchone()
    if not row:
        avail = [r["name"] for r in conn.execute("SELECT name FROM taboo_sets ORDER BY id").fetchall()]
        raise ValueError(f"Unknown taboo version {raw_ver!r}. Available: {', '.join(avail)}")
    return ver


def format_skill_icons(row: sqlite3.Row) -> str:
    if row["type_code"] == "investigator":
        return "-"
    parts = []
    for col, lbl in (
        ("skill_willpower", "意志"),
        ("skill_intellect", "智力"),
        ("skill_combat", "战力"),
        ("skill_agility", "敏捷"),
        ("skill_wild", "狂野"),
    ):
        val = row[col]
        if isinstance(val, int) and val > 0:
            parts.append(f"[{lbl}]×{val}")
    return " ".join(parts) if parts else "-"


def format_faction_label(row: sqlite3.Row) -> str:
    f1 = FACTION_ZH.get(row["faction_code"] or "", row["faction_code"] or "-")
    parts = [f1]
    for col in ("faction2_code", "faction3_code"):
        if row[col]:
            parts.append(FACTION_ZH.get(row[col], row[col]))
    return "/".join(parts)


def format_deck_options_lines(row: sqlite3.Row) -> list[str]:
    lines: list[str] = []
    req = json_loads_safe(row["deck_requirements_json"])
    if isinstance(req, dict):
        if req.get("size") is not None:
            lines.append(f"  - 牌库基础张数: {req['size']} 张")
        req_cards = req.get("card")
        if isinstance(req_cards, dict) and req_cards:
            lines.append(f"  - 必带专属卡牌代码: {', '.join(sorted(req_cards.keys()))}")
        if req.get("random"):
            lines.append("  - 随机弱点: 包含 1 张随机基础弱点")

    opts = json_loads_safe(row["deck_options_json"])
    if isinstance(opts, list) and opts:
        lines.append("  - 牌库构筑选项:")
        for opt in opts:
            if not isinstance(opt, dict):
                continue
            pieces: list[str] = []
            if opt.get("name"):
                pieces.append(opt["name"])
            if opt.get("faction"):
                pieces.append("职阶=" + "/".join(opt["faction"]))
            if opt.get("faction_select"):
                pieces.append("自选职阶=" + "/".join(opt["faction_select"]))
            if opt.get("trait"):
                pieces.append("特性=" + "/".join(opt["trait"]))
            if opt.get("type"):
                pieces.append("类型=" + "/".join(opt["type"]))
            if isinstance(opt.get("level"), dict):
                lv = opt["level"]
                pieces.append(f"等级={lv.get('min', 0)}-{lv.get('max', 5)}")
            if opt.get("limit") is not None:
                pieces.append(f"上限={opt['limit']}")
            if opt.get("not"):
                pieces.append("排除项")
            if pieces:
                lines.append(f"    * {' · '.join(pieces)}")

    raw_obj = json_loads_safe(row["raw_json"], {}) or {}
    side_opts = raw_obj.get("side_deck_options")
    if isinstance(side_opts, list) and side_opts:
        lines.append(f"  - 副牌库选项: {json.dumps(side_opts, ensure_ascii=False)}")
    return lines


def get_signature_cards(conn: sqlite3.Connection, inv_row: sqlite3.Row) -> list[sqlite3.Row]:
    """Find signature cards & weaknesses linked via deck_requirements or restrictions."""
    inv_code = inv_row["code"]
    sig_codes: list[str] = []
    req = json_loads_safe(inv_row["deck_requirements_json"])
    if isinstance(req, dict):
        req_cards = req.get("card")
        if isinstance(req_cards, dict):
            for k, v in req_cards.items():
                if k not in sig_codes:
                    sig_codes.append(str(k))
                if isinstance(v, dict):
                    for sub_k in v.keys():
                        if sub_k not in sig_codes:
                            sig_codes.append(str(sub_k))

    # Cards restricted to this investigator (or its original code if parallel/reprint)
    cand_codes = {inv_code}
    if inv_row["alternate_of_code"]:
        cand_codes.add(inv_row["alternate_of_code"])
    if inv_row["duplicate_of_code"]:
        cand_codes.add(inv_row["duplicate_of_code"])

    rest_rows = conn.execute(
        "SELECT code, restrictions_json FROM cards WHERE restrictions_json IS NOT NULL"
    ).fetchall()
    for rr in rest_rows:
        rest = json_loads_safe(rr["restrictions_json"])
        if isinstance(rest, dict) and isinstance(rest.get("investigator"), dict):
            if any(c in rest["investigator"] for c in cand_codes):
                if rr["code"] not in sig_codes:
                    sig_codes.append(rr["code"])

    if not sig_codes:
        return []
    placeholders = ",".join("?" for _ in sig_codes)
    rows = conn.execute(
        f"""
        SELECT c.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        WHERE c.code IN ({placeholders})
        ORDER BY c.code
        """,
        sig_codes,
    ).fetchall()
    return rows


def card_to_dict(
    row: sqlite3.Row,
    rule_doc_map: dict[str, str],
    *,
    taboo_row: sqlite3.Row | None = None,
    taboo_history: list[sqlite3.Row] | None = None,
) -> dict[str, Any]:
    kws = json_loads_safe(row["keywords_json"], []) or []
    acts = json_loads_safe(row["action_designators_json"], []) or []
    trigs = json_loads_safe(row["trigger_designators_json"], []) or []
    raw_obj = json_loads_safe(row["raw_json"], {}) or {}

    base_xp = row["xp"]
    eff_xp = taboo_row["effective_xp"] if taboo_row is not None else base_xp
    active_tpl = (
        taboo_row["text_md_tpl"]
        if (taboo_row is not None and taboo_row["text_md_tpl"])
        else row["text_md_tpl"]
    )

    out: dict[str, Any] = {
        "code": row["code"],
        "id": row["id"],
        "partition": row["partition"],
        "is_encounter": bool(row["is_encounter"]),
        "cycle_code": row["cycle_code"],
        "cycle_name_zh": row["cycle_name_zh"] if "cycle_name_zh" in row.keys() else None,
        "pack_code": row["pack_code"],
        "pack_name_zh": row["pack_name_zh"] if "pack_name_zh" in row.keys() else None,
        "encounter_code": row["encounter_code"],
        "encounter_name_zh": row["encounter_name_zh"] if "encounter_name_zh" in row.keys() else None,
        "encounter_position": row["encounter_position"],
        "position": row["position"],
        "quantity": row["quantity"],
        "faction_code": row["faction_code"],
        "faction2_code": row["faction2_code"],
        "faction3_code": row["faction3_code"],
        "type_code": row["type_code"],
        "subtype_code": row["subtype_code"],
        "name": row["name"],
        "real_name": row["real_name"],
        "subname": row["subname"],
        "real_subname": row["real_subname"],
        "back_name": row["back_name"],
        "real_back_name": row["real_back_name"],
        "traits": row["traits"],
        "real_traits": row["real_traits"],
        "slot": row["slot"],
        "real_slot": row["real_slot"],
        "cost": row["cost"],
        "xp": base_xp,
        "effective_xp": eff_xp,
        "deck_limit": taboo_row["deck_limit"] if (taboo_row is not None and taboo_row["deck_limit"] is not None) else row["deck_limit"],
        "skill_willpower": row["skill_willpower"],
        "skill_intellect": row["skill_intellect"],
        "skill_combat": row["skill_combat"],
        "skill_agility": row["skill_agility"],
        "skill_wild": row["skill_wild"],
        "health": row["health"],
        "health_per_investigator": bool(row["health_per_investigator"]),
        "sanity": row["sanity"],
        "enemy_fight": row["enemy_fight"],
        "enemy_fight_per_investigator": bool(row["enemy_fight_per_investigator"]),
        "enemy_evade": row["enemy_evade"],
        "enemy_evade_per_investigator": bool(row["enemy_evade_per_investigator"]),
        "enemy_damage": row["enemy_damage"],
        "enemy_horror": row["enemy_horror"],
        "shroud": row["shroud"],
        "shroud_per_investigator": bool(row["shroud_per_investigator"]),
        "clues": row["clues"],
        "clues_fixed": bool(row["clues_fixed"]),
        "doom": row["doom"],
        "doom_per_investigator": bool(row["doom_per_investigator"]),
        "stage": row["stage"],
        "victory": row["victory"],
        "vengeance": row["vengeance"],
        "is_unique": bool(row["is_unique"]),
        "double_sided": bool(row["double_sided"]),
        "permanent": bool(row["permanent"]),
        "exceptional": bool(row["exceptional"]),
        "myriad": bool(row["myriad"]),
        "exile": bool(row["exile"]),
        "is_core_investigator": bool(row["is_core_investigator"]),
        "duplicate_of_code": row["duplicate_of_code"],
        "alternate_of_code": row["alternate_of_code"],
        "alt_art_investigator": bool(row["alt_art_investigator"]),
        "back_link_id": row["back_link_id"],
        "text_is_fallback_en": bool(raw_obj.get("text_is_fallback_en")),
        "text_md": render_placeholders(active_tpl, rule_doc_map, plain=False),
        "text_plain": render_placeholders(active_tpl, rule_doc_map, plain=True),
        "back_text_md": render_placeholders(row["back_text_md_tpl"], rule_doc_map, plain=False),
        "back_text_plain": render_placeholders(row["back_text_md_tpl"], rule_doc_map, plain=True),
        "customization_text_md": render_placeholders(row["customization_text_md_tpl"], rule_doc_map, plain=False),
        "text_en_md": row["text_en_md"] or "",
        "back_text_en_md": row["back_text_en_md"] or "",
        "real_customization_text": row["real_customization_text"] or "",
        "flavor": row["flavor"] or "",
        "real_flavor": row["real_flavor"] or "",
        "keywords": kws,
        "action_designators": acts,
        "trigger_designators": trigs,
        "deck_requirements": json_loads_safe(row["deck_requirements_json"]),
        "deck_options": json_loads_safe(row["deck_options_json"]),
        "restrictions": json_loads_safe(row["restrictions_json"]),
        "customization_options": json_loads_safe(row["customization_options_json"]),
        "image_front": row["image_front"] if "image_front" in row.keys() else None,
        "image_back": row["image_back"] if "image_back" in row.keys() else None,
        "image_landscape": bool(row["image_landscape"]) if "image_landscape" in row.keys() else False,
        "image_portrait": row["image_portrait"] if "image_portrait" in row.keys() else None,
        "image_portrait_wide": row["image_portrait_wide"] if "image_portrait_wide" in row.keys() else None,
        "doc_path": row["doc_path"],
    }
    if taboo_row is not None:
        out["taboo_applied"] = {
            "version": taboo_row["taboo_version"],
            "kind": taboo_row["kind"],
            "base_xp": taboo_row["base_xp"],
            "taboo_xp": taboo_row["taboo_xp"],
            "effective_xp": taboo_row["effective_xp"],
            "deck_limit": taboo_row["deck_limit"],
            "exceptional": bool(taboo_row["exceptional"]),
            "taboo_text_change": taboo_row["taboo_text_change"] or "",
            "real_taboo_text_change": taboo_row["real_taboo_text_change"] or "",
            "text_md": render_placeholders(taboo_row["text_md_tpl"], rule_doc_map, plain=False),
        }
    if taboo_history is not None:
        out["taboo_history"] = [
            {
                "version": t["taboo_version"],
                "kind": t["kind"],
                "base_xp": t["base_xp"],
                "taboo_xp": t["taboo_xp"],
                "effective_xp": t["effective_xp"],
                "deck_limit": t["deck_limit"],
                "taboo_text_change": t["taboo_text_change"] or "",
                "real_taboo_text_change": t["real_taboo_text_change"] or "",
            }
            for t in taboo_history
        ]
    return out


# ---------------------------------------------------------------------------
# Subcommand handlers
# ---------------------------------------------------------------------------


def cmd_cards(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    query = join_query(args.query)
    exact_code_match = False
    if query:
        hit = conn.execute("SELECT code FROM cards WHERE LOWER(code) = LOWER(?)", (query,)).fetchone()
        exact_code_match = hit is not None

    taboo_ver: str | None = None
    if args.taboo:
        taboo_ver = validate_taboo_version(conn, args.taboo)

    where: list[str] = []
    params: list[Any] = []

    if args.cycle:
        cycs = resolve_cycle_codes(conn, args.cycle)
        where.append(f"c.cycle_code IN ({','.join('?' for _ in cycs)})")
        params.extend(cycs)

    if args.pack:
        packs = resolve_pack_codes(conn, args.pack)
        where.append(f"c.pack_code IN ({','.join('?' for _ in packs)})")
        params.extend(packs)

    if args.faction:
        fac = normalize_faction_arg(args.faction)
        if fac == "__dual__":
            where.append("c.faction2_code IS NOT NULL")
        else:
            where.append("(c.faction_code = ? OR c.faction2_code = ? OR c.faction3_code = ?)")
            params.extend([fac, fac, fac])

    if args.type:
        tc = normalize_type_arg(args.type)
        where.append("c.type_code = ?")
        params.append(tc)

    if args.xp is not None:
        xp_lo, xp_hi = parse_xp_filter(args.xp)
        xp_expr = "COALESCE(te.effective_xp, c.xp)" if taboo_ver else "c.xp"
        where.append(f"{xp_expr} IS NOT NULL")
        if xp_lo is not None:
            where.append(f"{xp_expr} >= ?")
            params.append(xp_lo)
        if xp_hi is not None:
            where.append(f"{xp_expr} <= ?")
            params.append(xp_hi)

    if args.trait:
        tr = f"%{args.trait.strip().lower()}%"
        where.append("(LOWER(COALESCE(c.traits, '')) LIKE ? OR LOWER(COALESCE(c.real_traits, '')) LIKE ?)")
        params.extend([tr, tr])

    if args.keyword:
        kw_rows = resolve_keywords(conn, args.keyword)
        if not kw_rows:
            if fmt == "json":
                print_json({"total": 0, "cards": [], "error": f"Unknown keyword: {args.keyword}"})
            else:
                print(f"未找到匹配的关键词: {args.keyword}", file=sys.stderr)
            return 1
        slugs = [r["slug"] for r in kw_rows]
        where.append(
            f"EXISTS (SELECT 1 FROM card_keywords ck WHERE ck.card_code = c.code AND ck.keyword_slug IN ({','.join('?' for _ in slugs)}))"
        )
        params.extend(slugs)

    if query:
        if exact_code_match:
            where.append("LOWER(c.code) = LOWER(?)")
            params.append(query)
        else:
            for tok in tokenize_query(query):
                like = f"%{tok.lower()}%"
                where.append(
                    "("
                    "LOWER(c.code) LIKE ? OR "
                    "LOWER(COALESCE(c.name,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.real_name,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.subname,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.real_subname,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.traits,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.real_traits,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.text,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.real_text,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.back_text,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.real_back_text,'')) LIKE ? OR "
                    "LOWER(COALESCE(c.keywords_json,'')) LIKE ?"
                    ")"
                )
                params.extend([like] * 12)

    # If --taboo is passed with no query and no other filters, list tabooed cards
    has_other_filters = any(
        [
            bool(query),
            bool(args.cycle),
            bool(args.pack),
            bool(args.faction),
            bool(args.type),
            args.xp is not None,
            bool(args.keyword),
            bool(args.trait),
        ]
    )
    if taboo_ver and not has_other_filters:
        where.append("te.id IS NOT NULL")

    taboo_join = ""
    taboo_select = ", NULL AS t_ver, NULL AS t_kind, NULL AS t_base_xp, NULL AS t_taboo_xp, NULL AS t_eff_xp, NULL AS t_deck_limit, NULL AS t_exceptional, NULL AS t_ttc, NULL AS t_rttc, NULL AS t_text_tpl"
    join_params: list[Any] = []
    if taboo_ver:
        taboo_join = "LEFT JOIN taboo_entries te ON te.card_code = c.code AND te.taboo_version = ?"
        taboo_select = ", te.taboo_version AS t_ver, te.kind AS t_kind, te.base_xp AS t_base_xp, te.taboo_xp AS t_taboo_xp, te.effective_xp AS t_eff_xp, te.deck_limit AS t_deck_limit, te.exceptional AS t_exceptional, te.taboo_text_change AS t_ttc, te.real_taboo_text_change AS t_rttc, te.text_md_tpl AS t_text_tpl"
        join_params.append(taboo_ver)

    base_where_sql = ("WHERE " + " AND ".join(where)) if where else ""

    # Count hidden encounter cards under current filter when spoilers=False
    hidden_encounter_count = 0
    spoiler_bypass = bool(args.spoilers or exact_code_match)
    if not spoiler_bypass:
        enc_where = (base_where_sql + " AND c.is_encounter = 1") if base_where_sql else "WHERE c.is_encounter = 1"
        hidden_encounter_count = conn.execute(
            f"SELECT COUNT(*) FROM cards c {taboo_join} {enc_where}",
            join_params + params,
        ).fetchone()[0]
        where.append("c.is_encounter = 0")

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""

    total = conn.execute(
        f"SELECT COUNT(*) FROM cards c {taboo_join} {where_sql}",
        join_params + params,
    ).fetchone()[0]

    order_sql = "ORDER BY c.code"
    order_params: list[Any] = []
    if query and not exact_code_match:
        ql = query.lower()
        ql_like = f"%{ql}%"
        order_sql = """
            ORDER BY
                CASE
                    WHEN LOWER(c.code) = ? THEN 0
                    WHEN LOWER(COALESCE(c.name,'')) = ? OR LOWER(COALESCE(c.real_name,'')) = ? THEN 1
                    WHEN LOWER(COALESCE(c.name,'')) LIKE ? OR LOWER(COALESCE(c.real_name,'')) LIKE ? THEN 2
                    ELSE 3
                END,
                c.code
        """
        order_params = [ql, ql, ql, ql_like, ql_like]

    limit = int(args.limit) if args.limit is not None else 20
    offset = max(0, int(args.offset or 0))
    limit_sql = "LIMIT ? OFFSET ?" if limit > 0 else "LIMIT -1 OFFSET ?"
    limit_params = [limit, offset] if limit > 0 else [offset]

    sql = f"""
        SELECT c.*,
               cy.name AS cycle_name_zh,
               p.name AS pack_name_zh,
               es.name AS encounter_name_zh
               {taboo_select}
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        LEFT JOIN encounter_sets es ON es.code = c.encounter_code
        {taboo_join}
        {where_sql}
        {order_sql}
        {limit_sql}
    """
    rows = conn.execute(sql, join_params + params + order_params + limit_params).fetchall()

    def _make_taboo_proxy(r: sqlite3.Row) -> dict[str, Any] | None:
        if not taboo_ver or r["t_ver"] is None:
            return None
        return {
            "taboo_version": r["t_ver"],
            "kind": r["t_kind"],
            "base_xp": r["t_base_xp"],
            "taboo_xp": r["t_taboo_xp"],
            "effective_xp": r["t_eff_xp"],
            "deck_limit": r["t_deck_limit"],
            "exceptional": bool(r["t_exceptional"]),
            "taboo_text_change": r["t_ttc"] or "",
            "real_taboo_text_change": r["t_rttc"] or "",
            "text_md": render_placeholders(r["t_text_tpl"], rule_doc_map, plain=False),
        }

    if fmt == "json":
        cards_out = []
        for r in rows:
            d = card_to_dict(r, rule_doc_map)
            tp = _make_taboo_proxy(r)
            if tp is not None:
                d["effective_xp"] = tp["effective_xp"]
                if tp["deck_limit"] is not None:
                    d["deck_limit"] = tp["deck_limit"]
                d["taboo_applied"] = tp
            cards_out.append(d)
        print_json(
            {
                "query": query,
                "taboo": taboo_ver,
                "spoilers_included": spoiler_bypass,
                "hidden_encounter_count": hidden_encounter_count,
                "total": total,
                "limit": limit,
                "offset": offset,
                "cards": cards_out,
            }
        )
        return 0

    headers = ["编号", "名称", "英文名", "职阶", "类型", "XP", "扩充包", "关键词"]
    t_rows: list[list[Any]] = []
    for r in rows:
        kws = json_loads_safe(r["keywords_json"], []) or []
        xp_val = r["t_eff_xp"] if (taboo_ver and r["t_ver"] is not None) else r["xp"]
        xp_str = str(xp_val) if xp_val is not None else "-"
        if taboo_ver and r["t_ver"] is not None and r["t_kind"] == "forbidden":
            xp_str = "禁(0)"
        elif taboo_ver and r["t_ver"] is not None and r["t_taboo_xp"] is not None:
            sign = "+" if r["t_taboo_xp"] > 0 else ""
            xp_str = f"{xp_val}({sign}{r['t_taboo_xp']})"
        name_disp = r["name"] or r["real_name"] or r["code"]
        if r["is_encounter"]:
            name_disp = f"[遭遇] {name_disp}"
        t_rows.append(
            [
                r["code"],
                name_disp,
                r["real_name"] or "-",
                format_faction_label(r),
                TYPE_ZH.get(r["type_code"] or "", r["type_code"] or "-"),
                xp_str,
                r["pack_name_zh"] or r["pack_code"] or "-",
                ", ".join(kws[:4]) + ("…" if len(kws) > 4 else "") if kws else "-",
            ]
        )

    if fmt == "md":
        print(f"共找到 **{total}** 张卡牌（当前显示 {len(rows)} 张，偏移 {offset}）。\n")
        if rows:
            print(format_md_table(headers, t_rows))
        if hidden_encounter_count > 0:
            print(f"\n> 剧透保护：已隐藏 {hidden_encounter_count} 张遭遇/剧本卡牌，可加 `--spoilers` 显示。")
        return 0

    print(f"卡牌查询结果: 共 {total} 张 (显示第 {offset + 1}-{offset + len(rows)} 张)" if rows else "未找到符合条件的卡牌。")
    if rows:
        print(format_table(headers, t_rows, max_col_width=36))
    if hidden_encounter_count > 0:
        print(f"\n[剧透保护] 已隐藏 {hidden_encounter_count} 张遭遇/剧本卡牌；添加 --spoilers 可显示。")
    return 0


def _render_card_detail_text(
    card_dict: dict[str, Any],
    *,
    fmt: str,
    kw_name_map: dict[str, str],
) -> str:
    code = card_dict["code"]
    uniq = "✦ " if card_dict["is_unique"] else ""
    name_zh = card_dict["name"] or card_dict["real_name"] or code
    sub_zh = f" —— {card_dict['subname']}" if card_dict.get("subname") else ""
    en_title = card_dict.get("real_name") or ""
    if card_dict.get("real_subname"):
        en_title = f"{en_title}: {card_dict['real_subname']}"

    lines: list[str] = []
    if fmt == "md":
        lines.append(f"## `{code}` · {uniq}{name_zh}{sub_zh}" + (f" (*{en_title}*)" if en_title else ""))
    else:
        lines.append(f"=== [{code}] {uniq}{name_zh}{sub_zh}" + (f" ({en_title})" if en_title else "") + " ===")

    if card_dict["is_encounter"]:
        lines.append("[剧透提示] 本卡属于遭遇/剧本卡牌。")

    fac_parts = [FACTION_ZH.get(card_dict["faction_code"] or "", card_dict["faction_code"] or "-")]
    for k in ("faction2_code", "faction3_code"):
        if card_dict.get(k):
            fac_parts.append(FACTION_ZH.get(card_dict[k], card_dict[k]))
    fac_lbl = "/".join(fac_parts)
    type_lbl = TYPE_ZH.get(card_dict["type_code"] or "", card_dict["type_code"] or "-")
    pack_lbl = f"{card_dict.get('pack_name_zh') or card_dict['pack_code']} ({card_dict['pack_code']})"
    cyc_lbl = f"{card_dict.get('cycle_name_zh') or card_dict['cycle_code']} ({card_dict['cycle_code']})"

    lines.append(f"分区: {card_dict['partition']} | 类型: {type_lbl} | 职阶: {fac_lbl}")
    lines.append(f"循环/扩充包: {cyc_lbl} / {pack_lbl}")
    if card_dict.get("encounter_code"):
        lines.append(
            f"遭遇组: {card_dict.get('encounter_name_zh') or card_dict['encounter_code']} ({card_dict['encounter_code']})"
            + (f" #{card_dict['encounter_position']}" if card_dict.get("encounter_position") is not None else "")
        )
    if card_dict.get("traits") or card_dict.get("real_traits"):
        lines.append(f"特性: {card_dict.get('traits') or '-'} ({card_dict.get('real_traits') or '-'})")

    stats: list[str] = []
    if card_dict.get("cost") is not None:
        stats.append(f"费用={card_dict['cost']}")
    if card_dict.get("xp") is not None:
        if card_dict.get("taboo_applied") and card_dict["effective_xp"] != card_dict["xp"]:
            stats.append(f"XP={card_dict['xp']} -> {card_dict['effective_xp']} (禁限表)")
        else:
            stats.append(f"XP={card_dict['xp']}")
    if card_dict.get("slot"):
        stats.append(f"槽位={card_dict['slot']}")
    if card_dict.get("deck_limit") is not None:
        stats.append(f"构筑上限={card_dict['deck_limit']}")
    if card_dict["type_code"] == "investigator":
        stats.append(
            f"技能=意志{card_dict['skill_willpower']}/智力{card_dict['skill_intellect']}/战力{card_dict['skill_combat']}/敏捷{card_dict['skill_agility']}"
        )
        stats.append(f"生命/神智={card_dict['health']}/{card_dict['sanity']}")
    else:
        icons = []
        for fld, lbl in (
            ("skill_willpower", "意志"),
            ("skill_intellect", "智力"),
            ("skill_combat", "战力"),
            ("skill_agility", "敏捷"),
            ("skill_wild", "狂野"),
        ):
            v = card_dict.get(fld)
            if isinstance(v, int) and v > 0:
                icons.append(f"[{lbl}]×{v}")
        if icons:
            stats.append("投入=" + " ".join(icons))
        if card_dict.get("health") is not None or card_dict.get("sanity") is not None:
            h_pi = "[每位调查员]" if card_dict.get("health_per_investigator") else ""
            stats.append(f"生命/神智={card_dict.get('health', '-')}{h_pi}/{card_dict.get('sanity', '-')}")
    if card_dict["type_code"] in ("enemy", "enemy_location"):
        f_s = f"{card_dict.get('enemy_fight', '-')}{'[每位调查员]' if card_dict.get('enemy_fight_per_investigator') else ''}"
        e_s = f"{card_dict.get('enemy_evade', '-')}{'[每位调查员]' if card_dict.get('enemy_evade_per_investigator') else ''}"
        stats.append(f"攻击/躲避={f_s}/{e_s}")
        stats.append(f"伤害/恐惧={card_dict.get('enemy_damage', 0)}/{card_dict.get('enemy_horror', 0)}")
    if card_dict["type_code"] in ("location", "enemy_location"):
        sh_s = f"{card_dict.get('shroud', '-')}{'[每位调查员]' if card_dict.get('shroud_per_investigator') else ''}"
        cl_s = f"{card_dict.get('clues', '-')}{'' if card_dict.get('clues_fixed') or card_dict.get('clues') is None else '[每位调查员]'}"
        stats.append(f"隐藏值/线索={sh_s}/{cl_s}")
    if card_dict["type_code"] in ("act", "agenda"):
        if card_dict.get("stage") is not None:
            stats.append(f"幕数={card_dict['stage']}")
        if card_dict.get("clues") is not None:
            stats.append(f"线索={card_dict['clues']}{'' if card_dict.get('clues_fixed') else '[每位调查员]'}")
        if card_dict.get("doom") is not None:
            stats.append(f"毁灭={card_dict['doom']}{'[每位调查员]' if card_dict.get('doom_per_investigator') else ''}")
    if card_dict.get("victory") is not None:
        stats.append(f"胜利={card_dict['victory']}")
    if card_dict.get("vengeance") is not None:
        stats.append(f"复仇={card_dict['vengeance']}")
    if stats:
        lines.append("数值: " + " | ".join(stats))

    kws = card_dict.get("keywords") or []
    if kws:
        kw_disp = [f"{kw_name_map.get(s, s)} ({s})" for s in kws]
        lines.append("关键词/标识: " + " · ".join(kw_disp))
    if card_dict.get("doc_path"):
        lines.append(f"文档定位: {card_dict['doc_path']}")
    if card_dict.get("image_front"):
        lines.append(f"卡图 (正面): {card_dict['image_front']}")
    if card_dict.get("image_back"):
        lines.append(f"卡图 (背面): {card_dict['image_back']}")
    if card_dict.get("image_portrait_wide"):
        lines.append(f"横幅立绘: {card_dict['image_portrait_wide']}")
    elif card_dict.get("image_portrait"):
        lines.append(f"头像立绘: {card_dict['image_portrait']}")

    if fmt == "md" and card_dict.get("image_front"):
        lines.append("")
        lines.append(f"![{name_zh} 正面]({card_dict['image_front']})")
        if card_dict.get("image_back"):
            lines.append("")
            lines.append(f"![{name_zh} 背面]({card_dict['image_back']})")

    if card_dict.get("text_md"):
        lines.append("")
        lines.append("--- 中文规则文本 (Markdown 关键词标记) ---" if fmt != "md" else "### 中文规则文本 (Markdown 关键词标记)")
        if card_dict.get("text_is_fallback_en"):
            lines.append("*(注：该新扩展卡牌尚无官方中文文本，以下为英文原版文本并附关键词链接)*")
        lines.append(card_dict["text_md"])

    if card_dict.get("back_text_md"):
        bname = card_dict.get("back_name") or card_dict.get("real_back_name") or "背面"
        lines.append("")
        lines.append(f"--- 背面 ({bname}) ---" if fmt != "md" else f"### 背面 ({bname})")
        lines.append(card_dict["back_text_md"])

    if card_dict.get("customization_text_md"):
        lines.append("")
        lines.append("--- 定制选项 (Customization) ---" if fmt != "md" else "### 定制选项 (Customization)")
        lines.append(card_dict["customization_text_md"])

    if card_dict.get("text_en_md") or card_dict.get("back_text_en_md") or card_dict.get("real_customization_text"):
        lines.append("")
        lines.append("--- 英文原版 (English Original) ---" if fmt != "md" else "### 英文原版 (English Original)")
        if card_dict.get("text_en_md"):
            lines.append(card_dict["text_en_md"])
        if card_dict.get("back_text_en_md"):
            lines.append(f"\n[Back: {card_dict.get('real_back_name') or 'Reverse'}]\n{card_dict['back_text_en_md']}")
        if card_dict.get("real_customization_text"):
            lines.append(f"\n[Customization]\n{card_dict['real_customization_text']}")

    if card_dict.get("taboo_applied"):
        ta = card_dict["taboo_applied"]
        lines.append("")
        lines.append(f"--- 禁限表 v{ta['version']} 差异 ({ta['kind']}) ---" if fmt != "md" else f"### 禁限表 v{ta['version']} 差异 ({ta['kind']})")
        xp_diff = (
            "禁止携带 (deck_limit=0)"
            if ta["kind"] == "forbidden"
            else (f"XP 修正: {ta['taboo_xp']:+d} (基础 {ta['base_xp']} -> {ta['effective_xp']})" if ta["taboo_xp"] is not None else "XP 无变化")
        )
        lines.append(f"- {xp_diff}")
        if ta.get("taboo_text_change"):
            lines.append(f"- 中文勘误说明: {ta['taboo_text_change']}")
        if ta.get("real_taboo_text_change"):
            lines.append(f"- 英文勘误说明: {ta['real_taboo_text_change']}")
    elif "taboo_applied" in card_dict and card_dict["taboo_applied"] is None:
        lines.append("")
        lines.append("禁限表: 当前指定版本未对该卡牌进行调整。")

    hist = card_dict.get("taboo_history") or []
    if hist and not card_dict.get("taboo_applied"):
        lines.append("")
        lines.append("--- 历史禁限表记录 ---" if fmt != "md" else "### 历史禁限表记录")
        for h in hist:
            xp_part = f"XP {h['taboo_xp']:+d}->{h['effective_xp']}" if h["taboo_xp"] is not None else (
                "禁止" if h["kind"] == "forbidden" else "文本勘误"
            )
            note = h.get("taboo_text_change") or h.get("real_taboo_text_change") or ""
            lines.append(f"- v{h['version']} [{h['kind']}] ({xp_part})" + (f": {note}" if note else ""))

    return "\n".join(lines)


def cmd_card(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    row = conn.execute(
        """
        SELECT c.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh, es.name AS encounter_name_zh
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        LEFT JOIN encounter_sets es ON es.code = c.encounter_code
        WHERE LOWER(c.code) = LOWER(?)
        """,
        (args.code.strip(),),
    ).fetchone()
    if not row:
        if fmt == "json":
            print_json({"error": f"Card not found: {args.code}"})
        else:
            print(f"未找到卡牌代码: {args.code}", file=sys.stderr)
        return 1

    taboo_row = None
    has_taboo_arg = bool(args.taboo)
    if args.taboo:
        ver = validate_taboo_version(conn, args.taboo)
        taboo_row = conn.execute(
            "SELECT * FROM taboo_entries WHERE taboo_version = ? AND card_code = ?",
            (ver, row["code"]),
        ).fetchone()

    taboo_history = conn.execute(
        "SELECT * FROM taboo_entries WHERE card_code = ? ORDER BY taboo_set_id",
        (row["code"],),
    ).fetchall()

    card_dict = card_to_dict(row, rule_doc_map, taboo_row=taboo_row, taboo_history=taboo_history)
    if has_taboo_arg and taboo_row is None:
        card_dict["taboo_applied"] = None

    if fmt == "json":
        print_json(card_dict)
        return 0

    kw_name_map = {
        r["slug"]: r["name_zh"]
        for r in conn.execute("SELECT slug, name_zh FROM keywords").fetchall()
    }
    print(_render_card_detail_text(card_dict, fmt=fmt, kw_name_map=kw_name_map))
    return 0


def cmd_investigators(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    query = join_query(args.query)
    where = ["c.type_code = 'investigator'"]
    params: list[Any] = []

    if args.main_only:
        where.append("c.is_core_investigator = 1")
    if not args.spoilers and not args.main_only:
        where.append("c.is_encounter = 0")
    if args.faction:
        fac = normalize_faction_arg(args.faction)
        where.append("(c.faction_code = ? OR c.faction2_code = ?)")
        params.extend([fac, fac])
    if args.cycle:
        cycs = resolve_cycle_codes(conn, args.cycle)
        where.append(f"c.cycle_code IN ({','.join('?' for _ in cycs)})")
        params.extend(cycs)
    if query:
        for tok in tokenize_query(query):
            like = f"%{tok.lower()}%"
            where.append(
                "(LOWER(c.code) LIKE ? OR LOWER(COALESCE(c.name,'')) LIKE ? OR LOWER(COALESCE(c.real_name,'')) LIKE ? OR LOWER(COALESCE(c.subname,'')) LIKE ? OR LOWER(COALESCE(c.traits,'')) LIKE ?)"
            )
            params.extend([like] * 5)

    where_sql = "WHERE " + " AND ".join(where)
    limit = int(args.limit) if args.limit is not None else 0
    offset = max(0, int(args.offset or 0))
    limit_sql = "LIMIT ? OFFSET ?" if limit > 0 else "LIMIT -1 OFFSET ?"
    limit_params = [limit, offset] if limit > 0 else [offset]

    total = conn.execute(f"SELECT COUNT(*) FROM cards c {where_sql}", params).fetchone()[0]
    rows = conn.execute(
        f"""
        SELECT c.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh, es.name AS encounter_name_zh
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        LEFT JOIN encounter_sets es ON es.code = c.encounter_code
        {where_sql}
        ORDER BY c.code
        {limit_sql}
        """,
        params + limit_params,
    ).fetchall()

    if fmt == "json":
        out_invs = []
        for r in rows:
            d = card_to_dict(r, rule_doc_map)
            sigs = get_signature_cards(conn, r)
            d["signature_cards"] = [
                {"code": s["code"], "name": s["name"], "real_name": s["real_name"], "type_code": s["type_code"]}
                for s in sigs
            ]
            out_invs.append(d)
        print_json({"total": total, "main_only": bool(args.main_only), "investigators": out_invs})
        return 0

    headers = ["编号", "姓名", "英文名", "职阶", "四维(意/智/战/敏)", "血/智", "形态", "扩充包"]
    t_rows: list[list[Any]] = []
    for r in rows:
        if r["is_encounter"]:
            form = "剧本"
        elif r["is_core_investigator"]:
            form = "核心"
        elif r["alternate_of_code"]:
            form = "平行"
        elif r["duplicate_of_code"]:
            form = "重印"
        else:
            form = "异画/特殊"
        stats = f"{r['skill_willpower']}/{r['skill_intellect']}/{r['skill_combat']}/{r['skill_agility']}"
        hs = f"{r['health']}/{r['sanity']}"
        t_rows.append(
            [
                r["code"],
                r["name"] or r["real_name"],
                r["real_name"] or "-",
                format_faction_label(r),
                stats,
                hs,
                form,
                r["pack_name_zh"] or r["pack_code"],
            ]
        )

    if fmt == "md":
        print(f"共收录 **{total}** 位调查员（当前显示 {len(rows)} 张）。\n")
        if rows:
            print(format_md_table(headers, t_rows))
        return 0

    print(f"调查员列表: 共 {total} 张 (显示 {len(rows)} 张)" if rows else "未找到符合条件的调查员。")
    if rows:
        print(format_table(headers, t_rows, max_col_width=32))
    return 0


def cmd_investigator(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    query = join_query(args.query)
    ql = query.lower()

    rows = conn.execute(
        """
        SELECT c.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh, es.name AS encounter_name_zh
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        LEFT JOIN encounter_sets es ON es.code = c.encounter_code
        WHERE c.type_code = 'investigator'
          AND (
              LOWER(c.code) = ?
              OR LOWER(COALESCE(c.name,'')) LIKE ?
              OR LOWER(COALESCE(c.real_name,'')) LIKE ?
              OR LOWER(COALESCE(c.subname,'')) LIKE ?
          )
        ORDER BY
            CASE
                WHEN LOWER(c.code) = ? THEN 0
                WHEN (LOWER(COALESCE(c.name,'')) = ? OR LOWER(COALESCE(c.real_name,'')) = ?) AND c.is_core_investigator = 1 THEN 1
                WHEN c.is_core_investigator = 1 THEN 2
                WHEN c.is_encounter = 0 THEN 3
                ELSE 4
            END,
            c.code
        """,
        (ql, f"%{ql}%", f"%{ql}%", f"%{ql}%", ql, ql, ql),
    ).fetchall()

    if not rows:
        if fmt == "json":
            print_json({"error": f"Investigator not found: {query}"})
        else:
            print(f"未找到调查员: {query}", file=sys.stderr)
        return 1

    selected = rows if args.all else [rows[0]]
    others = [] if args.all else rows[1:]

    if fmt == "json":
        items = []
        for inv in selected:
            taboo_hist = conn.execute(
                "SELECT * FROM taboo_entries WHERE card_code = ? ORDER BY taboo_set_id",
                (inv["code"],),
            ).fetchall()
            d = card_to_dict(inv, rule_doc_map, taboo_history=taboo_hist)
            sigs = get_signature_cards(conn, inv)
            d["signature_cards"] = [card_to_dict(s, rule_doc_map) for s in sigs]
            items.append(d)
        print_json(
            {
                "query": query,
                "investigator": items[0] if len(items) == 1 else items,
                "other_variants": [{"code": r["code"], "name": r["name"], "pack_code": r["pack_code"]} for r in others],
            }
        )
        return 0

    kw_name_map = {r["slug"]: r["name_zh"] for r in conn.execute("SELECT slug, name_zh FROM keywords").fetchall()}
    for idx, inv in enumerate(selected):
        if idx > 0:
            print("\n" + "=" * 60 + "\n")
        taboo_hist = conn.execute(
            "SELECT * FROM taboo_entries WHERE card_code = ? ORDER BY taboo_set_id",
            (inv["code"],),
        ).fetchall()
        d = card_to_dict(inv, rule_doc_map, taboo_history=taboo_hist)
        print(_render_card_detail_text(d, fmt=fmt, kw_name_map=kw_name_map))

        opt_lines = format_deck_options_lines(inv)
        if opt_lines:
            print("")
            print("### 构筑需求与选项 (结构化)" if fmt == "md" else "--- 构筑需求与选项 (结构化) ---")
            print("\n".join(opt_lines))

        sigs = get_signature_cards(conn, inv)
        print("")
        print(f"### 专属卡牌与专属弱点 ({len(sigs)} 张)" if fmt == "md" else f"--- 专属卡牌与专属弱点 ({len(sigs)} 张) ---")
        if not sigs:
            print("*(无绑定专属卡牌)*")
        for sc in sigs:
            sc_text = render_placeholders(sc["text_md_tpl"], rule_doc_map, plain=False)
            sc_type = TYPE_ZH.get(sc["type_code"] or "", sc["type_code"])
            print(f"\n* `{sc['code']}` · {sc['name'] or sc['real_name']} ({sc['real_name']}) [{sc_type}]")
            if sc["traits"]:
                print(f"  特性: {sc['traits']}")
            if sc_text:
                for ln in sc_text.splitlines():
                    print(f"  {ln}")

    if others:
        print("")
        print("其他同名/平行/重印形态: " + ", ".join(f"{r['code']}({r['pack_code']})" for r in others))
    return 0


def cmd_keywords(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    query = join_query(args.query)
    if query:
        rows = resolve_keywords(conn, query)
    else:
        rows = conn.execute("SELECT * FROM keywords ORDER BY rowid").fetchall()

    if args.category:
        cat = args.category.strip().lower()
        rows = [r for r in rows if (r["category"] or "").lower() == cat]

    if fmt == "json":
        print_json(
            {
                "total": len(rows),
                "keywords": [
                    {
                        "slug": r["slug"],
                        "category": r["category"],
                        "name_zh": r["name_zh"],
                        "name_en": r["name_en"],
                        "aliases_zh": json_loads_safe(r["aliases_zh_json"], []),
                        "introduced_in": r["introduced_in"],
                        "summary_zh": r["summary_zh"],
                        "player_count": r["player_count"],
                        "encounter_count": r["encounter_count"],
                    }
                    for r in rows
                ],
            }
        )
        return 0

    headers = ["Slug", "中文名", "英文名", "分类", "别名", "玩家卡", "遭遇卡", "简介"]
    t_rows: list[list[Any]] = []
    for r in rows:
        aliases = "/".join(json_loads_safe(r["aliases_zh_json"], []) or [])
        t_rows.append(
            [
                r["slug"],
                r["name_zh"],
                r["name_en"],
                CATEGORY_ZH.get(r["category"] or "", r["category"] or "-"),
                aliases,
                r["player_count"],
                r["encounter_count"],
                r["summary_zh"] or "-",
            ]
        )

    if fmt == "md":
        print(f"共收录 **{len(rows)}** 个关键词与标识。\n")
        if rows:
            print(format_md_table(headers, t_rows))
        return 0

    print(f"关键词百科: 共 {len(rows)} 条" if rows else "未找到匹配的关键词。")
    if rows:
        print(format_table(headers, t_rows, max_col_width=34))
    return 0


def cmd_keyword(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    query = join_query(args.query)
    matches = resolve_keywords(conn, query)
    if not matches:
        if fmt == "json":
            print_json({"error": f"Keyword not found: {query}"})
        else:
            print(f"未找到关键词: {query}", file=sys.stderr)
        return 1

    rule_doc_map = load_rule_doc_map(conn)
    limit = int(args.limit) if args.limit is not None else 50
    show_spoilers = bool(args.spoilers)

    items_out: list[dict[str, Any]] = []
    for kw in matches:
        slug = kw["slug"]
        p_rows = conn.execute(
            """
            SELECT c.code, c.name, c.real_name, c.faction_code, c.type_code, c.xp, p.name AS pack_name_zh
            FROM card_keywords ck
            JOIN cards c ON c.code = ck.card_code
            LEFT JOIN packs p ON p.code = c.pack_code
            WHERE ck.keyword_slug = ? AND c.is_encounter = 0
            ORDER BY c.code
            """,
            (slug,),
        ).fetchall()
        e_rows = conn.execute(
            """
            SELECT c.code, c.name, c.real_name, c.type_code, c.encounter_code, es.name AS encounter_name_zh, p.name AS pack_name_zh
            FROM card_keywords ck
            JOIN cards c ON c.code = ck.card_code
            LEFT JOIN encounter_sets es ON es.code = c.encounter_code
            LEFT JOIN packs p ON p.code = c.pack_code
            WHERE ck.keyword_slug = ? AND c.is_encounter = 1
            ORDER BY c.code
            """,
            (slug,),
        ).fetchall()

        rules_md = render_placeholders(kw["rules_zh"], rule_doc_map, plain=False)
        s2_md = render_placeholders(kw["season2_notes"], rule_doc_map, plain=False)
        pit_md = render_placeholders(kw["pitfalls_zh"], rule_doc_map, plain=False)

        items_out.append(
            {
                "slug": slug,
                "category": kw["category"],
                "name_zh": kw["name_zh"],
                "name_en": kw["name_en"],
                "aliases_zh": json_loads_safe(kw["aliases_zh_json"], []),
                "introduced_in": kw["introduced_in"],
                "summary_zh": kw["summary_zh"],
                "rules_zh": rules_md,
                "season2_notes": s2_md,
                "pitfalls_zh": pit_md,
                "related_keywords": json_loads_safe(kw["related_keywords_json"], []),
                "related_rules": json_loads_safe(kw["related_rules_json"], []),
                "sources": json_loads_safe(kw["sources_json"], []),
                "player_count": len(p_rows),
                "encounter_count": len(e_rows),
                "spoilers_included": show_spoilers,
                "player_cards": [dict(r) for r in (p_rows[:limit] if limit > 0 else p_rows)],
                "encounter_cards": [dict(r) for r in (e_rows[:limit] if limit > 0 else e_rows)] if show_spoilers else [],
            }
        )

    if fmt == "json":
        print_json(items_out[0] if len(items_out) == 1 else {"query": query, "matches": items_out})
        return 0

    for idx, item in enumerate(items_out):
        if idx > 0:
            print("\n" + "=" * 60 + "\n")
        if len(items_out) > 1 and idx == 0:
            print(f"[消歧提示] 查询 {query!r} 精确匹配到 {len(items_out)} 个独立关键词，以下逐一列出：\n")

        title = f"{item['name_zh']} · {item['name_en']} (`{item['slug']}`)"
        print(f"## {title}" if fmt == "md" else f"=== {title} ===")
        print(f"分类: {CATEGORY_ZH.get(item['category'], item['category'])} | 简繁与历代译名: {' / '.join(item['aliases_zh'])}")
        if item["introduced_in"]:
            print(f"首次登场: {item['introduced_in']}")
        if item["summary_zh"]:
            print(f"简介: {item['summary_zh']}")
        print("")
        print("### 权威规则正文" if fmt == "md" else "--- 权威规则正文 ---")
        print(item["rules_zh"])
        if item["season2_notes"]:
            print("")
            print("### 第二季 / FAQ 补充" if fmt == "md" else "--- 第二季 / FAQ 补充 ---")
            print(item["season2_notes"])
        if item["pitfalls_zh"]:
            print("")
            print("### 常见结算误区" if fmt == "md" else "--- 常见结算误区 ---")
            print(item["pitfalls_zh"])

        p_cards = item["player_cards"]
        print("")
        print(f"### 匹配玩家卡牌 ({item['player_count']} 张)" if fmt == "md" else f"--- 匹配玩家卡牌 ({item['player_count']} 张) ---")
        if p_cards:
            p_headers = ["编号", "名称", "英文名", "职阶", "类型", "XP", "扩充包"]
            p_table = [
                [c["code"], c["name"] or c["real_name"], c["real_name"] or "-", c["faction_code"], c["type_code"], c["xp"] if c["xp"] is not None else "-", c["pack_name_zh"] or "-"]
                for c in p_cards
            ]
            print(format_md_table(p_headers, p_table) if fmt == "md" else format_table(p_headers, p_table, max_col_width=30))
            if limit > 0 and item["player_count"] > limit:
                print(f"(仅显示前 {limit} 张，共 {item['player_count']} 张；使用 --limit 0 显示全部)")
        else:
            print("(无玩家卡牌)")

        print("")
        if show_spoilers:
            e_cards = item["encounter_cards"]
            print(f"### 匹配遭遇/剧本卡牌 ({item['encounter_count']} 张)" if fmt == "md" else f"--- 匹配遭遇/剧本卡牌 ({item['encounter_count']} 张) ---")
            if e_cards:
                e_headers = ["编号", "名称", "英文名", "类型", "遭遇组", "扩充包"]
                e_table = [
                    [c["code"], c["name"] or c["real_name"], c["real_name"] or "-", c["type_code"], c["encounter_name_zh"] or c["encounter_code"] or "-", c["pack_name_zh"] or "-"]
                    for c in e_cards
                ]
                print(format_md_table(e_headers, e_table) if fmt == "md" else format_table(e_headers, e_table, max_col_width=30))
                if limit > 0 and item["encounter_count"] > limit:
                    print(f"(仅显示前 {limit} 张，共 {item['encounter_count']} 张；使用 --limit 0 显示全部)")
            else:
                print("(无遭遇卡牌)")
        elif item["encounter_count"] > 0:
            print(f"[剧透保护] 另有 {item['encounter_count']} 张遭遇/剧本卡牌带有该关键词；添加 --spoilers 可显示。")
    return 0


def _search_rules_rows(
    conn: sqlite3.Connection,
    query: str,
    *,
    section: str | None = None,
    letter: str | None = None,
) -> list[sqlite3.Row]:
    where: list[str] = []
    params: list[Any] = []
    if section:
        where.append("section = ?")
        params.append(section.strip().lower())
    if letter:
        where.append("UPPER(COALESCE(letter, '')) = UPPER(?)")
        params.append(letter.strip())

    if query:
        for tok in tokenize_query(query):
            like = f"%{tok.lower()}%"
            where.append(
                "(LOWER(id) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(COALESCE(title_zh,'')) LIKE ? OR LOWER(COALESCE(title_en,'')) LIKE ? OR LOWER(COALESCE(summary_zh,'')) LIKE ? OR LOWER(COALESCE(body_md_zh,'')) LIKE ? OR LOWER(COALESCE(season2_notes,'')) LIKE ?)"
            )
            params.extend([like] * 7)

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    if query:
        ql = query.lower()
        ql_like = f"%{ql}%"
        order_sql = """
            ORDER BY
                CASE
                    WHEN LOWER(id) = ? OR LOWER(slug) = ? OR LOWER(COALESCE(title_zh,'')) = ? OR LOWER(COALESCE(title_en,'')) = ? THEN 0
                    WHEN LOWER(COALESCE(title_zh,'')) LIKE ? OR LOWER(COALESCE(title_en,'')) LIKE ? THEN 1
                    WHEN LOWER(COALESCE(summary_zh,'')) LIKE ? THEN 2
                    ELSE 3
                END,
                order_num
        """
        order_params = [ql, ql, ql, ql, ql_like, ql_like, ql_like]
    else:
        order_sql = "ORDER BY order_num"
        order_params = []

    return conn.execute(
        f"SELECT * FROM rules {where_sql} {order_sql}",
        params + order_params,
    ).fetchall()


def cmd_rules(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    query = join_query(args.query)
    rows = _search_rules_rows(conn, query, section=args.section, letter=args.letter)
    total = len(rows)
    limit = int(args.limit) if args.limit is not None else 50
    offset = max(0, int(args.offset or 0))
    sliced = rows[offset : offset + limit] if limit > 0 else rows[offset:]

    if fmt == "json":
        print_json(
            {
                "query": query,
                "total": total,
                "limit": limit,
                "offset": offset,
                "rules": [
                    {
                        "order": r["order_num"],
                        "id": r["id"],
                        "slug": r["slug"],
                        "level": r["level"],
                        "section": r["section"],
                        "letter": r["letter"],
                        "title_zh": r["title_zh"],
                        "title_en": r["title_en"],
                        "summary_zh": r["summary_zh"],
                        "doc_path": r["doc_path"],
                    }
                    for r in sliced
                ],
            }
        )
        return 0

    headers = ["#", "ID", "中文标题", "英文标题", "分类", "摘要"]
    t_rows = [
        [
            r["order_num"],
            r["id"],
            r["title_zh"],
            r["title_en"],
            r["section"] + (f"/{r['letter']}" if r["letter"] else ""),
            r["summary_zh"] or "-",
        ]
        for r in sliced
    ]
    if fmt == "md":
        print(f"规则参考检索结果：共 **{total}** 条（当前显示 {len(sliced)} 条）。\n")
        if sliced:
            print(format_md_table(headers, t_rows))
        return 0

    print(f"规则参考: 共 {total} 条 (显示 {len(sliced)} 条)" if sliced else "未找到匹配的规则条目。")
    if sliced:
        print(format_table(headers, t_rows, max_col_width=36))
    return 0


def cmd_rule(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    query = join_query(args.query)
    rows = _search_rules_rows(conn, query)
    if not rows:
        if fmt == "json":
            print_json({"error": f"Rule not found: {query}"})
        else:
            print(f"未找到规则条目: {query}", file=sys.stderr)
        return 1

    rule_doc_map = load_rule_doc_map(conn)
    primary = rows[0]

    # Collect child sub-entries if primary is a parent section (e.g., Ability)
    children = conn.execute(
        "SELECT * FROM rules WHERE parent_section = ? AND level > ? ORDER BY order_num",
        (primary["title_en"], primary["level"]),
    ).fetchall()

    def _rule_dict(r: sqlite3.Row) -> dict[str, Any]:
        return {
            "order": r["order_num"],
            "id": r["id"],
            "slug": r["slug"],
            "level": r["level"],
            "section": r["section"],
            "letter": r["letter"],
            "parent_section": r["parent_section"],
            "title_zh": r["title_zh"],
            "title_en": r["title_en"],
            "summary_zh": r["summary_zh"],
            "body_md_zh": render_placeholders(r["body_md_zh"], rule_doc_map, plain=False),
            "season2_notes": render_placeholders(r["season2_notes"], rule_doc_map, plain=False),
            "related_keywords": json_loads_safe(r["related_keywords_json"], []),
            "sources": json_loads_safe(r["sources_json"], []),
            "doc_path": r["doc_path"],
        }

    p_dict = _rule_dict(primary)
    c_dicts = [_rule_dict(c) for c in children]

    if fmt == "json":
        print_json(
            {
                "query": query,
                "rule": p_dict,
                "children": c_dicts,
                "other_matches": [
                    {"id": r["id"], "title_zh": r["title_zh"], "title_en": r["title_en"]}
                    for r in rows[1:10]
                ],
            }
        )
        return 0

    print(
        f"## {p_dict['title_zh']} (*{p_dict['title_en']}*)"
        if fmt == "md"
        else f"=== {p_dict['title_zh']} ({p_dict['title_en']}) [#{p_dict['id']}, 条目 #{p_dict['order']}] ==="
    )
    print(f"ID: {p_dict['id']} | Slug: {p_dict['slug']} | 文档: {p_dict['doc_path']}")
    if p_dict["summary_zh"]:
        print(f"摘要: {p_dict['summary_zh']}")
    print("")
    print(p_dict["body_md_zh"])
    if p_dict["season2_notes"]:
        print("")
        print("### 第二季 / FAQ 补充" if fmt == "md" else "--- 第二季 / FAQ 补充 ---")
        print(p_dict["season2_notes"])
    if p_dict["related_keywords"]:
        print("")
        print("关联关键词: " + ", ".join(p_dict["related_keywords"]))

    if c_dicts:
        print("")
        print(f"### 下级子条目 ({len(c_dicts)} 条)" if fmt == "md" else f"--- 下级子条目 ({len(c_dicts)} 条) ---")
        for cd in c_dicts:
            print(f"\n[{cd['title_zh']} ({cd['title_en']})] (#{cd['id']})")
            print(cd["body_md_zh"])
            if cd["season2_notes"]:
                print(f"补充: {cd['season2_notes']}")

    if len(rows) > 1:
        others = [f"{r['title_zh']}({r['id']})" for r in rows[1:6]]
        print("")
        print("其他相关条目: " + " · ".join(others))
    return 0


def cmd_encounters(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    query = join_query(args.query)
    where: list[str] = ["es.card_count > 0"]
    params: list[Any] = []

    if args.cycle:
        cycs = resolve_cycle_codes(conn, args.cycle)
        where.append(f"es.cycle_code IN ({','.join('?' for _ in cycs)})")
        params.extend(cycs)
    if args.pack:
        packs = resolve_pack_codes(conn, args.pack)
        where.append(f"es.pack_code IN ({','.join('?' for _ in packs)})")
        params.extend(packs)
    if query:
        ql = f"%{query.lower()}%"
        where.append(
            "(LOWER(es.code) LIKE ? OR LOWER(COALESCE(es.name,'')) LIKE ? OR LOWER(COALESCE(es.real_name,'')) LIKE ?)"
        )
        params.extend([ql, ql, ql])

    where_sql = "WHERE " + " AND ".join(where)
    limit = int(args.limit) if args.limit is not None else 0
    offset = max(0, int(args.offset or 0))
    limit_sql = "LIMIT ? OFFSET ?" if limit > 0 else "LIMIT -1 OFFSET ?"
    limit_params = [limit, offset] if limit > 0 else [offset]

    total = conn.execute(f"SELECT COUNT(*) FROM encounter_sets es {where_sql}", params).fetchone()[0]
    rows = conn.execute(
        f"""
        SELECT es.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh
        FROM encounter_sets es
        LEFT JOIN cycles cy ON cy.code = es.cycle_code
        LEFT JOIN packs p ON p.code = es.pack_code
        {where_sql}
        ORDER BY COALESCE(cy.position, 999), COALESCE(p.position, 999), es.code
        {limit_sql}
        """,
        params + limit_params,
    ).fetchall()

    if fmt == "json":
        out = []
        for r in rows:
            item = dict(r)
            if args.spoilers:
                c_rows = conn.execute(
                    "SELECT code, name, real_name, type_code FROM cards WHERE encounter_code = ? ORDER BY encounter_position, position, code",
                    (r["code"],),
                ).fetchall()
                item["cards"] = [dict(cr) for cr in c_rows]
            out.append(item)
        print_json({"total": total, "spoilers_included": bool(args.spoilers), "encounter_sets": out})
        return 0

    headers = ["代码", "遭遇组中文名", "英文名", "所属循环", "扩充包", "卡牌数"]
    t_rows = [
        [
            r["code"],
            r["name"] or r["real_name"],
            r["real_name"] or "-",
            r["cycle_name_zh"] or r["cycle_code"] or "-",
            r["pack_name_zh"] or r["pack_code"] or "-",
            r["card_count"],
        ]
        for r in rows
    ]
    if fmt == "md":
        print(f"共找到 **{total}** 个遭遇组。\n")
        if rows:
            print(format_md_table(headers, t_rows))
        if not args.spoilers:
            print("\n> 剧透保护：使用 `encounter <遭遇组代码> --spoilers` 查看具体遭遇卡牌详情。")
        return 0

    print(f"遭遇组列表: 共 {total} 个" if rows else "未找到符合条件的遭遇组。")
    if rows:
        print(format_table(headers, t_rows, max_col_width=32))
    if not args.spoilers:
        print("\n[剧透保护] 默认仅显示遭遇组目录；使用 `encounter <代码> --spoilers` 查看遭遇卡牌。")
    return 0


def cmd_encounter(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    target = join_query(args.code)
    tl = target.lower()

    eset = conn.execute(
        """
        SELECT es.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh
        FROM encounter_sets es
        LEFT JOIN cycles cy ON cy.code = es.cycle_code
        LEFT JOIN packs p ON p.code = es.pack_code
        WHERE LOWER(es.code) = ? OR LOWER(COALESCE(es.name,'')) = ? OR LOWER(COALESCE(es.real_name,'')) = ?
        """,
        (tl, tl, tl),
    ).fetchone()

    if not eset:
        # Substring match fallback on encounter sets
        eset_cands = conn.execute(
            """
            SELECT es.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh
            FROM encounter_sets es
            LEFT JOIN cycles cy ON cy.code = es.cycle_code
            LEFT JOIN packs p ON p.code = es.pack_code
            WHERE LOWER(es.code) LIKE ? OR LOWER(COALESCE(es.name,'')) LIKE ? OR LOWER(COALESCE(es.real_name,'')) LIKE ?
            ORDER BY es.card_count DESC, es.code
            """,
            (f"%{tl}%", f"%{tl}%", f"%{tl}%"),
        ).fetchall()
        if eset_cands:
            eset = eset_cands[0]

    if not eset:
        if fmt == "json":
            print_json({"error": f"Encounter set not found: {target}"})
        else:
            print(f"未找到遭遇组: {target}", file=sys.stderr)
        return 1

    cards_rows = conn.execute(
        """
        SELECT c.*, cy.name AS cycle_name_zh, p.name AS pack_name_zh, es.name AS encounter_name_zh
        FROM cards c
        LEFT JOIN cycles cy ON cy.code = c.cycle_code
        LEFT JOIN packs p ON p.code = c.pack_code
        LEFT JOIN encounter_sets es ON es.code = c.encounter_code
        WHERE c.encounter_code = ?
        ORDER BY COALESCE(c.encounter_position, 9999), COALESCE(c.position, 9999), c.code
        """,
        (eset["code"],),
    ).fetchall()

    if not args.spoilers:
        if fmt == "json":
            print_json(
                {
                    "encounter_set": dict(eset),
                    "spoilers_included": False,
                    "hidden_card_count": len(cards_rows),
                    "cards": [],
                }
            )
            return 0
        print(f"遭遇组: {eset['name']} ({eset['real_name']}) [`{eset['code']}`]")
        print(f"所属循环/扩充包: {eset['cycle_name_zh']} / {eset['pack_name_zh']} | 收录卡牌: {len(cards_rows)} 张")
        print(f"\n[剧透保护] 该遭遇组的 {len(cards_rows)} 张卡牌详情已隐藏；请添加 `--spoilers` 参数查看。")
        return 0

    if fmt == "json":
        print_json(
            {
                "encounter_set": dict(eset),
                "spoilers_included": True,
                "card_count": len(cards_rows),
                "cards": [card_to_dict(r, rule_doc_map) for r in cards_rows],
            }
        )
        return 0

    print(f"## 遭遇组：{eset['name']} (*{eset['real_name']}*, `{eset['code']}`)" if fmt == "md" else f"=== 遭遇组: {eset['name']} ({eset['real_name']}) [{eset['code']}] ===")
    print(f"所属循环/扩充包: {eset['cycle_name_zh']} / {eset['pack_name_zh']} | 共 {len(cards_rows)} 张\n")

    headers = ["序号", "编号", "名称", "英文名", "类型", "文本摘要"]
    t_rows = []
    for r in cards_rows:
        txt = render_placeholders(r["text_md_tpl"], rule_doc_map, plain=True).replace("\n", " ")
        t_rows.append(
            [
                r["encounter_position"] if r["encounter_position"] is not None else "-",
                r["code"],
                r["name"] or r["real_name"],
                r["real_name"] or "-",
                TYPE_ZH.get(r["type_code"] or "", r["type_code"] or "-"),
                txt or "-",
            ]
        )
    print(format_md_table(headers, t_rows) if fmt == "md" else format_table(headers, t_rows, max_col_width=40))
    return 0


def cmd_taboo(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    rule_doc_map = load_rule_doc_map(conn)
    if not args.version:
        sets = conn.execute("SELECT * FROM taboo_sets ORDER BY id DESC").fetchall()
        counts = conn.execute(
            """
            SELECT taboo_version,
                   SUM(CASE WHEN kind='mutated' THEN 1 ELSE 0 END) AS mutated,
                   SUM(CASE WHEN kind='chained' THEN 1 ELSE 0 END) AS chained,
                   SUM(CASE WHEN kind='unchained' THEN 1 ELSE 0 END) AS unchained,
                   SUM(CASE WHEN kind='forbidden' THEN 1 ELSE 0 END) AS forbidden
            FROM taboo_entries
            GROUP BY taboo_version
            """
        ).fetchall()
        cnt_map = {r["taboo_version"]: dict(r) for r in counts}

        if fmt == "json":
            print_json(
                {
                    "versions": [
                        {
                            "id": s["id"],
                            "version": s["name"],
                            "date": str(s["date"] or "")[:10],
                            "card_count": s["card_count"],
                            **cnt_map.get(s["name"], {}),
                        }
                        for s in sets
                    ]
                }
            )
            return 0

        headers = ["版本", "发布日期", "总条目", "变异(mutated)", "加费(chained)", "减费(unchained)", "禁止(forbidden)"]
        t_rows = []
        for s in sets:
            cm = cnt_map.get(s["name"], {})
            t_rows.append(
                [
                    f"v{s['name']}",
                    str(s["date"] or "")[:10] or "-",
                    s["card_count"],
                    cm.get("mutated", 0),
                    cm.get("chained", 0),
                    cm.get("unchained", 0),
                    cm.get("forbidden", 0),
                ]
            )
        print(format_md_table(headers, t_rows) if fmt == "md" else format_table(headers, t_rows))
        return 0

    ver = validate_taboo_version(conn, args.version)
    tset = conn.execute("SELECT * FROM taboo_sets WHERE name = ?", (ver,)).fetchone()
    where = ["te.taboo_version = ?"]
    params: list[Any] = [ver]
    if args.kind:
        where.append("te.kind = ?")
        params.append(args.kind.strip().lower())
    if args.faction:
        fac = normalize_faction_arg(args.faction)
        where.append("c.faction_code = ?")
        params.append(fac)

    rows = conn.execute(
        f"""
        SELECT te.*, c.name, c.real_name, c.faction_code, c.type_code, c.pack_code, p.name AS pack_name_zh
        FROM taboo_entries te
        JOIN cards c ON c.code = te.card_code
        LEFT JOIN packs p ON p.code = c.pack_code
        WHERE {' AND '.join(where)}
        ORDER BY te.card_code
        """,
        params,
    ).fetchall()

    if fmt == "json":
        print_json(
            {
                "version": ver,
                "date": str(tset["date"] or "")[:10],
                "count": len(rows),
                "entries": [
                    {
                        "code": r["card_code"],
                        "name": r["name"],
                        "real_name": r["real_name"],
                        "faction_code": r["faction_code"],
                        "type_code": r["type_code"],
                        "pack_code": r["pack_code"],
                        "kind": r["kind"],
                        "base_xp": r["base_xp"],
                        "taboo_xp": r["taboo_xp"],
                        "effective_xp": r["effective_xp"],
                        "deck_limit": r["deck_limit"],
                        "exceptional": bool(r["exceptional"]),
                        "taboo_text_change": r["taboo_text_change"] or "",
                        "real_taboo_text_change": r["real_taboo_text_change"] or "",
                        "text_md": render_placeholders(r["text_md_tpl"], rule_doc_map, plain=False),
                    }
                    for r in rows
                ],
            }
        )
        return 0

    date_s = str(tset["date"] or "")[:10] or "-"
    print(f"## 禁限表 v{ver} ({date_s} · 共 {len(rows)} 条)" if fmt == "md" else f"=== 禁限表 v{ver} ({date_s} · 共 {len(rows)} 条) ===")
    headers = ["编号", "卡牌名称", "职阶", "类型", "XP变化", "勘误说明"]
    t_rows = []
    for r in rows:
        if r["kind"] == "forbidden":
            xp_s = "禁止(0)"
        elif r["taboo_xp"] is not None:
            xp_s = f"{r['taboo_xp']:+d} ({r['base_xp'] or 0}->{r['effective_xp']})"
        else:
            xp_s = "-"
        note = r["taboo_text_change"] or r["real_taboo_text_change"] or "-"
        t_rows.append(
            [
                r["card_code"],
                r["name"] or r["real_name"],
                FACTION_ZH.get(r["faction_code"] or "", r["faction_code"] or "-"),
                r["kind"],
                xp_s,
                note,
            ]
        )
    print(format_md_table(headers, t_rows) if fmt == "md" else format_table(headers, t_rows, max_col_width=44))
    return 0


def cmd_stats(args: argparse.Namespace, conn: sqlite3.Connection, fmt: str) -> int:
    manifest: dict[str, Any] = {}
    if MANIFEST_PATH.exists():
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    live_counts = {
        "total_cards": conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0],
        "player_cards": conn.execute("SELECT COUNT(*) FROM cards WHERE is_encounter = 0").fetchone()[0],
        "encounter_cards": conn.execute("SELECT COUNT(*) FROM cards WHERE is_encounter = 1").fetchone()[0],
        "investigators_total": conn.execute("SELECT COUNT(*) FROM cards WHERE type_code = 'investigator'").fetchone()[0],
        "investigators_core": conn.execute("SELECT COUNT(*) FROM cards WHERE is_core_investigator = 1").fetchone()[0],
        "cycles": conn.execute("SELECT COUNT(*) FROM cycles").fetchone()[0],
        "packs": conn.execute("SELECT COUNT(*) FROM packs").fetchone()[0],
        "encounter_sets": conn.execute("SELECT COUNT(*) FROM encounter_sets").fetchone()[0],
        "keywords": conn.execute("SELECT COUNT(*) FROM keywords").fetchone()[0],
        "rules": conn.execute("SELECT COUNT(*) FROM rules").fetchone()[0],
        "taboo_versions": conn.execute("SELECT COUNT(*) FROM taboo_sets").fetchone()[0],
        "taboo_entries": conn.execute("SELECT COUNT(*) FROM taboo_entries").fetchone()[0],
        "season2_cards": conn.execute(
            "SELECT COUNT(*) FROM cards c JOIN packs p ON p.code = c.pack_code WHERE p.chapter = 2"
        ).fetchone()[0],
        "cards_with_front_art": conn.execute(
            "SELECT COUNT(*) FROM cards WHERE image_front IS NOT NULL"
        ).fetchone()[0],
        "cards_with_back_art": conn.execute(
            "SELECT COUNT(*) FROM cards WHERE image_back IS NOT NULL"
        ).fetchone()[0],
        "investigator_portraits": conn.execute(
            "SELECT COUNT(*) FROM cards WHERE image_portrait IS NOT NULL"
        ).fetchone()[0],
        "investigator_wide_portraits": conn.execute(
            "SELECT COUNT(*) FROM cards WHERE image_portrait_wide IS NOT NULL"
        ).fetchone()[0],
    }

    by_faction = [
        {"faction": r["faction_code"], "count": r["cnt"]}
        for r in conn.execute("SELECT faction_code, COUNT(*) AS cnt FROM cards GROUP BY faction_code ORDER BY cnt DESC").fetchall()
    ]
    by_type = [
        {"type": r["type_code"], "count": r["cnt"]}
        for r in conn.execute("SELECT type_code, COUNT(*) AS cnt FROM cards GROUP BY type_code ORDER BY cnt DESC").fetchall()
    ]

    if fmt == "json":
        print_json(
            {
                "version": manifest.get("version"),
                "built_at": manifest.get("built_at"),
                "manifest_counts": manifest.get("counts", {}),
                "sqlite_counts": live_counts,
                "partitions": manifest.get("partitions", {}),
                "by_faction": by_faction,
                "by_type": by_type,
            }
        )
        return 0

    summary_rows = [
        ["数据库版本", manifest.get("version", "-")],
        ["构建时间 (UTC)", manifest.get("built_at", "-")],
        ["官方基础卡牌总计", live_counts["total_cards"]],
        ["玩家卡牌 (Player)", live_counts["player_cards"]],
        ["遭遇/剧本卡牌 (Encounter)", live_counts["encounter_cards"]],
        ["第二季 (Chapter 2) 卡牌", live_counts["season2_cards"]],
        ["调查员卡牌 (总计 / 核心)", f"{live_counts['investigators_total']} / {live_counts['investigators_core']}"],
        ["卡图覆盖 (正面 / 背面)", f"{live_counts['cards_with_front_art']} / {live_counts['cards_with_back_art']}"],
        ["调查员立绘 (头像 / 横幅)", f"{live_counts['investigator_portraits']} / {live_counts['investigator_wide_portraits']}"],
        ["循环 / 扩充包 / 遭遇组", f"{live_counts['cycles']} / {live_counts['packs']} / {live_counts['encounter_sets']}"],
        ["关键词百科条目", live_counts["keywords"]],
        ["规则参考条目", live_counts["rules"]],
        ["禁限表版本 / 变动条目", f"{live_counts['taboo_versions']} / {live_counts['taboo_entries']}"],
    ]
    fac_rows = [[FACTION_ZH.get(x["faction"], x["faction"]), x["faction"], x["count"]] for x in by_faction]
    type_rows = [[TYPE_ZH.get(x["type"], x["type"]), x["type"], x["count"]] for x in by_type]

    if fmt == "md":
        print("## 阿卡姆图书馆数据统计 (ArkhamLibrary Stats)\n")
        print(format_md_table(["指标", "数值"], summary_rows))
        print("\n### 按职阶分布\n")
        print(format_md_table(["职阶", "代码", "数量"], fac_rows))
        print("\n### 按卡牌类型分布\n")
        print(format_md_table(["类型", "代码", "数量"], type_rows))
        return 0

    print("=== 阿卡姆图书馆数据统计 (ArkhamLibrary Stats) ===")
    print(format_table(["指标", "数值"], summary_rows))
    print("\n--- 按职阶分布 ---")
    print(format_table(["职阶", "代码", "数量"], fac_rows))
    print("\n--- 按卡牌类型分布 ---")
    print(format_table(["类型", "代码", "数量"], type_rows))
    return 0


# ---------------------------------------------------------------------------
# Argument parser
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    fmt_parent = argparse.ArgumentParser(add_help=False)
    fmt_parent.add_argument(
        "--format",
        dest="sub_format",
        choices=["table", "md", "json"],
        default=None,
        help="Output format (table | md | json; default: table)",
    )

    parser = argparse.ArgumentParser(
        prog="arkham_cli.py",
        description="Offline Arkham Horror LCG library CLI querying data/arkham_library.sqlite.",
    )
    parser.add_argument(
        "--format",
        dest="top_format",
        choices=["table", "md", "json"],
        default=None,
        help="Output format (table | md | json; default: table)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # cards
    p_cards = sub.add_parser("cards", parents=[fmt_parent], help="Search and filter cards.")
    p_cards.add_argument("query", nargs="*", help="Search keywords (code, name, traits, text)")
    p_cards.add_argument("--cycle", help="Cycle code or name")
    p_cards.add_argument("--pack", help="Pack code or name")
    p_cards.add_argument("--faction", help="Faction code or Chinese name (or dual)")
    p_cards.add_argument("--type", help="Card type code or Chinese name")
    p_cards.add_argument("--xp", help="XP integer or range (e.g. 0, 2, 0-2, 3+)")
    p_cards.add_argument("--keyword", help="Keyword slug, English name, or Chinese name/alias")
    p_cards.add_argument("--trait", help="Trait substring (Chinese or English)")
    p_cards.add_argument("--taboo", help="Apply taboo version (e.g. 2.5)")
    p_cards.add_argument("--spoilers", action="store_true", help="Include encounter/scenario cards")
    p_cards.add_argument("--limit", type=int, default=20, help="Max results (default: 20, 0=all)")
    p_cards.add_argument("--offset", type=int, default=0, help="Result offset (default: 0)")
    p_cards.set_defaults(func=cmd_cards)

    # card
    p_card = sub.add_parser("card", parents=[fmt_parent], help="Show full details for one card code.")
    p_card.add_argument("code", help="Exact card code (e.g. 01016)")
    p_card.add_argument("--taboo", help="Show diff for taboo version (e.g. 2.5)")
    p_card.set_defaults(func=cmd_card)

    # investigators
    p_invs = sub.add_parser("investigators", parents=[fmt_parent], help="List investigators.")
    p_invs.add_argument("query", nargs="*", help="Filter by code, name, or trait")
    p_invs.add_argument("--main-only", action="store_true", help="Core non-alt/non-dup/non-encounter investigators only")
    p_invs.add_argument("--faction", help="Filter by faction")
    p_invs.add_argument("--cycle", help="Filter by cycle")
    p_invs.add_argument("--spoilers", action="store_true", help="Include encounter/scenario investigators")
    p_invs.add_argument("--limit", type=int, default=0, help="Max results (default: 0=all)")
    p_invs.add_argument("--offset", type=int, default=0, help="Offset (default: 0)")
    p_invs.set_defaults(func=cmd_investigators)

    # investigator
    p_inv = sub.add_parser("investigator", parents=[fmt_parent], help="Show full investigator sheet & signature cards.")
    p_inv.add_argument("query", nargs="+", help="Investigator code or name")
    p_inv.add_argument("--all", action="store_true", help="Show all matching variants instead of primary + summary")
    p_inv.set_defaults(func=cmd_investigator)

    # keywords
    p_kws = sub.add_parser("keywords", parents=[fmt_parent], help="List official keywords & designators.")
    p_kws.add_argument("query", nargs="*", help="Optional keyword filter")
    p_kws.add_argument("--category", choices=["core", "deckbuilding", "expansion", "season2", "action", "trigger"], help="Filter by category")
    p_kws.set_defaults(func=cmd_keywords)

    # keyword
    p_kw = sub.add_parser("keyword", parents=[fmt_parent], help="Show keyword rule & matching cards.")
    p_kw.add_argument("query", nargs="+", help="Keyword slug, English name, or Chinese name/alias")
    p_kw.add_argument("--spoilers", action="store_true", help="Show encounter/scenario cards")
    p_kw.add_argument("--limit", type=int, default=50, help="Max cards per list (default: 50, 0=all)")
    p_kw.set_defaults(func=cmd_keyword)

    # rules
    p_rules = sub.add_parser("rules", parents=[fmt_parent], help="Search Rules Reference entries.")
    p_rules.add_argument("query", nargs="*", help="Search terms")
    p_rules.add_argument("--section", choices=["intro", "glossary", "appendix"], help="Filter by section")
    p_rules.add_argument("--letter", help="Glossary letter (A-Z)")
    p_rules.add_argument("--limit", type=int, default=50, help="Max results (default: 50, 0=all)")
    p_rules.add_argument("--offset", type=int, default=0, help="Offset (default: 0)")
    p_rules.set_defaults(func=cmd_rules)

    # rule
    p_rule = sub.add_parser("rule", parents=[fmt_parent], help="Show full Chinese Rules Reference entry.")
    p_rule.add_argument("query", nargs="+", help="Rule id, slug, Chinese title, or English title")
    p_rule.set_defaults(func=cmd_rule)

    # encounters
    p_encs = sub.add_parser("encounters", parents=[fmt_parent], help="List encounter sets.")
    p_encs.add_argument("query", nargs="*", help="Optional encounter set name/code filter")
    p_encs.add_argument("--cycle", help="Filter by cycle")
    p_encs.add_argument("--pack", help="Filter by pack")
    p_encs.add_argument("--spoilers", action="store_true", help="Include card lists in JSON output")
    p_encs.add_argument("--limit", type=int, default=0, help="Max encounter sets (default: 0=all)")
    p_encs.add_argument("--offset", type=int, default=0, help="Offset (default: 0)")
    p_encs.set_defaults(func=cmd_encounters)

    # encounter
    p_enc = sub.add_parser("encounter", parents=[fmt_parent], help="Show cards in an encounter set (requires --spoilers).")
    p_enc.add_argument("code", nargs="+", help="Encounter set code or name")
    p_enc.add_argument("--spoilers", action="store_true", help="Reveal encounter cards (hidden by default)")
    p_enc.set_defaults(func=cmd_encounter)

    # taboo
    p_taboo = sub.add_parser("taboo", parents=[fmt_parent], help="List taboo sets or inspect a taboo version.")
    p_taboo.add_argument("version", nargs="?", help="Taboo version (e.g. 2.5)")
    p_taboo.add_argument("--kind", choices=["mutated", "chained", "unchained", "forbidden"], help="Filter by taboo kind")
    p_taboo.add_argument("--faction", help="Filter by faction")
    p_taboo.set_defaults(func=cmd_taboo)

    # stats
    p_stats = sub.add_parser("stats", parents=[fmt_parent], help="Show dataset and database statistics.")
    p_stats.set_defaults(func=cmd_stats)

    return parser


def main(argv: list[str] | None = None) -> int:
    ensure_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    fmt = args.sub_format or args.top_format or "table"

    try:
        conn = open_db()
    except FileNotFoundError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    try:
        return args.func(args, conn, fmt)
    except ValueError as exc:
        if fmt == "json":
            print_json({"error": str(exc)})
        else:
            print(f"Error: {exc}", file=sys.stderr)
        return 2
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())

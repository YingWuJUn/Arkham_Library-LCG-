#!/usr/bin/env python3
"""ArkhamLibrary agent interface: card, rules and deck lookups for LLM players.

One core (`Library`) with three ways in, all standard-library only:

  * Python:  from arkham_agent import Library; Library().card("01016")
  * CLI:     python -X utf8 tools/arkham_agent.py card 01016
  * MCP:     python -X utf8 tools/arkham_agent.py mcp        (stdio JSON-RPC server)

Answers are compact JSON meant to be pasted into a prompt, not the rich Markdown the
human CLI (tools/arkham_cli.py) prints.

Fair play: encounter and scenario cards are hidden unless the caller opts in. A harness
that referees a game can reveal single cards as they come into play by listing their
codes in an allow file (see `--allow-file`); `--spoilers` shows everything.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path
from typing import Any, Iterable

LIB_ROOT = Path(__file__).resolve().parent.parent
DB_PATH = LIB_ROOT / "data" / "arkham_library.sqlite"
CLIENT_VALIDATOR = LIB_ROOT / "tools" / "deck_validator.mjs"
OFFLINE_RULES = LIB_ROOT / "tools" / "deck_rules_cli.mjs"

SERVER_NAME = "arkham-library"


def _read_version() -> str:
    """The version lives in package.json only."""
    try:
        return str(json.loads((LIB_ROOT / "package.json").read_text(encoding="utf-8"))["version"])
    except (OSError, ValueError, KeyError):
        return "0.0.0"


SERVER_VERSION = _read_version()
MCP_PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")

FACTION_ZH = {
    "guardian": "守护者",
    "seeker": "探求者",
    "rogue": "流浪者",
    "mystic": "潜修者",
    "survivor": "求生者",
    "neutral": "中立",
    "mythos": "神话",
}
TYPE_ZH = {
    "investigator": "调查员",
    "asset": "支援",
    "event": "事件",
    "skill": "技能",
    "treachery": "诡计",
    "enemy": "敌人",
    "location": "地点",
    "enemy_location": "敌人地点",
    "act": "场景",
    "agenda": "密谋",
    "scenario": "冒险",
    "story": "故事",
    "key": "钥匙",
}
SKILL_ZH = (
    ("skill_willpower", "意志"),
    ("skill_intellect", "智力"),
    ("skill_combat", "战力"),
    ("skill_agility", "敏捷"),
    ("skill_wild", "狂野"),
)
# Same presets as web/deck_rules.js PACK_PRESETS.
POOL_PRESETS = {
    "phase1": ["core", "rcore", "nat", "har", "win", "jac", "ste"],
    "core_only": ["core", "rcore"],
}

_PLACEHOLDER_RE = re.compile(r"\{\{(?:KW|RULE):[^|}]*\|([^}]*)\}\}")
_BARE_PLACEHOLDER_RE = re.compile(r"\{\{(?:KW|RULE):([^}]*)\}\}")
_HTML_TAG_RE = re.compile(r"</?[a-zA-Z][^>]*>")


class LookupError_(Exception):
    """A lookup that cannot be answered; the message is safe to show to the model."""


def clean_text(tpl: str | None, fallback: str | None = None) -> str | None:
    """Card/rule text without Markdown link scaffolding or HTML tags."""
    src = tpl if tpl else fallback
    if not src:
        return None
    out = _PLACEHOLDER_RE.sub(r"\1", src)
    out = _BARE_PLACEHOLDER_RE.sub(r"\1", out)
    out = _HTML_TAG_RE.sub("", out)
    return out.strip() or None


def resolve_pool(pool: str | Iterable[str] | None) -> list[str] | None:
    """Pack codes for a pool preset name, a comma list, or a list; None means every pack."""
    if not pool:
        return None
    if isinstance(pool, str):
        key = pool.strip()
        if key in ("", "all"):
            return None
        if key in POOL_PRESETS:
            return list(POOL_PRESETS[key])
        return [p.strip() for p in key.split(",") if p.strip()]
    return [str(p).strip() for p in pool if str(p).strip()]


class Library:
    """Read-only lookups over data/arkham_library.sqlite with spoiler protection."""

    def __init__(
        self,
        db_path: str | os.PathLike[str] | None = None,
        *,
        spoilers: bool = False,
        allow_codes: Iterable[str] = (),
        allow_file: str | os.PathLike[str] | None = None,
    ) -> None:
        path = Path(db_path) if db_path else DB_PATH
        if not path.exists():
            raise FileNotFoundError(f"ArkhamLibrary database not found: {path}")
        self._conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self.spoilers = bool(spoilers)
        self._allow_static = {str(c).strip() for c in allow_codes if str(c).strip()}
        self._allow_file = Path(allow_file) if allow_file else None
        self._allow_file_sig: tuple[float, int] | None = None
        self._allow_file_codes: set[str] = set()
        self._kw_names: dict[str, str] | None = None

    def close(self) -> None:
        self._conn.close()

    # ------------------------------------------------------------------ fair play

    def allowed_codes(self) -> set[str]:
        """Encounter-card codes the caller has revealed (static list plus the allow file)."""
        if self._allow_file is not None:
            try:
                st = self._allow_file.stat()
                sig = (st.st_mtime, st.st_size)
            except OSError:
                sig, self._allow_file_codes = None, set()
            else:
                if sig != self._allow_file_sig:
                    self._allow_file_codes = self._read_allow_file(self._allow_file)
            self._allow_file_sig = sig
        return self._allow_static | self._allow_file_codes

    @staticmethod
    def _read_allow_file(path: Path) -> set[str]:
        try:
            raw = path.read_text(encoding="utf-8-sig").strip()
        except OSError:
            return set()
        if not raw:
            return set()
        if raw[0] in "[{":
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                return set()
            if isinstance(data, dict):
                data = data.get("codes", [])
            return {str(c).strip() for c in data if str(c).strip()} if isinstance(data, list) else set()
        return {tok for tok in re.split(r"[\s,]+", raw) if tok and not tok.startswith("#")}

    def _visible(self, row: sqlite3.Row) -> bool:
        return self.spoilers or not row["is_encounter"] or row["code"] in self.allowed_codes()

    # ---------------------------------------------------------------------- cards

    def _keyword_names(self) -> dict[str, str]:
        if self._kw_names is None:
            self._kw_names = {
                r["slug"]: r["name_zh"] or r["slug"] for r in self._conn.execute("SELECT slug, name_zh FROM keywords")
            }
        return self._kw_names

    def _brief(self, row: sqlite3.Row) -> dict[str, Any]:
        out: dict[str, Any] = {"code": row["code"], "name": row["name"]}
        if row["subname"]:
            out["subname"] = row["subname"]
        out["type"] = TYPE_ZH.get(row["type_code"], row["type_code"])
        out["faction"] = self._factions(row)
        if row["xp"] is not None:
            out["xp"] = row["xp"]
        if row["cost"] is not None:
            out["cost"] = row["cost"]
        out["pack"] = row["pack_code"]
        return out

    @staticmethod
    def _factions(row: sqlite3.Row) -> str:
        codes = [row["faction_code"], row["faction2_code"], row["faction3_code"]]
        return "/".join(FACTION_ZH.get(c, c) for c in codes if c)

    def _card_dict(self, row: sqlite3.Row, taboo: str | None = None) -> dict[str, Any]:
        out = self._brief(row)
        if row["real_name"] and row["real_name"] != row["name"]:
            out["name_en"] = row["real_name"]
        if row["is_encounter"]:
            out["encounter_set"] = row["encounter_code"]
        if row["traits"]:
            out["traits"] = row["traits"]
        if row["slot"]:
            out["slot"] = row["slot"]

        skills = {zh: row[col] for col, zh in SKILL_ZH if row[col]}
        if skills:
            out["skills" if row["type_code"] == "investigator" else "icons"] = skills

        for key, col in (("health", "health"), ("sanity", "sanity")):
            if row[col] is not None:
                out[key] = f"{row[col]}×人数" if col == "health" and row["health_per_investigator"] else row[col]
        if row["type_code"] in ("enemy", "enemy_location"):
            enemy = {}
            for zh, col, per in (
                ("fight", "enemy_fight", "enemy_fight_per_investigator"),
                ("evade", "enemy_evade", "enemy_evade_per_investigator"),
            ):
                if row[col] is not None:
                    enemy[zh] = f"{row[col]}×人数" if row[per] else row[col]
            for zh, col in (("damage", "enemy_damage"), ("horror", "enemy_horror")):
                if row[col]:
                    enemy[zh] = row[col]
            if enemy:
                out["enemy"] = enemy
        if row["shroud"] is not None:
            out["shroud"] = f"{row['shroud']}×人数" if row["shroud_per_investigator"] else row["shroud"]
        if row["clues"] is not None:
            out["clues"] = row["clues"] if row["clues_fixed"] else f"{row['clues']}×人数"
        if row["doom"] is not None:
            out["doom"] = f"{row['doom']}×人数" if row["doom_per_investigator"] else row["doom"]
        for key in ("stage", "victory", "vengeance"):
            if row[key] is not None:
                out[key] = row[key]
        if row["deck_limit"] is not None and row["type_code"] != "investigator" and not row["is_encounter"]:
            out["deck_limit"] = row["deck_limit"]

        flags = [zh for col, zh in (
            ("is_unique", "独特"), ("permanent", "永久"), ("exceptional", "卓越"), ("myriad", "无数"), ("exile", "放逐"),
        ) if row[col]]
        if flags:
            out["flags"] = flags

        names = self._keyword_names()
        try:
            slugs = json.loads(row["keywords_json"] or "[]")
        except json.JSONDecodeError:
            slugs = []
        if slugs:
            out["keywords"] = [names.get(s, s) for s in slugs]

        text = clean_text(row["text_md_tpl"], row["text"]) or clean_text(row["text_en_md"], row["real_text"])
        if text:
            out["text"] = text
        if row["back_name"] and row["back_name"] != row["name"]:
            out["back_name"] = row["back_name"]
        back = clean_text(row["back_text_md_tpl"], row["back_text"]) or clean_text(
            row["back_text_en_md"], row["real_back_text"]
        )
        if back:
            out["back_text"] = back
        cust = clean_text(row["customization_text_md_tpl"], row["customization_text"])
        if cust:
            out["customization_text"] = cust

        if taboo and taboo != "off":
            entry = self._conn.execute(
                "SELECT * FROM taboo_entries WHERE card_code = ? AND taboo_version = ?", (row["code"], taboo)
            ).fetchone()
            if entry:
                tab: dict[str, Any] = {"version": taboo}
                if entry["taboo_xp"]:
                    tab["xp_change"] = entry["taboo_xp"]
                    tab["effective_xp"] = entry["effective_xp"]
                if entry["deck_limit"] is not None:
                    tab["deck_limit"] = entry["deck_limit"]
                if entry["exceptional"]:
                    tab["exceptional"] = True
                change = clean_text(entry["text_md_tpl"], entry["taboo_text_change"])
                if change:
                    tab["text"] = change
                out["taboo"] = tab
        return out

    def _find_cards(self, query: str) -> list[sqlite3.Row]:
        q = query.strip()
        if not q:
            return []
        cur = self._conn.execute
        rows = cur("SELECT * FROM cards WHERE code = ? COLLATE NOCASE", (q.lstrip("#"),)).fetchall()
        if rows:
            return rows
        rows = cur(
            "SELECT * FROM cards WHERE (name = ?1 COLLATE NOCASE OR real_name = ?1 COLLATE NOCASE) "
            "AND duplicate_of_code IS NULL ORDER BY is_encounter, xp, code",
            (q,),
        ).fetchall()
        if rows:
            return rows
        like = f"%{_like_escape(q)}%"
        return cur(
            "SELECT * FROM cards WHERE (name LIKE ?1 ESCAPE '\\' OR real_name LIKE ?1 ESCAPE '\\' "
            "OR subname LIKE ?1 ESCAPE '\\') AND duplicate_of_code IS NULL ORDER BY is_encounter, xp, code LIMIT 60",
            (like,),
        ).fetchall()

    def card(self, query: str, taboo: str | None = None) -> dict[str, Any]:
        """Look one card up by code or by Chinese/English name.

        Returns {"card": {...}} for a single hit, {"cards": [...]} for up to three hits
        (e.g. level 0 and level 2 of the same name), or {"matches": [...]} with brief
        rows to pick a code from.
        """
        rows = self._find_cards(str(query))
        visible = [r for r in rows if self._visible(r)]
        if not visible:
            if rows:
                raise LookupError_(
                    f"「{query}」是遭遇/剧本卡，尚未在本局公开，不能查看（防剧透）。"
                )
            raise LookupError_(f"没有找到卡牌「{query}」。可改用 card_search 按文字搜索。")
        if len(visible) == 1:
            return {"card": self._card_dict(visible[0], taboo)}
        if len(visible) <= 3:
            return {"cards": [self._card_dict(r, taboo) for r in visible]}
        return {
            "matches": [self._brief(r) for r in visible[:30]],
            "note": f"共 {len(visible)} 张同名或近似卡，请用编号再查。",
        }

    def cards(self, codes: Iterable[str], taboo: str | None = None) -> dict[str, Any]:
        """Batch lookup by exact code, for a harness that injects card text into a prompt."""
        found: dict[str, Any] = {}
        hidden: list[str] = []
        missing: list[str] = []
        for code in codes:
            code = str(code).strip()
            row = self._conn.execute("SELECT * FROM cards WHERE code = ?", (code,)).fetchone()
            if row is None:
                missing.append(code)
            elif not self._visible(row):
                hidden.append(code)
            else:
                found[code] = self._card_dict(row, taboo)
        out: dict[str, Any] = {"cards": found}
        if hidden:
            out["hidden"] = hidden
        if missing:
            out["missing"] = missing
        return out

    def search_cards(
        self,
        text: str | None = None,
        *,
        faction: str | None = None,
        type: str | None = None,  # noqa: A002 - mirrors the tool argument name
        trait: str | None = None,
        slot: str | None = None,
        keyword: str | None = None,
        xp_min: int | None = None,
        xp_max: int | None = None,
        cost_max: int | None = None,
        pool: str | Iterable[str] | None = None,
        investigator: str | None = None,
        limit: int = 20,
    ) -> dict[str, Any]:
        """Filtered card search. `investigator` keeps only cards that investigator may include."""
        where: list[str] = []
        params: list[Any] = []

        if text:
            like = f"%{_like_escape(text.strip())}%"
            where.append(
                "(name LIKE ? ESCAPE '\\' OR real_name LIKE ? ESCAPE '\\' OR traits LIKE ? ESCAPE '\\' "
                "OR text LIKE ? ESCAPE '\\' OR real_text LIKE ? ESCAPE '\\' OR code = ?)"
            )
            params += [like, like, like, like, like, text.strip()]
        if faction:
            code = _reverse(FACTION_ZH, faction)
            where.append("(faction_code = ? OR faction2_code = ? OR faction3_code = ?)")
            params += [code, code, code]
        if type:
            where.append("type_code = ?")
            params.append(_reverse(TYPE_ZH, type))
        if trait:
            like = f"%{_like_escape(trait.strip())}%"
            where.append("(traits LIKE ? ESCAPE '\\' OR real_traits LIKE ? ESCAPE '\\')")
            params += [like, like]
        if slot:
            like = f"%{_like_escape(slot.strip())}%"
            where.append("(slot LIKE ? ESCAPE '\\' OR real_slot LIKE ? ESCAPE '\\')")
            params += [like, like]
        if keyword:
            kw = self._resolve_keyword(keyword)
            if kw is None:
                raise LookupError_(f"没有找到关键词「{keyword}」。")
            where.append("code IN (SELECT card_code FROM card_keywords WHERE keyword_slug = ?)")
            params.append(kw["slug"])
        if xp_min is not None:
            where.append("xp >= ?")
            params.append(int(xp_min))
        if xp_max is not None:
            where.append("xp <= ?")
            params.append(int(xp_max))
        if cost_max is not None:
            where.append("cost <= ?")
            params.append(int(cost_max))

        packs = resolve_pool(pool)
        legal: set[str] | None = None
        if investigator:
            inv = self._resolve_investigator(investigator)
            legal = set(self._legal_codes(inv["code"], packs))
            # Legality already accounts for the pool (signature cards stay legal outside it).
        elif packs:
            where.append(f"pack_code IN ({','.join('?' * len(packs))})")
            params += packs

        sql = "SELECT * FROM cards"
        if where:
            sql += " WHERE " + " AND ".join(where)
        sql += " ORDER BY is_encounter, faction_code, xp, cost, code"
        rows = self._conn.execute(sql, params).fetchall()

        seen: set[tuple[Any, ...]] = set()
        hits: list[sqlite3.Row] = []
        for r in rows:
            if not self._visible(r):
                continue
            if legal is not None and r["code"] not in legal:
                continue
            # Reprints share name/subname/level; show each printing once.
            key = (r["real_name"] or r["name"], r["real_subname"] or r["subname"], r["xp"], r["type_code"])
            if key in seen:
                continue
            seen.add(key)
            hits.append(r)

        limit = max(1, min(int(limit or 20), 100))
        out: dict[str, Any] = {"total": len(hits), "results": [self._brief(r) for r in hits[:limit]]}
        if len(hits) > limit:
            out["note"] = f"只显示前 {limit} 张，请加条件缩小范围。"
        return out

    # ---------------------------------------------------------------- investigators

    def _resolve_investigator(self, query: str) -> sqlite3.Row:
        q = str(query).strip()
        row = self._conn.execute(
            "SELECT * FROM cards WHERE type_code = 'investigator' AND code = ?", (q,)
        ).fetchone()
        if row is None:
            like = f"%{_like_escape(q)}%"
            row = self._conn.execute(
                "SELECT * FROM cards WHERE type_code = 'investigator' AND is_encounter = 0 "
                "AND (name LIKE ?1 ESCAPE '\\' OR real_name LIKE ?1 ESCAPE '\\') "
                "ORDER BY is_core_investigator DESC, code LIMIT 1",
                (like,),
            ).fetchone()
        if row is None:
            raise LookupError_(f"没有找到调查员「{query}」。")
        return row

    def _legal_codes(self, investigator_code: str, packs: list[str] | None) -> list[str]:
        payload: dict[str, Any] = {"investigator_code": investigator_code}
        if packs:
            payload["meta"] = {"card_pool": ",".join(packs)}
        res = _run_node(OFFLINE_RULES, "legal", payload)
        if not res.get("ok"):
            raise LookupError_(str(res.get("error") or "无法计算该调查员的可用卡牌。"))
        return list(res.get("codes") or [])

    # ---------------------------------------------------------------------- rules

    def rule(self, query: str, max_chars: int = 4000) -> dict[str, Any]:
        """Best-matching Rules Reference entry, plus the titles of other candidates."""
        q = str(query).strip()
        if not q:
            raise LookupError_("请给出要查的规则名。")
        like = f"%{_like_escape(q)}%"
        cur = self._conn.execute
        rows = cur(
            "SELECT * FROM rules WHERE slug = ?1 COLLATE NOCASE OR id = ?1 COLLATE NOCASE "
            "OR title_zh = ?1 OR title_en = ?1 COLLATE NOCASE ORDER BY order_num",
            (q,),
        ).fetchall()
        if not rows:
            rows = cur(
                "SELECT * FROM rules WHERE title_zh LIKE ?1 ESCAPE '\\' OR title_en LIKE ?1 ESCAPE '\\' "
                "ORDER BY length(title_zh), order_num",
                (like,),
            ).fetchall()
        if not rows:
            rows = cur(
                "SELECT * FROM rules WHERE body_md_zh LIKE ?1 ESCAPE '\\' OR summary_zh LIKE ?1 ESCAPE '\\' "
                "ORDER BY order_num",
                (like,),
            ).fetchall()
        if not rows:
            raise LookupError_(f"规则参考里没有找到「{query}」。")
        top = rows[0]
        body = clean_text(top["body_md_zh"]) or ""
        out: dict[str, Any] = {
            "rule": {
                "id": top["slug"],
                "title": top["title_zh"],
                "title_en": top["title_en"],
                "text": body if len(body) <= max_chars else body[:max_chars] + "……（已截断）",
            }
        }
        if top["season2_notes"]:
            out["rule"]["season2_notes"] = clean_text(top["season2_notes"])
        if len(rows) > 1:
            out["other_matches"] = [{"id": r["slug"], "title": r["title_zh"]} for r in rows[1:13]]
        return out

    def _resolve_keyword(self, query: str) -> sqlite3.Row | None:
        q = str(query).strip()
        cur = self._conn.execute
        row = cur(
            "SELECT * FROM keywords WHERE slug = ?1 COLLATE NOCASE OR name_zh = ?1 OR name_en = ?1 COLLATE NOCASE",
            (q,),
        ).fetchone()
        if row is None:
            like = f"%{_like_escape(q)}%"
            row = cur(
                "SELECT * FROM keywords WHERE name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\' "
                "OR aliases_zh_json LIKE ?1 ESCAPE '\\' ORDER BY length(name_zh) LIMIT 1",
                (like,),
            ).fetchone()
        return row

    def keyword(self, query: str) -> dict[str, Any]:
        """Rules for one keyword or action/trigger designator (e.g. 猎手, 快速, 强制)."""
        row = self._resolve_keyword(query)
        if row is None:
            raise LookupError_(f"没有找到关键词「{query}」。")
        out: dict[str, Any] = {"slug": row["slug"], "name": row["name_zh"], "name_en": row["name_en"]}
        for key, col in (
            ("summary", "summary_zh"),
            ("rules", "rules_zh"),
            ("pitfalls", "pitfalls_zh"),
            ("season2_notes", "season2_notes"),
        ):
            val = clean_text(row[col])
            if val:
                out[key] = val
        return {"keyword": out}

    # ---------------------------------------------------------------------- decks

    def validate_deck(
        self, deck: dict[str, Any], *, pool: str | Iterable[str] | None = None, engine: str = "auto"
    ) -> dict[str, Any]:
        """Check a deck ({investigator_code, slots, ...}) against deckbuilding rules.

        engine="client" uses the game client's own engine (authoritative, needs the client
        next to this library or ARKHAM_CLIENT_ASSETS); "offline" uses the bundled rules;
        "auto" prefers the client and falls back to offline.
        """
        deck = _with_pool(deck, pool)
        used, res = self._run_deck_engine("validate", {"deck": deck}, engine)
        validation = res.get("validation") or {}
        out: dict[str, Any] = {"engine": used, "valid": bool(validation.get("valid")), "validation": validation}
        if res.get("summary") is not None:
            out["summary"] = res["summary"]
        if resolve_pool(pool):
            # The deck builder only warns about cards outside the chosen pool. A caller that
            # names a pool means it as a hard limit, so those cards make the deck invalid here.
            offline = validation if used == "offline" else (
                _run_node(OFFLINE_RULES, "validate", {"deck": deck}).get("validation") or {}
            )
            outside = [
                {"codes": w.get("codes", []), "message": w.get("message", "")}
                for w in offline.get("warnings") or []
                if w.get("type") == "OUTSIDE_CARD_POOL"
            ]
            if outside:
                out["valid"] = False
                out["outside_pool"] = outside
        return out

    def upgrade_cost(self, prev: dict[str, Any], next: dict[str, Any], *, engine: str = "auto") -> dict[str, Any]:  # noqa: A002
        """Experience needed to turn deck `prev` into deck `next`."""
        used, res = self._run_deck_engine("upgrade", {"prev": prev, "next": next}, engine)
        return {"engine": used, "upgrade": res.get("upgrade")}

    def _run_deck_engine(self, cmd: str, payload: dict[str, Any], engine: str) -> tuple[str, dict[str, Any]]:
        if engine not in ("auto", "client", "offline"):
            raise LookupError_("engine 只能是 auto、client 或 offline。")
        if engine in ("auto", "client"):
            if client_engine_available():
                res = _run_node(CLIENT_VALIDATOR, cmd, payload)
                if res.get("ok"):
                    return "client", res
                if engine == "client":
                    raise LookupError_(str(res.get("error") or "客户端牌组引擎出错。"))
            elif engine == "client":
                raise LookupError_("没有找到游戏客户端的牌组引擎，可设置环境变量 ARKHAM_CLIENT_ASSETS。")
        res = _run_node(OFFLINE_RULES, cmd, payload)
        if not res.get("ok"):
            raise LookupError_(str(res.get("error") or "离线牌组规则出错。"))
        return "offline", res


# ------------------------------------------------------------------------- helpers


def _like_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _reverse(mapping: dict[str, str], value: str) -> str:
    """Accept either the code ('guardian') or its Chinese label ('守护者')."""
    v = str(value).strip()
    low = v.lower()
    if low in mapping:
        return low
    for code, zh in mapping.items():
        if zh == v:
            return code
    return low


def _with_pool(deck: dict[str, Any], pool: str | Iterable[str] | None) -> dict[str, Any]:
    packs = resolve_pool(pool)
    if not packs:
        return deck
    out = dict(deck)
    meta = out.get("meta")
    if isinstance(meta, str):
        try:
            meta = json.loads(meta) if meta.strip() else {}
        except json.JSONDecodeError:
            meta = {}
    meta = dict(meta) if isinstance(meta, dict) else {}
    meta["card_pool"] = ",".join(packs)
    out["meta"] = meta
    return out


_client_engine_cache: bool | None = None


def client_engine_available(force: bool = False) -> bool:
    global _client_engine_cache
    if _client_engine_cache is None or force:
        try:
            _client_engine_cache = bool(_run_node(CLIENT_VALIDATOR, "check", None).get("available"))
        except LookupError_:
            _client_engine_cache = False
    return _client_engine_cache


def _run_node(script: Path, cmd: str, payload: dict[str, Any] | None) -> dict[str, Any]:
    node = shutil.which("node")
    if not node:
        raise LookupError_("牌组校验需要 Node.js，但没有找到 node 命令。")
    try:
        proc = subprocess.run(
            [node, str(script), cmd],
            input=json.dumps(payload, ensure_ascii=False) if payload is not None else "",
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(LIB_ROOT),
            timeout=30,
        )
    except subprocess.TimeoutExpired as exc:
        raise LookupError_("牌组校验超时。") from exc
    lines = (proc.stdout or "").strip().splitlines()
    if not lines:
        raise LookupError_((proc.stderr or "").strip()[:300] or f"node 退出码 {proc.returncode}")
    try:
        return json.loads(lines[-1])
    except json.JSONDecodeError as exc:
        raise LookupError_(f"牌组校验输出无法解析：{lines[-1][:200]}") from exc


# ----------------------------------------------------------------------- MCP server

_DECK_SCHEMA = {
    "type": "object",
    "description": "牌组：investigator_code 加 slots（卡牌编号到张数），与游戏 decks.json 里的一项相同。",
    "properties": {
        "investigator_code": {"type": "string"},
        "slots": {"type": "object", "additionalProperties": {"type": "integer"}},
        "taboo_version": {"type": "string"},
        "meta": {"type": ["object", "string"]},
    },
    "required": ["investigator_code", "slots"],
}
_POOL_PROP = {
    "type": "string",
    "description": "卡池：phase1（基础游戏加五个调查员起始牌组）、core_only、all，或逗号分隔的扩充包代码。",
}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "card_lookup",
        "description": "按编号或中英文卡名查一张卡的完整信息（费用、等级、图标、卡面文字）。"
        "未公开的遭遇卡和剧本卡不会返回。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "卡牌编号（如 01016）或卡名（如 闪躲）。"},
                "taboo": {"type": "string", "description": "可选，禁限表版本号，如 2.5。"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "card_search",
        "description": "按条件搜索玩家卡，返回简表（编号、卡名、类型、职阶、等级、费用）。"
        "给出 investigator 时只列该调查员能放进牌组的卡，适合组牌和升级时找候选。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "在卡名、特性、卡面文字里查找的词。"},
                "faction": {"type": "string", "description": "职阶，如 守护者 或 guardian。"},
                "type": {"type": "string", "description": "类型，如 支援、事件、技能。"},
                "trait": {"type": "string", "description": "特性，如 武器、法术。"},
                "slot": {"type": "string", "description": "槽位，如 手部、盟友。"},
                "keyword": {"type": "string", "description": "关键词，如 快速。"},
                "xp_min": {"type": "integer"},
                "xp_max": {"type": "integer"},
                "cost_max": {"type": "integer"},
                "pool": _POOL_PROP,
                "investigator": {"type": "string", "description": "调查员编号或名字。"},
                "limit": {"type": "integer", "description": "最多返回几张，默认 20，上限 100。"},
            },
        },
    },
    {
        "name": "rules_lookup",
        "description": "查官方规则参考（Rules Reference）的条目，如 借机攻击、技能检定、交战。",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string", "description": "规则名或要查的词。"}},
            "required": ["query"],
        },
    },
    {
        "name": "keyword_lookup",
        "description": "查关键词或行动、触发标识的规则，如 猎手、快速、使用、强制。",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
    },
    {
        "name": "deck_validate",
        "description": "检查一副牌组是否合法（张数、职阶与等级限制、必带卡、卡池）。",
        "inputSchema": {
            "type": "object",
            "properties": {"deck": _DECK_SCHEMA, "pool": _POOL_PROP},
            "required": ["deck"],
        },
    },
    {
        "name": "deck_upgrade_cost",
        "description": "计算把旧牌组改成新牌组要花多少经验。",
        "inputSchema": {
            "type": "object",
            "properties": {"prev": _DECK_SCHEMA, "next": _DECK_SCHEMA},
            "required": ["prev", "next"],
        },
    },
]


def call_tool(lib: Library, name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "card_lookup":
        return lib.card(_req(args, "query"), args.get("taboo"))
    if name == "card_search":
        return lib.search_cards(
            args.get("text"),
            faction=args.get("faction"),
            type=args.get("type"),
            trait=args.get("trait"),
            slot=args.get("slot"),
            keyword=args.get("keyword"),
            xp_min=args.get("xp_min"),
            xp_max=args.get("xp_max"),
            cost_max=args.get("cost_max"),
            pool=args.get("pool"),
            investigator=args.get("investigator"),
            limit=args.get("limit") or 20,
        )
    if name == "rules_lookup":
        return lib.rule(_req(args, "query"))
    if name == "keyword_lookup":
        return lib.keyword(_req(args, "query"))
    if name == "deck_validate":
        return lib.validate_deck(_req_obj(args, "deck"), pool=args.get("pool"))
    if name == "deck_upgrade_cost":
        return lib.upgrade_cost(_req_obj(args, "prev"), _req_obj(args, "next"))
    raise LookupError_(f"未知工具：{name}")


def _req(args: dict[str, Any], key: str) -> str:
    val = args.get(key)
    if val is None or str(val).strip() == "":
        raise LookupError_(f"缺少参数 {key}。")
    return str(val)


def _req_obj(args: dict[str, Any], key: str) -> dict[str, Any]:
    val = args.get(key)
    if isinstance(val, str):
        try:
            val = json.loads(val)
        except json.JSONDecodeError as exc:
            raise LookupError_(f"参数 {key} 不是合法 JSON。") from exc
    if not isinstance(val, dict):
        raise LookupError_(f"缺少参数 {key}，或它不是对象。")
    return val


def _dump(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def handle_mcp_message(lib: Library, msg: Any) -> dict[str, Any] | None:
    """Answer one JSON-RPC message; notifications return None."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    method = msg.get("method")
    msg_id = msg.get("id")
    if method is None or "id" not in msg:
        return None  # a response or a notification: nothing to answer
    params = msg.get("params") if isinstance(msg.get("params"), dict) else {}

    def ok(result: dict[str, Any]) -> dict[str, Any]:
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    if method == "initialize":
        wanted = params.get("protocolVersion")
        version = wanted if wanted in MCP_PROTOCOL_VERSIONS else MCP_PROTOCOL_VERSIONS[0]
        return ok(
            {
                "protocolVersion": version,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                "instructions": "诡镇奇谈卡牌版官方卡牌、规则与牌组校验查询。未公开的遭遇卡不会返回。",
            }
        )
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": TOOLS})
    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        if not any(t["name"] == name for t in TOOLS):
            return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": -32602, "message": f"Unknown tool: {name}"}}
        try:
            payload, is_error = call_tool(lib, str(name), args), False
        except LookupError_ as exc:
            payload, is_error = {"error": str(exc)}, True
        except Exception as exc:  # keep the server alive; report the failure to the model
            payload, is_error = {"error": f"{type(exc).__name__}: {exc}"}, True
        return ok({"content": [{"type": "text", "text": _dump(payload)}], "isError": is_error})
    return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}


def serve_mcp(lib: Library) -> int:
    """MCP stdio transport: one JSON-RPC message per line on stdin/stdout."""
    stdin = sys.stdin.buffer
    stdout = sys.stdout.buffer
    for raw in stdin:
        line = raw.decode("utf-8", errors="replace").strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            resp: Any = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            if isinstance(msg, list):
                answers = [a for a in (handle_mcp_message(lib, m) for m in msg) if a is not None]
                resp = answers or None
            else:
                resp = handle_mcp_message(lib, msg)
        if resp is not None:
            stdout.write((json.dumps(resp, ensure_ascii=False) + "\n").encode("utf-8"))
            stdout.flush()
    return 0


# ------------------------------------------------------------------------------ CLI


def _read_json_arg(value: str) -> dict[str, Any]:
    """A JSON object given inline, as @file, or '-' for stdin."""
    if value == "-":
        raw = sys.stdin.read()
    elif value.startswith("@"):
        raw = Path(value[1:]).read_text(encoding="utf-8-sig")
    else:
        raw = value
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise LookupError_("需要一个 JSON 对象。")
    return data


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="arkham_agent.py",
        description="ArkhamLibrary lookups for AI agents (compact JSON). Use the 'mcp' command for a stdio MCP server.",
    )
    p.add_argument("--db", help="Path to arkham_library.sqlite (default: data/arkham_library.sqlite)")
    p.add_argument("--spoilers", action="store_true", help="Also show encounter and scenario cards")
    p.add_argument(
        "--allow-file",
        help="File listing encounter-card codes that are public in the current game "
        "(JSON array or whitespace-separated); re-read whenever it changes",
    )
    p.add_argument("--allow", action="append", default=[], metavar="CODE", help="Reveal one encounter card (repeatable)")
    p.add_argument("--pretty", action="store_true", help="Indent JSON output")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("card", help="Look up one card by code or name")
    s.add_argument("query")
    s.add_argument("--taboo")

    s = sub.add_parser("cards", help="Look up several cards by code")
    s.add_argument("codes", nargs="+")
    s.add_argument("--taboo")

    s = sub.add_parser("search", help="Search cards")
    s.add_argument("text", nargs="?")
    for flag in ("faction", "type", "trait", "slot", "keyword", "pool", "investigator"):
        s.add_argument(f"--{flag}")
    s.add_argument("--xp-min", type=int)
    s.add_argument("--xp-max", type=int)
    s.add_argument("--cost-max", type=int)
    s.add_argument("--limit", type=int, default=20)

    s = sub.add_parser("rule", help="Look up a Rules Reference entry")
    s.add_argument("query")

    s = sub.add_parser("keyword", help="Look up a keyword")
    s.add_argument("query")

    s = sub.add_parser("deck-validate", help="Validate a deck (JSON, @file, or - for stdin)")
    s.add_argument("deck")
    s.add_argument("--pool")
    s.add_argument("--engine", choices=("auto", "client", "offline"), default="auto")

    s = sub.add_parser("deck-upgrade", help="XP cost between two decks (JSON, @file)")
    s.add_argument("prev")
    s.add_argument("next")
    s.add_argument("--engine", choices=("auto", "client", "offline"), default="auto")

    sub.add_parser("tools", help="Print the MCP tool definitions")
    sub.add_parser("mcp", help="Run as an MCP server on stdin/stdout")
    return p


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = build_parser().parse_args(argv)
    spoilers = args.spoilers or os.environ.get("ARKHAM_AGENT_SPOILERS", "").strip() in ("1", "true", "yes")
    allow_file = args.allow_file or os.environ.get("ARKHAM_AGENT_ALLOW_FILE") or None
    lib = Library(args.db, spoilers=spoilers, allow_codes=args.allow, allow_file=allow_file)

    if args.cmd == "mcp":
        return serve_mcp(lib)

    try:
        if args.cmd == "card":
            out: Any = lib.card(args.query, args.taboo)
        elif args.cmd == "cards":
            out = lib.cards(args.codes, args.taboo)
        elif args.cmd == "search":
            out = lib.search_cards(
                args.text,
                faction=args.faction,
                type=args.type,
                trait=args.trait,
                slot=args.slot,
                keyword=args.keyword,
                xp_min=args.xp_min,
                xp_max=args.xp_max,
                cost_max=args.cost_max,
                pool=args.pool,
                investigator=args.investigator,
                limit=args.limit,
            )
        elif args.cmd == "rule":
            out = lib.rule(args.query)
        elif args.cmd == "keyword":
            out = lib.keyword(args.query)
        elif args.cmd == "deck-validate":
            out = lib.validate_deck(_read_json_arg(args.deck), pool=args.pool, engine=args.engine)
        elif args.cmd == "deck-upgrade":
            out = lib.upgrade_cost(_read_json_arg(args.prev), _read_json_arg(args.next), engine=args.engine)
        else:  # tools
            out = {"tools": TOOLS}
    except LookupError_ as exc:
        print(_dump({"error": str(exc)}))
        return 2
    except (json.JSONDecodeError, OSError) as exc:
        print(_dump({"error": f"{type(exc).__name__}: {exc}"}))
        return 2

    print(json.dumps(out, ensure_ascii=False, indent=2) if args.pretty else _dump(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

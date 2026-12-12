#!/usr/bin/env python3
"""Build compact offline JS data bundle (web/data-bundle.js) for ArkhamLibrary.

Reads normalized JSON / JSONL outputs from data/ and writes window.ARKHAM_DATA
to web/data-bundle.js so web/index.html works both via file:// double-click
and via tools/serve.py without a backend or network access.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

LIB_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = LIB_ROOT / "data"
WEB_DIR = LIB_ROOT / "web"
OUT_PATH = WEB_DIR / "data-bundle.js"
FAQ_OUT_PATH = WEB_DIR / "card-faq.js"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card_faq  # noqa: E402

# Fields retained per card in the web bundle (keeps text_md_tpl, real_text,
# stats, deckbuilding, customization, and classification while stripping redundant
# raw HTML/flavor duplicates to keep bundle size snappy).
CARD_KEEP_FIELDS = (
    "code",
    "id",
    "name",
    "real_name",
    "subname",
    "real_subname",
    "back_name",
    "real_back_name",
    "back_subname",
    "real_back_subname",
    "type_code",
    "back_type",
    "subtype_code",
    "faction_code",
    "faction2_code",
    "faction3_code",
    "pack_code",
    "cycle_code",
    "position",
    "encounter_code",
    "encounter_position",
    "is_encounter",
    "partition",
    "traits",
    "real_traits",
    "back_traits",
    "real_back_traits",
    "slot",
    "real_slot",
    "cost",
    "xp",
    "deck_limit",
    "quantity",
    "stage",
    "shroud",
    "shroud_per_investigator",
    "clues",
    "clues_fixed",
    "doom",
    "doom_per_investigator",
    "enemy_fight",
    "enemy_fight_per_investigator",
    "enemy_evade",
    "enemy_evade_per_investigator",
    "enemy_damage",
    "enemy_horror",
    "health",
    "health_per_investigator",
    "sanity",
    "skill_willpower",
    "skill_intellect",
    "skill_combat",
    "skill_agility",
    "skill_wild",
    "victory",
    "vengeance",
    "is_unique",
    "double_sided",
    "hidden",
    "permanent",
    "exceptional",
    "exile",
    "myriad",
    "starts_in_hand",
    "starts_in_play",
    "sticky_mulligan",
    "is_core_investigator",
    "text_is_fallback_en",
    "alt_art_investigator",
    "alternate_of_code",
    "duplicate_of_code",
    "reprint_of",
    "back_link_id",
    "errata_date",
    "deck_options",
    "deck_requirements",
    "side_deck_options",
    "side_deck_requirements",
    "restrictions",
    "customization_options",
    "text_md_tpl",
    "back_text_md_tpl",
    "customization_text_md_tpl",
    "real_text",
    "real_back_text",
    "real_customization_text",
    "keywords",
    "action_designators",
    "trigger_designators",
)


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line_no, raw in enumerate(fh, 1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                rows.append(json.loads(stripped))
            except json.JSONDecodeError as exc:
                raise ValueError(f"{path}:{line_no}: invalid JSONL ({exc})") from exc
    return rows


def unwrap_list(raw: Any, *candidate_keys: str) -> list[Any]:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in candidate_keys:
            val = raw.get(key)
            if isinstance(val, list):
                return val
    return []


def compact_card(card: dict[str, Any], default_is_encounter: bool) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for field in CARD_KEEP_FIELDS:
        if field not in card:
            continue
        val = card[field]
        if val is None or val == "" or val == []:
            continue
        # Keep boolean false only on is_encounter; omit false flags to save bytes.
        if val is False and field != "is_encounter":
            continue
        out[field] = val

    if "is_encounter" not in out:
        if "partition" in card:
            out["is_encounter"] = card["partition"] == "encounter"
        else:
            out["is_encounter"] = default_is_encounter

    # Fallback if text_md_tpl is missing but text_md / text is present
    if "text_md_tpl" not in out:
        fallback = card.get("text_md") or card.get("text")
        if fallback:
            out["text_md_tpl"] = fallback
    if "back_text_md_tpl" not in out:
        fallback_b = card.get("back_text_md") or card.get("back_text")
        if fallback_b:
            out["back_text_md_tpl"] = fallback_b
    if "customization_text_md_tpl" not in out:
        fallback_c = card.get("customization_text_md") or card.get("customization_text")
        if fallback_c:
            out["customization_text_md_tpl"] = fallback_c

    if card.get("image_front"):
        out["img"] = card["image_front"]
    if card.get("image_back"):
        out["img_b"] = card["image_back"]
    if card.get("image_landscape"):
        out["img_land"] = True
    if card.get("image_portrait"):
        out["img_p"] = card["image_portrait"]
    if card.get("image_portrait_wide"):
        out["img_pw"] = card["image_portrait_wide"]

    return out


def compact_keyword(kw: dict[str, Any]) -> dict[str, Any]:
    out = {
        "slug": kw.get("slug", ""),
        "category": kw.get("category", "core"),
        "name_zh": kw.get("name_zh", ""),
        "aliases_zh": kw.get("aliases_zh") or [],
        "name_en": kw.get("name_en", ""),
        "arkhamdb_anchor": kw.get("arkhamdb_anchor") or "",
        "introduced_in": kw.get("introduced_in") or "",
        "summary_zh": kw.get("summary_zh") or "",
        "rules_zh": kw.get("rules_zh") or "",
        "season2_notes": kw.get("season2_notes") or "",
        "pitfalls_zh": kw.get("pitfalls_zh") or "",
        "related_keywords": kw.get("related_keywords") or [],
        "related_rules": kw.get("related_rules") or [],
        "sources": kw.get("sources") or [],
    }
    det = kw.get("detection")
    if isinstance(det, dict) and det.get("kind"):
        out["kind"] = det["kind"]
    elif kw.get("kind"):
        out["kind"] = kw["kind"]
    return out


def compact_rule(rule: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "order": rule.get("order"),
        "id": rule.get("id", ""),
        "slug": rule.get("slug", ""),
        "level": rule.get("level", 2),
        "section": rule.get("section", "glossary"),
        "title_en": rule.get("title_en", ""),
        "title_zh": rule.get("title_zh", ""),
        "summary_zh": rule.get("summary_zh") or "",
        "body_md_zh": rule.get("body_md_zh") or rule.get("body_zh") or "",
    }
    if rule.get("letter"):
        out["letter"] = rule["letter"]
    if rule.get("parent_section"):
        out["parent_section"] = rule["parent_section"]
    if rule.get("season2_notes"):
        out["season2_notes"] = rule["season2_notes"]
    if rule.get("related_keywords"):
        out["related_keywords"] = rule["related_keywords"]
    if rule.get("sources"):
        out["sources"] = rule["sources"]
    if rule.get("sort_key") is not None:
        out["sort_key"] = rule["sort_key"]
    for key in ("legacy_rr_md", "legacy_faq_md", "grimoire", "grimoire_status", "origin"):
        if rule.get(key):
            out[key] = rule[key]
    return out


def load_all_cards() -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    player_dir = DATA_DIR / "cards" / "player"
    encounter_dir = DATA_DIR / "cards" / "encounter"

    if player_dir.exists():
        for path in sorted(player_dir.glob("*.jsonl")):
            for row in load_jsonl(path):
                cards.append(compact_card(row, default_is_encounter=False))

    if encounter_dir.exists():
        for path in sorted(encounter_dir.glob("*.jsonl")):
            for row in load_jsonl(path):
                cards.append(compact_card(row, default_is_encounter=True))

    cards.sort(key=lambda c: str(c.get("code", "")))
    return cards


def compact_taboo_entry(entry: dict[str, Any], default_ver: str = "") -> dict[str, Any]:
    keep = (
        "code",
        "taboo_set_id",
        "taboo_version",
        "kind",
        "xp",
        "taboo_xp",
        "effective_xp",
        "deck_limit",
        "exceptional",
        "taboo_text_change",
        "real_taboo_text_change",
        "text_md_tpl",
        "real_text",
        "customization_text_md_tpl",
        "real_customization_text",
    )
    out: dict[str, Any] = {}
    for k in keep:
        if k not in entry:
            continue
        v = entry[k]
        if v is None or v == "":
            continue
        if v is False and k != "exceptional":
            continue
        out[k] = v
    if "taboo_version" not in out and default_ver:
        out["taboo_version"] = default_ver
    if "text_md_tpl" not in out and entry.get("text"):
        out["text_md_tpl"] = entry["text"]
    return out


def normalize_taboo(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        # build_library.py produces {"sets": [...], "versions": [...], "entries": [...]}
        raw_versions = raw.get("versions") or []
        raw_sets = raw.get("sets") or raw.get("taboo_sets") or []
        raw_entries = raw.get("entries") or raw.get("cards") or []

        if raw_versions and raw_entries:
            versions_out = [
                {
                    "id": v.get("id"),
                    "name": v.get("name", ""),
                    "date": v.get("date", ""),
                    "card_count": v.get("card_count"),
                    "official_listed_count": v.get("official_listed_count"),
                }
                for v in raw_versions
            ]
            entries_out = [compact_taboo_entry(e) for e in raw_entries]
            return {"versions": versions_out, "entries": entries_out}

        if raw_sets:
            versions_out = []
            entries_out = []
            for s in raw_sets:
                ver_name = str(s.get("name", ""))
                cards_list = s.get("entries") or s.get("cards") or []
                versions_out.append({
                    "id": s.get("id"),
                    "name": ver_name,
                    "date": s.get("date", ""),
                    "card_count": s.get("card_count", len(cards_list)),
                    "official_listed_count": s.get("official_listed_count"),
                })
                for item in cards_list:
                    entries_out.append(compact_taboo_entry(item, ver_name))
            return {"versions": versions_out, "entries": entries_out}

        # Map keyed by version name
        versions_out = []
        entries_out = []
        for ver, val in raw.items():
            if isinstance(val, dict) and ("cards" in val or "entries" in val):
                ver_name = str(val.get("name", ver))
                cards_list = val.get("entries") or val.get("cards") or []
                versions_out.append({
                    "id": val.get("id"),
                    "name": ver_name,
                    "date": val.get("date", ""),
                    "card_count": len(cards_list),
                })
                for item in cards_list:
                    entries_out.append(compact_taboo_entry(item, ver_name))
        return {"versions": versions_out, "entries": entries_out}

    if isinstance(raw, list):
        if raw and isinstance(raw[0], dict) and ("cards" in raw[0] or "entries" in raw[0]):
            versions_out = []
            entries_out = []
            for s in raw:
                ver_name = str(s.get("name", ""))
                cards_list = s.get("entries") or s.get("cards") or []
                versions_out.append({
                    "id": s.get("id"),
                    "name": ver_name,
                    "date": s.get("date", ""),
                    "card_count": s.get("card_count", len(cards_list)),
                })
                for item in cards_list:
                    entries_out.append(compact_taboo_entry(item, ver_name))
            return {"versions": versions_out, "entries": entries_out}
        return {"versions": [], "entries": [compact_taboo_entry(e) for e in raw]}

    return {"versions": [], "entries": []}


def build_bundle() -> Path:
    required_files = [
        DATA_DIR / "cycles.json",
        DATA_DIR / "packs.json",
        DATA_DIR / "encounter_sets.json",
        DATA_DIR / "keywords.json",
        DATA_DIR / "rules_reference.json",
        DATA_DIR / "taboo.json",
    ]
    missing = [str(p) for p in required_files if not p.exists()]
    if missing:
        raise FileNotFoundError(
            "Missing required data files (run build_library.py first):\n  - "
            + "\n  - ".join(missing)
        )

    cycles = unwrap_list(load_json(DATA_DIR / "cycles.json"), "cycles", "data")
    packs = unwrap_list(load_json(DATA_DIR / "packs.json"), "packs", "data")
    encounter_sets = unwrap_list(
        load_json(DATA_DIR / "encounter_sets.json"), "encounter_sets", "data"
    )

    kw_raw = load_json(DATA_DIR / "keywords.json")
    if isinstance(kw_raw, dict):
        kw_categories = kw_raw.get("categories") or []
        keywords = [compact_keyword(k) for k in kw_raw.get("keywords", [])]
    else:
        kw_categories = []
        keywords = [compact_keyword(k) for k in unwrap_list(kw_raw)]

    rules_raw = load_json(DATA_DIR / "rules_reference.json")
    rules = [
        compact_rule(r)
        for r in unwrap_list(rules_raw, "entries", "rules", "data")
    ]

    taboo = normalize_taboo(load_json(DATA_DIR / "taboo.json"))
    cards = load_all_cards()
    faq_index, faq_full = card_faq.web_payload(cards)

    manifest = {}
    manifest_path = DATA_DIR / "manifest.json"
    if manifest_path.exists():
        manifest = load_json(manifest_path)

    payload = {
        "meta": {
            "version": manifest.get("version", "2026.12"),
            "card_count": len(cards),
            "player_count": sum(1 for c in cards if not c.get("is_encounter")),
            "encounter_count": sum(1 for c in cards if c.get("is_encounter")),
            "keyword_count": len(keywords),
            "rule_count": len(rules),
            "taboo_version_count": len(taboo.get("versions", [])),
            "taboo_entry_count": len(taboo.get("entries", [])),
            "card_faq_count": sum(len(v) for v in faq_full.get("byCode", {}).values()),
            "images": manifest.get("images", {}),
        },
        "cycles": cycles,
        "packs": packs,
        "encounter_sets": encounter_sets,
        "keyword_categories": kw_categories,
        "keywords": keywords,
        "rules": rules,
        "taboo": taboo,
        "cards": cards,
        # Card code -> code its FAQ entries are filed under (reprints share the original's).
        # The entries themselves live in web/card-faq.js, loaded on first use.
        "card_faq_index": faq_index,
    }

    WEB_DIR.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # Escape U+2028 / U+2029 and </script> defensively for inline/script safety
    serialized = (
        serialized.replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
        .replace("</script>", "<\\/script>")
    )
    js_content = f"window.ARKHAM_DATA = {serialized};\n"
    OUT_PATH.write_text(js_content, encoding="utf-8", newline="\n")

    faq_serialized = (
        json.dumps(faq_full, ensure_ascii=False, separators=(",", ":"))
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
        .replace("</script>", "<\\/script>")
    )
    FAQ_OUT_PATH.write_text(f"window.ARKHAM_CARD_FAQ = {faq_serialized};\n", encoding="utf-8", newline="\n")

    size_bytes = OUT_PATH.stat().st_size
    size_mb = size_bytes / (1024 * 1024)
    print(
        f"Built {OUT_PATH} ({size_mb:.2f} MB / {size_bytes:,} bytes): "
        f"{len(cards)} cards ({payload['meta']['player_count']} player + "
        f"{payload['meta']['encounter_count']} encounter), "
        f"{len(keywords)} keywords, {len(rules)} rules, "
        f"{len(taboo['entries'])} taboo entries across {len(taboo['versions'])} versions; "
        f"card FAQ for {len(faq_index)} cards -> {FAQ_OUT_PATH.name} "
        f"({FAQ_OUT_PATH.stat().st_size / (1024 * 1024):.2f} MB)."
    )
    return OUT_PATH


def main() -> int:
    try:
        build_bundle()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

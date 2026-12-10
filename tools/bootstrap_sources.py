"""Parse arkhamdb.com/rules HTML and extract card/keyword signals from ArkhamUI read-only assets."""
from collections import Counter, defaultdict
from html.parser import HTMLParser
import html as html_lib
import json
import os
from pathlib import Path
import re

LIB_ROOT = Path(__file__).resolve().parent.parent
ARKHAM_UI_ROOT = Path(os.environ.get("ARKHAM_CLIENT_ROOT") or r"E:\AI\ArkhamOnline\ArkhamUI-New-win64")
ASSETS_DIR = ARKHAM_UI_ROOT / "game" / "assets"
AI_KNOWLEDGE_DIR = ARKHAM_UI_ROOT / "AI-Knowledge"


class TagStripper(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.in_li = False

    def handle_starttag(self, tag, attrs):
        if tag in ("p", "br", "tr", "div", "blockquote", "h1", "h2", "h3", "h4"):
            self.parts.append("\n")
        elif tag == "li":
            self.parts.append("\n- ")
        elif tag == "td" or tag == "th":
            self.parts.append(" | ")

    def handle_endtag(self, tag):
        if tag in ("p", "ul", "ol", "table", "blockquote"):
            self.parts.append("\n")

    def handle_data(self, data):
        self.parts.append(data)

    def get_text(self):
        text = "".join(self.parts)
        text = re.sub(r"[ \t]+\n", "\n", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text.strip()


def html_to_text(fragment: str) -> str:
    p = TagStripper()
    p.feed(fragment)
    p.close()
    return html_lib.unescape(p.get_text())


def parse_arkhamdb_rules(html_path: Path):
    raw = html_path.read_text(encoding="utf-8", errors="replace")
    start_marker = '<div class="col-md-8" id="rules">'
    end_marker = 'var curInnerHTML = document.getElementById("rules").innerHTML;'
    s_idx = raw.find(start_marker)
    e_idx = raw.find(end_marker)
    if s_idx == -1 or e_idx == -1:
        raise RuntimeError("Could not locate rules body in arkhamdb_rules.html")
    body = raw[s_idx + len(start_marker):e_idx]
    # Trim trailing closing divs before <script>
    script_idx = body.rfind("<script>")
    if script_idx != -1:
        body = body[:script_idx]

    heading_re = re.compile(r"<(h[1-4])\b([^>]*)>(.*?)</\1>", re.S | re.I)
    matches = list(heading_re.finditer(body))
    entries = []
    section = "intro"
    current_h1 = ""
    current_h2 = ""
    current_h3 = ""

    for idx, m in enumerate(matches):
        tag = m.group(1).lower()
        attrs = m.group(2)
        title_html = m.group(3)
        id_m = re.search(r'id="([^"]+)"', attrs)
        title_en = re.sub(r"<[^>]+>", "", html_lib.unescape(title_html)).strip()
        title_en = re.sub(r"\s+", " ", title_en)
        if id_m:
            sec_id = id_m.group(1)
        else:
            slug = re.sub(r"[^A-Za-z0-9]+", "_", title_en).strip("_")
            sec_id = slug or f"section_{idx}"
        level = int(tag[1])

        content_start = m.end()
        content_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
        chunk_html = body[content_start:content_end].strip()
        # Clean stray trailing </div> tags
        chunk_html = re.sub(r"(?:\s*</div>\s*)+$", "", chunk_html).strip()

        if sec_id == "Glossary":
            section = "glossary"
        elif sec_id.startswith("Appendix_"):
            section = "appendix"

        if level == 1:
            current_h1 = title_en
            current_h2 = ""
            current_h3 = ""
            parent = None
        elif level == 2:
            current_h2 = title_en
            current_h3 = ""
            parent = current_h1
        elif level == 3:
            current_h3 = title_en
            parent = current_h2 or current_h1
        else:
            parent = current_h3 or current_h2 or current_h1

        letter = None
        if section == "glossary" and level == 2 and title_en:
            if sec_id == "Switch_And_Swap_Abilities":
                letter = "A"
            else:
                ch = title_en.lstrip('"').lstrip("'")[0].upper()
                letter = ch if ch.isalpha() else "#"

        entries.append({
            "order": idx + 1,
            "level": level,
            "id": sec_id,
            "section": section,
            "letter": letter,
            "parent_section": parent,
            "title_en": title_en,
            "text_en": html_to_text(chunk_html),
            "html_en": chunk_html,
        })
    return entries


def extract_card_signals():
    raw_cards = json.loads((ASSETS_DIR / "build-data" / "cards-zh-cn.json").read_text(encoding="utf-8-sig"))["data"]["all_card"]
    base_cards = [c for c in raw_cards if c.get("taboo_set_id") is None]
    taboo_cards = [c for c in raw_cards if c.get("taboo_set_id") is not None]
    meta = json.loads((ASSETS_DIR / "build-data" / "metadata-zh-cn.json").read_text(encoding="utf-8-sig"))["data"]
    packs = {p["code"]: p for p in meta["pack"]}
    keyword_tips = json.loads((ASSETS_DIR / "data" / "keyword-tips.json").read_text(encoding="utf-8-sig"))
    ai_rules = json.loads((AI_KNOWLEDGE_DIR / "rules" / "rules.json").read_text(encoding="utf-8-sig"))

    # Collect bold tags, icons, keyword lines, season 2 details
    bold_en = Counter()
    bold_zh = Counter()
    bold_pairs = defaultdict(Counter)
    icons = Counter()
    line_pairs = defaultdict(list)
    boolean_flags = Counter()

    for c in base_cards:
        en_all = (c.get("real_text") or "") + "\n" + (c.get("real_back_text") or "")
        zh_all = (c.get("text") or "") + "\n" + (c.get("back_text") or "")
        for m in re.findall(r"<b>([^<]{1,60})</b>", en_all):
            bold_en[m] += 1
        for m in re.findall(r"<b>([^<]{1,60})</b>", zh_all):
            bold_zh[m] += 1
        for m in re.findall(r"\[([a-zA-Z0-9_]+)\]", en_all + " " + zh_all):
            icons[m] += 1

        for flag in ("permanent", "exceptional", "myriad", "exile", "hidden", "double_sided", "is_unique", "starts_in_hand", "starts_in_play"):
            if c.get(flag):
                boolean_flags[flag] += 1
        if c.get("victory") is not None:
            boolean_flags["victory"] += 1
        if c.get("vengeance") is not None:
            boolean_flags["vengeance"] += 1
        if c.get("customization_options"):
            boolean_flags["customization_options"] += 1

        # Pair short keyword lines between real_text and text
        en_lines = [ln.strip() for ln in (c.get("real_text") or "").splitlines() if ln.strip()]
        zh_lines = [ln.strip() for ln in (c.get("text") or "").splitlines() if ln.strip()]
        if en_lines and zh_lines and len(en_lines[0]) <= 50:
            key = en_lines[0]
            if len(line_pairs[key]) < 4:
                line_pairs[key].append({"code": c["code"], "name": c.get("name"), "en": en_lines[0], "zh": zh_lines[0]})

    # Specific keyword occurrence scanner across EN text
    kw_patterns = {
        "Aloof": r"\bAloof\b",
        "Alert": r"\bAlert\b",
        "Bonded": r"\bBonded\b",
        "Concealed": r"\bConcealed\b",
        "Customizable": r"\bCustomizable\b",
        "Doomed": r"\bDoomed\b",
        "Elusive": r"\bElusive\b",
        "Exceptional": r"\bExceptional\b",
        "Exile": r"\bExile\b",
        "Fast": r"\bFast\b",
        "Haunted": r"\bHaunted\b",
        "Hidden": r"\bHidden\b",
        "Hunter": r"\bHunter\b",
        "Indomitable": r"\bIndomitable\b",
        "Massive": r"\bMassive\b",
        "Myriad": r"\bMyriad\b",
        "Partner": r"\bPartner\b",
        "Patrol": r"\bPatrol\b",
        "Peril": r"\bPeril\b",
        "Permanent": r"\bPermanent\b",
        "Prey": r"\bPrey\b",
        "Researched": r"\bResearched\b",
        "Retaliate": r"\bRetaliate\b",
        "Seal": r"\bSeal\b",
        "Surge": r"\bSurge\b",
        "Swarming": r"\bSwarming\b",
        "Uses": r"\bUses\s*\(",
        "Vehicle": r"\bVehicle\b",
        "Veiled": r"\bVeiled\b",
        "Vengeance": r"\bVengeance\b",
        "Victory": r"\bVictory\s+[\dX]",
        "Spawn": r"<b>Spawn</b>",
        "Forced": r"<b>Forced</b>",
        "Revelation": r"<b>Revelation</b>",
        "Objective": r"<b>Objective</b>",
        "Explore": r"\bExplore\b",
        "Parley": r"\bParley\b",
        "Resign": r"\bResign\b",
        "Fight": r"\bFight\b",
        "Evade": r"\bEvade\b",
        "Investigate": r"\bInvestigate\b",
        "Move": r"\bMove\b",
        "Engage": r"\bEngage\b",
        "Shift": r"<b>Shift</b>",
        "Setup": r"<b>Setup</b>",
        "Heirloom": r"\bHeirloom\b",
        "Transitory": r"\bTransitory\b",
        "Stalwart": r"\bStalwart\b",
        "Steadfast": r"\bSteadfast\b",
        "Startled": r"\bStartled\b",
        "Feral": r"\bFeral\b",
        "Devour": r"\bDevour\b",
        "Wandering": r"\bWandering\b",
    }
    kw_samples = {}
    for k, pat in kw_patterns.items():
        matched = []
        for c in base_cards:
            t_en = (c.get("real_text") or "") + "\n" + (c.get("real_back_text") or "")
            if re.search(pat, t_en):
                matched.append({
                    "code": c["code"],
                    "pack_code": c.get("pack_code"),
                    "type_code": c.get("type_code"),
                    "name": c.get("name"),
                    "real_name": c.get("real_name"),
                    "en": (c.get("real_text") or "")[:240],
                    "zh": (c.get("text") or "")[:240],
                })
        kw_samples[k] = {"count": len(matched), "samples": matched[:6]}

    # Check all unique short opening/standalone lines in Season 2 cards
    ch2_cards = [
        c for c in base_cards
        if packs.get(c.get("pack_code", ""), {}).get("cycle_code") in ("core_ch2", "investigator_decks_ch2", "small_campaign_expansions")
    ]
    ch2_short_lines = Counter()
    ch2_bolds = Counter()
    for c in ch2_cards:
        for ln in (c.get("real_text") or "").splitlines():
            s = ln.strip()
            if len(s) <= 45 and s.endswith("."):
                ch2_short_lines[s] += 1
        for m in re.findall(r"<b>([^<]{1,50})</b>", (c.get("real_text") or "") + " " + (c.get("text") or "")):
            ch2_bolds[m] += 1

    # Also find all capitalized single-word sentences ending with period across ALL cards to make sure no keyword was missed
    single_word_kw_en = Counter()
    for c in base_cards:
        for ln in ((c.get("real_text") or "") + "\n" + (c.get("real_back_text") or "")).splitlines():
            # e.g. "Hunter. Retaliate." or "Surge." or "Peril. Hidden."
            head = ln.strip()
            if len(head) <= 80 and re.match(r"^[A-Z][a-zA-Z0-9 ()X]+\.$", head):
                for seg in head.split("."):
                    seg = seg.strip()
                    if seg and len(seg.split()) <= 3:
                        single_word_kw_en[seg] += 1

    # Find all Chinese standalone short lines matching those English lines
    zh_kw_translations = defaultdict(Counter)
    for c in base_cards:
        en_lns = [l.strip() for l in (c.get("real_text") or "").splitlines() if l.strip()]
        zh_lns = [l.strip() for l in (c.get("text") or "").splitlines() if l.strip()]
        if en_lns and zh_lns and len(en_lns[0]) <= 40 and re.match(r"^[A-Z][a-zA-Z0-9 ()X.]+\.$", en_lns[0]):
            zh_kw_translations[en_lns[0]][zh_lns[0]] += 1

    return {
        "counts": {
            "official_base_cards": len(base_cards),
            "taboo_rows": len(taboo_cards),
            "season2_cards": len(ch2_cards),
            "packs": len(meta["pack"]),
            "cycles": len(meta["cycle"]),
            "encounter_sets": len(meta["card_encounter_set"]),
        },
        "boolean_flags": dict(boolean_flags),
        "icons": dict(icons.most_common()),
        "bold_en_top80": bold_en.most_common(80),
        "bold_zh_top80": bold_zh.most_common(80),
        "single_word_kw_en_top120": single_word_kw_en.most_common(120),
        "zh_kw_translations": {k: dict(v.most_common(8)) for k, v in sorted(zh_kw_translations.items(), key=lambda kv: -sum(kv[1].values()))[:100]},
        "ch2_short_lines": ch2_short_lines.most_common(60),
        "ch2_bolds": ch2_bolds.most_common(60),
        "kw_samples": kw_samples,
        "keyword_tips_terms": [{"term": t["term"], "source": t["source"], "prefixes": t.get("prefixes", [])} for t in keyword_tips["tips"]],
        "ai_knowledge_rule_titles": [{"id": r["id"], "topic": r["topic"], "title": r["title"], "tags": r.get("tags", [])} for r in ai_rules["rules"]],
    }


def main():
    entries = parse_arkhamdb_rules(LIB_ROOT / "sources" / "arkhamdb_rules.html")
    (LIB_ROOT / "sources" / "arkhamdb_rules_parsed.json").write_text(
        json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # Split into Part A (Intro + Glossary A-H) and Part B (Glossary I-Z + Appendices)
    part_a = []
    part_b = []
    in_part_b = False
    for e in entries:
        if e["id"] == "If" or e["section"] == "appendix":
            in_part_b = True
        if in_part_b:
            part_b.append(e)
        else:
            part_a.append(e)

    mid_a = len(part_a) // 2
    mid_b = len(part_b) // 2
    chunks = [
        ("arkhamdb_chunk_1.json", part_a[:mid_a]),
        ("arkhamdb_chunk_2.json", part_a[mid_a:]),
        ("arkhamdb_chunk_3.json", part_b[:mid_b]),
        ("arkhamdb_chunk_4.json", part_b[mid_b:]),
    ]
    for name, data in chunks:
        (LIB_ROOT / "sources" / name).write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    signals = extract_card_signals()
    (LIB_ROOT / "sources" / "card_signals.json").write_text(
        json.dumps(signals, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(
        f"Parsed {len(entries)} arkhamdb rules entries: "
        f"Part A={len(part_a)} ({len(chunks[0][1])}+{len(chunks[1][1])}), "
        f"Part B={len(part_b)} ({len(chunks[2][1])}+{len(chunks[3][1])})."
    )
    print(f"Signals written. Official base cards={signals['counts']['official_base_cards']}, taboo={signals['counts']['taboo_rows']}.")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Independent verification suite for the Arkham Horror LCG Official Library.

Enforces all 7 hard gates required before final delivery:
1. Card completeness & purity (6,047 official base cards, 559 taboo rows across
   10 versions, zero homebrew, client data unchanged since the build).
2. Markdown link & anchor integrity across README.md and docs/**/*.md, plus
   zero unresolved {{KW:...}} / {{RULE:...}} placeholders.
3. Markdown cleanliness (zero leftover HTML tags outside allowed <details>,
   <summary>, <a id="...">; zero unfixed source icon typos).
4. Keyword markup precision & recall audit across all 6,047 cards and sentinels.
5. Rules reference completeness (all 285 ArkhamDB Rules Reference entries with
   full Chinese translation and generated docs/rules/** pages).
6. SQLite & CLI end-to-end tests via tools/arkham_cli.py.
7. Web bundle & syntax verification via node --check and vm bundle load.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import subprocess
import sys
import unicodedata
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

TOOLS_DIR_FOR_IMPORT = Path(__file__).resolve().parent
if str(TOOLS_DIR_FOR_IMPORT) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR_FOR_IMPORT))

import source_fingerprint  # noqa: E402

LIB_ROOT = Path(__file__).resolve().parent.parent
SOURCE_ROOT = Path(os.environ.get("ARKHAM_CLIENT_ROOT") or r"E:\AI\ArkhamOnline\ArkhamUI-New-win64")
SOURCE_CARDS_PATH = SOURCE_ROOT / "game" / "assets" / "build-data" / "cards-zh-cn.json"
SOURCE_META_PATH = SOURCE_ROOT / "game" / "assets" / "build-data" / "metadata-zh-cn.json"
SOURCE_HOMEBREW_PATH = SOURCE_ROOT / "game" / "assets" / "data" / "homebrew-cards.json"
PARSED_RULES_PATH = LIB_ROOT / "sources" / "arkhamdb_rules_parsed.json"

DATA_DIR = LIB_ROOT / "data"
DOCS_DIR = LIB_ROOT / "docs"
TOOLS_DIR = LIB_ROOT / "tools"
WEB_DIR = LIB_ROOT / "web"

# The 760MB+ official art pack is distributed separately and is absent from a plain git clone.
ART_PACK_DIRS = tuple((LIB_ROOT / "assets" / name).resolve() for name in ("cards", "portraits", "portraits-wide"))
ART_PACK_PRESENT = (LIB_ROOT / "assets" / "cards").is_dir()


def _is_art_pack_path(path: Path) -> bool:
    return any(root in path.parents for root in ART_PACK_DIRS)

EXPECTED_BASE_COUNT = 6047
EXPECTED_TABOO_COUNT = 559
EXPECTED_TABOO_VERSIONS = [
    "1.5", "1.6", "1.8", "1.9", "2.0", "2.1", "2.2", "2.3", "2.4", "2.5"
]
EXPECTED_RULES_COUNT = 285  # ArkhamDB Rules Reference entries
EXPECTED_GRIMOIRE_RULES = 34  # entries added from the Arkham Grimoire v1.1 (origin == "grimoire")
EXPECTED_TOTAL_RULES = EXPECTED_RULES_COUNT + EXPECTED_GRIMOIRE_RULES

ALLOWED_CARD_HTML_TAGS = {"details", "summary", "a"}
DISALLOWED_HTML_RE = re.compile(r"<(/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s[^>]*)?>")
ICON_TYPOS = (
    "[aciton]",
    "[atuo_fail]",
    "[intellent]",
    "[reation]",
    "[rouge]",
    "[per_inverstigator]",
    "[per_invesetigator]",
)
UNRESOLVED_PLACEHOLDER_RE = re.compile(r"\{\{(?:KW|RULE):[^}]*\}\}")
MD_LINK_RE = re.compile(r"(?<!!)\[((?:[^\[\]\n]|\[[^\[\]\n]*\])+)\]\(([^)\s]+(?:\s+\"[^\"]*\")?)\)")
MD_IMAGE_RE = re.compile(r"!\[([^\[\]\n]*)\]\(([^)\s]+(?:\s+\"[^\"]*\")?)\)")
HTML_ANCHOR_RE = re.compile(r"<a\s+(?:id|name)=[\"']([^\"']+)[\"']", re.IGNORECASE)
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*(?:#+\s*)?$")
FENCE_RE = re.compile(r"^```")
INLINE_CODE_RE = re.compile(r"`[^`\n]*`")
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
LATIN_WORD_RE = re.compile(r"[A-Za-z]+")


@dataclass
class GateResult:
    """Result container for a single verification gate."""

    name: str
    passed: bool
    summary: str
    details: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    skipped: bool = False


def load_json(path: Path, encoding: str = "utf-8") -> Any:
    """Load JSON from disk using explicit UTF-8 (or utf-8-sig) encoding."""
    with path.open("r", encoding=encoding) as fh:
        return json.load(fh)


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    """Load non-empty lines from a JSONL file."""
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, 1):
            stripped = line.strip()
            if not stripped:
                continue
            try:
                rows.append(json.loads(stripped))
            except json.JSONDecodeError as exc:
                raise ValueError(f"{path}:{line_no}: invalid JSONL ({exc})") from exc
    return rows


def load_all_generated_cards() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (player_cards, encounter_cards) loaded from data/cards/**/*.jsonl."""
    player_dir = DATA_DIR / "cards" / "player"
    encounter_dir = DATA_DIR / "cards" / "encounter"
    player_cards: list[dict[str, Any]] = []
    encounter_cards: list[dict[str, Any]] = []
    if player_dir.exists():
        for p in sorted(player_dir.glob("*.jsonl")):
            player_cards.extend(load_jsonl(p))
    if encounter_dir.exists():
        for p in sorted(encounter_dir.glob("*.jsonl")):
            encounter_cards.extend(load_jsonl(p))
    return player_cards, encounter_cards


def strip_markdown_for_anchor(text: str) -> str:
    """Strip inline Markdown links/emphasis/code for heading slug computation."""
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = text.replace("`", "")
    text = re.sub(r"(\*\*|__|\*|_|~~)", "", text)
    text = re.sub(r"<[^>]+>", "", text)
    return text.strip()


def github_heading_slug(heading_text: str) -> str:
    """Compute GitHub-flavored Markdown heading anchor slug (supports Unicode)."""
    cleaned = strip_markdown_for_anchor(heading_text).lower()
    out: list[str] = []
    for ch in cleaned:
        if ch == " ":
            out.append("-")
        elif ch in ("-", "_"):
            out.append(ch)
        else:
            cat = unicodedata.category(ch)
            if cat.startswith(("L", "N")):
                out.append(ch)
    return "".join(out)


def collect_file_anchors(text: str) -> set[str]:
    """Collect all explicit <a id/name=...> anchors and GFM heading anchors."""
    anchors: set[str] = set()
    for match in HTML_ANCHOR_RE.finditer(text):
        anchors.add(match.group(1))

    seen_heading_counts: dict[str, int] = {}
    in_fence = False
    for line in text.splitlines():
        if FENCE_RE.match(line.strip()):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = HEADING_RE.match(line)
        if not m:
            continue
        base_slug = github_heading_slug(m.group(2))
        if not base_slug:
            continue
        count = seen_heading_counts.get(base_slug, 0)
        slug = base_slug if count == 0 else f"{base_slug}-{count}"
        seen_heading_counts[base_slug] = count + 1
        anchors.add(slug)
    return anchors


def strip_code_from_line(line: str) -> str:
    """Remove inline code spans so bracket/link checks skip literal code examples."""
    return INLINE_CODE_RE.sub("", line)


def collect_source_homebrew_codes() -> set[str]:
    """Load all homebrew codes and aliases from source homebrew-cards.json."""
    if not SOURCE_HOMEBREW_PATH.exists():
        return set()
    data = load_json(SOURCE_HOMEBREW_PATH, encoding="utf-8-sig")
    codes: set[str] = set()
    if isinstance(data, list):
        for item in data:
            if isinstance(item, dict) and item.get("code"):
                codes.add(str(item["code"]))
    return codes


def verify_gate_1_completeness_and_purity() -> GateResult:
    """Gate 1: Verify card completeness, taboo count, zero homebrew, and that the client data is what the library was built from."""
    errors: list[str] = []
    details: list[str] = []

    if not SOURCE_CARDS_PATH.exists():
        return GateResult(
            "Gate 1: Card Completeness & Purity",
            False,
            f"client source not found ({SOURCE_CARDS_PATH}); set ARKHAM_CLIENT_ROOT",
            skipped=True,
        )

    src_data = load_json(SOURCE_CARDS_PATH, encoding="utf-8-sig")
    all_src = src_data["data"]["all_card"] if isinstance(src_data, dict) else src_data
    src_base = [c for c in all_src if c.get("taboo_set_id") is None]
    src_taboo = [c for c in all_src if c.get("taboo_set_id") is not None]
    src_base_codes = {c["code"] for c in src_base}
    details.append(f"Source official base cards: {len(src_base_codes)}, taboo rows: {len(src_taboo)}")

    player_cards, encounter_cards = load_all_generated_cards()
    player_codes = [c.get("code") for c in player_cards]
    encounter_codes = [c.get("code") for c in encounter_cards]

    player_set = set(player_codes)
    encounter_set = set(encounter_codes)
    if len(player_codes) != len(player_set):
        errors.append(f"Duplicate codes in player/*.jsonl: {len(player_codes) - len(player_set)}")
    if len(encounter_codes) != len(encounter_set):
        errors.append(f"Duplicate codes in encounter/*.jsonl: {len(encounter_codes) - len(encounter_set)}")

    overlap = player_set & encounter_set
    if overlap:
        errors.append(f"Overlap between player and encounter partitions ({len(overlap)}): {sorted(overlap)[:10]}")

    combined = player_set | encounter_set
    if len(combined) != EXPECTED_BASE_COUNT:
        errors.append(f"Expected {EXPECTED_BASE_COUNT} unique cards, found {len(combined)}")

    missing = src_base_codes - combined
    extra = combined - src_base_codes
    if missing:
        errors.append(f"Missing official base cards ({len(missing)}): {sorted(missing)[:15]}")
    if extra:
        errors.append(f"Unexpected extra card codes ({len(extra)}): {sorted(extra)[:15]}")

    details.append(
        f"Generated cards: player={len(player_set)}, encounter={len(encounter_set)}, total={len(combined)}"
    )

    # Taboo verification
    taboo_path = DATA_DIR / "taboo.json"
    if not taboo_path.exists():
        errors.append(f"Missing {taboo_path}")
    else:
        taboo_data = load_json(taboo_path)
        versions_found, taboo_entry_count, taboo_codes = _inspect_taboo_structure(taboo_data)
        if sorted(versions_found) != sorted(EXPECTED_TABOO_VERSIONS):
            errors.append(f"Taboo versions mismatch: got {versions_found}, expected {EXPECTED_TABOO_VERSIONS}")
        if taboo_entry_count != EXPECTED_TABOO_COUNT:
            errors.append(f"Taboo entry count mismatch: got {taboo_entry_count}, expected {EXPECTED_TABOO_COUNT}")
        if any(":" in str(c) for c in taboo_codes):
            errors.append("Homebrew code found inside taboo.json")
        details.append(f"Taboo versions: {len(versions_found)}, entries: {taboo_entry_count}")

    # Homebrew purity check
    homebrew_codes = collect_source_homebrew_codes()
    bad_codes = [c for c in combined if not c or ":" in c or c in homebrew_codes or c.startswith(("zdm_", "c:"))]
    if bad_codes:
        errors.append(f"Homebrew or malformed card codes present: {bad_codes[:10]}")

    # Does the library still match the client? Compared by content: the client updates
    # itself, so its file times cannot say whether anything that matters changed.
    manifest_path = DATA_DIR / "manifest.json"
    recorded = load_json(manifest_path).get("source_files") if manifest_path.exists() else None
    fp_errors, fp_details = source_fingerprint.compare(recorded, SOURCE_ROOT)
    errors.extend(fp_errors)
    details.extend(fp_details)

    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 1: Card Completeness & Purity", passed, summary, details, errors)


def _inspect_taboo_structure(taboo_data: Any) -> tuple[list[str], int, list[str]]:
    """Extract (versions, total_entries, card_codes) across supported taboo.json shapes."""
    versions: list[str] = []
    codes: list[str] = []
    total = 0
    if isinstance(taboo_data, dict):
        if "sets" in taboo_data and isinstance(taboo_data["sets"], list):
            for s in taboo_data["sets"]:
                ver = str(s.get("name") or s.get("version") or "")
                if ver:
                    versions.append(ver)
                entries = s.get("entries") or s.get("cards") or []
                total += len(entries)
                codes.extend(str(e.get("code", "")) for e in entries if isinstance(e, dict))
        elif "versions" in taboo_data and isinstance(taboo_data["versions"], dict):
            for ver, entries in taboo_data["versions"].items():
                versions.append(str(ver))
                if isinstance(entries, list):
                    total += len(entries)
                    codes.extend(str(e.get("code", "")) for e in entries if isinstance(e, dict))
        else:
            for ver, val in taboo_data.items():
                if ver in ("version", "generated_at", "metadata"):
                    continue
                if isinstance(val, list):
                    versions.append(str(ver))
                    total += len(val)
                    codes.extend(str(e.get("code", "")) for e in val if isinstance(e, dict))
                elif isinstance(val, dict) and isinstance(val.get("entries"), list):
                    versions.append(str(ver))
                    total += len(val["entries"])
                    codes.extend(str(e.get("code", "")) for e in val["entries"] if isinstance(e, dict))
    elif isinstance(taboo_data, list):
        for item in taboo_data:
            if isinstance(item, dict) and ("entries" in item or "cards" in item):
                ver = str(item.get("name") or item.get("version") or "")
                if ver:
                    versions.append(ver)
                entries = item.get("entries") or item.get("cards") or []
                total += len(entries)
                codes.extend(str(e.get("code", "")) for e in entries if isinstance(e, dict))
    return versions, total, codes


def verify_gate_2_markdown_links() -> GateResult:
    """Gate 2: Verify every relative Markdown link/anchor and zero unresolved placeholders."""
    errors: list[str] = []
    details: list[str] = []

    md_files: list[Path] = []
    readme = LIB_ROOT / "README.md"
    if readme.exists():
        md_files.append(readme)
    else:
        errors.append("Missing root README.md")

    if DOCS_DIR.exists():
        md_files.extend(sorted(DOCS_DIR.rglob("*.md")))
    else:
        errors.append("Missing docs/ directory")

    if not md_files:
        return GateResult("Gate 2: Markdown Link & Anchor Integrity", False, "No Markdown files found", errors=errors)

    file_texts: dict[Path, str] = {}
    file_anchors: dict[Path, set[str]] = {}
    for p in md_files:
        txt = p.read_text(encoding="utf-8")
        file_texts[p] = txt
        file_anchors[p] = collect_file_anchors(txt)

    total_links = 0
    total_images = 0
    skipped_art_images = 0
    unresolved_count = 0
    broken_links: list[str] = []
    unresolved_examples: list[str] = []

    for src_path, txt in file_texts.items():
        rel_src = src_path.relative_to(LIB_ROOT)
        for line_no, raw_line in enumerate(txt.splitlines(), 1):
            for ph in UNRESOLVED_PLACEHOLDER_RE.finditer(raw_line):
                unresolved_count += 1
                if len(unresolved_examples) < 20:
                    unresolved_examples.append(f"{rel_src}:{line_no}: {ph.group(0)}")

        in_fence = False
        for line_no, raw_line in enumerate(txt.splitlines(), 1):
            if FENCE_RE.match(raw_line.strip()):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            line_no_code = strip_code_from_line(raw_line)
            for match in MD_LINK_RE.finditer(line_no_code):
                raw_target = match.group(2).strip()
                # Strip optional title part: path "title"
                target = raw_target.split()[0].strip("<>")
                if target.startswith(("http://", "https://", "mailto:", "tel:")):
                    continue
                total_links += 1

                if "#" in target:
                    path_part, frag = target.split("#", 1)
                else:
                    path_part, frag = target, ""

                if not path_part:
                    dest_path = src_path
                else:
                    dest_path = (src_path.parent / urllib.parse.unquote(path_part)).resolve()

                try:
                    dest_path.relative_to(LIB_ROOT.resolve())
                except ValueError:
                    broken_links.append(f"{rel_src}:{line_no}: link escapes repo -> {target}")
                    continue

                if not dest_path.exists() or not dest_path.is_file():
                    broken_links.append(f"{rel_src}:{line_no}: missing target file -> {target}")
                    continue

                if frag:
                    frag_decoded = urllib.parse.unquote(frag)
                    anchors = file_anchors.get(dest_path)
                    if anchors is None and dest_path.suffix.lower() == ".md":
                        anchors = collect_file_anchors(dest_path.read_text(encoding="utf-8"))
                        file_anchors[dest_path] = anchors
                    if anchors is not None and frag not in anchors and frag_decoded not in anchors:
                        broken_links.append(f"{rel_src}:{line_no}: missing anchor #{frag} in {target}")

            for img_match in MD_IMAGE_RE.finditer(line_no_code):
                raw_target = img_match.group(2).strip()
                target = raw_target.split()[0].strip("<>")
                if target.startswith(("http://", "https://", "data:")):
                    continue
                total_images += 1
                path_part = target.split("#", 1)[0]
                dest_path = (src_path.parent / urllib.parse.unquote(path_part)).resolve()
                try:
                    dest_path.relative_to(LIB_ROOT.resolve())
                except ValueError:
                    broken_links.append(f"{rel_src}:{line_no}: image link escapes repo -> {target}")
                    continue
                if not ART_PACK_PRESENT and _is_art_pack_path(dest_path):
                    skipped_art_images += 1
                    continue
                if not dest_path.exists() or not dest_path.is_file() or dest_path.stat().st_size == 0:
                    broken_links.append(f"{rel_src}:{line_no}: missing/empty image target -> {target}")

    if unresolved_count:
        errors.append(f"Unresolved {{{{KW:...}}}}/{{{{RULE:...}}}} placeholders: {unresolved_count}")
        errors.extend(unresolved_examples)
    if broken_links:
        errors.append(f"Broken Markdown links/anchors: {len(broken_links)}")
        errors.extend(broken_links[:30])

    details.append(
        f"Scanned {len(md_files)} Markdown files, {total_links} relative links, {total_images} image links."
    )
    if skipped_art_images:
        details.append(
            f"NOT CHECKED: {skipped_art_images} image links into the local art pack "
            "(assets/cards, assets/portraits, assets/portraits-wide are not unpacked here)."
        )
    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(broken_links)} broken links, {unresolved_count} unresolved)"
    return GateResult("Gate 2: Markdown Link & Anchor Integrity", passed, summary, details, errors)


def verify_gate_3_markdown_cleanliness() -> GateResult:
    """Gate 3: Verify zero uncleaned HTML tags in card/investigator docs & zero icon typos."""
    errors: list[str] = []
    details: list[str] = []

    card_doc_roots = [DOCS_DIR / "cards", DOCS_DIR / "investigators"]
    card_md_files: list[Path] = []
    for root in card_doc_roots:
        if root.exists():
            card_md_files.extend(sorted(root.rglob("*.md")))

    html_violations: list[str] = []
    for md_path in card_md_files:
        txt = md_path.read_text(encoding="utf-8")
        rel = md_path.relative_to(LIB_ROOT)
        in_fence = False
        for line_no, raw_line in enumerate(txt.splitlines(), 1):
            if FENCE_RE.match(raw_line.strip()):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            cleaned = strip_code_from_line(raw_line)
            for tag_match in DISALLOWED_HTML_RE.finditer(cleaned):
                tag_name = tag_match.group(2).lower()
                if tag_name not in ALLOWED_CARD_HTML_TAGS:
                    html_violations.append(f"{rel}:{line_no}: {tag_match.group(0)}")

    if html_violations:
        errors.append(f"Uncleaned HTML tags in docs/cards or docs/investigators: {len(html_violations)}")
        errors.extend(html_violations[:30])

    typo_violations: list[str] = []
    all_docs = sorted(DOCS_DIR.rglob("*.md")) if DOCS_DIR.exists() else []
    for md_path in all_docs:
        txt = md_path.read_text(encoding="utf-8")
        lower_txt = txt.lower()
        for typo in ICON_TYPOS:
            if typo in lower_txt:
                typo_violations.append(f"{md_path.relative_to(LIB_ROOT)}: found {typo}")

    if typo_violations:
        errors.append(f"Source icon typos in docs/**: {len(typo_violations)}")
        errors.extend(typo_violations[:30])

    details.append(f"Checked {len(card_md_files)} card/investigator pages and {len(all_docs)} total doc pages.")
    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(html_violations)} HTML, {len(typo_violations)} typos)"
    return GateResult("Gate 3: Markdown Cleanliness", passed, summary, details, errors)


def _all_card_tags(card: dict[str, Any]) -> set[str]:
    """Return union of detected keyword, action, and trigger slugs for a card."""
    return (
        set(card.get("keywords") or [])
        | set(card.get("action_designators") or [])
        | set(card.get("trigger_designators") or [])
    )


def _split_doc_ref(doc_rel: str) -> tuple[Path, str]:
    """Split a generated doc_path (which may contain #card-<code>) into (Path, anchor)."""
    file_part, _, anchor = doc_rel.partition("#")
    return LIB_ROOT / file_part, anchor


def _doc_keyword_targets(
    doc_path: Path,
    anchor: str = "",
    file_cache: dict[Path, str] | None = None,
) -> set[str]:
    """Return keyword slugs linked inside a card Markdown page (sliced to anchor if set)."""
    if not doc_path.exists():
        return set()
    if file_cache is not None and doc_path in file_cache:
        content = file_cache[doc_path]
    else:
        content = doc_path.read_text(encoding="utf-8")
        if file_cache is not None:
            file_cache[doc_path] = content

    if anchor:
        marker = f'<a id="{anchor}"></a>'
        idx = content.find(marker)
        if idx >= 0:
            after = idx + len(marker)
            nxt = content.find('<a id="card-', after)
            content = content[idx:nxt] if nxt >= 0 else content[idx:]

    kw_dir = (DOCS_DIR / "keywords").resolve()
    slugs: set[str] = set()
    for line in content.splitlines():
        for m in MD_LINK_RE.finditer(strip_code_from_line(line)):
            raw_target = m.group(2).strip().split()[0].strip("<>")
            path_part = raw_target.split("#", 1)[0]
            if not path_part or path_part.startswith(("http://", "https://", "mailto:", "tel:")):
                continue
            resolved = (doc_path.parent / urllib.parse.unquote(path_part)).resolve()
            if kw_dir in resolved.parents and resolved.suffix.lower() == ".md":
                slugs.add(resolved.stem)
    return slugs


def _audit_sentinel_cards(
    cards_by_code: dict[str, dict[str, Any]],
    src_base: dict[str, dict[str, Any]],
    doc_cache: dict[Path, str],
    errors: list[str],
    details: list[str],
) -> None:
    """Assert exact keyword detection and link behavior on sentinel cards and sets."""
    sentinel_reqs = [
        ("01016", {"uses"}, {"fight"}, set()),
        ("01023", {"fast"}, set(), set()),
        ("04031", {"seal"}, set(), {"forced"}),
        ("12181", {"reward", "permanent"}, set(), set()),
        ("13024", {"predator", "elusive", "patrol"}, set(), set()),
    ]
    for code, req_kw, req_act, req_trig in sentinel_reqs:
        card = cards_by_code.get(code)
        if not card:
            errors.append(f"Missing sentinel card {code}")
            continue
        kw_set = set(card.get("keywords") or [])
        act_set = set(card.get("action_designators") or [])
        all_tags = _all_card_tags(card)
        miss_kw = req_kw - kw_set
        miss_act = req_act - act_set
        miss_trig = req_trig - all_tags
        if miss_kw:
            errors.append(f"Sentinel {code} missing keywords: {sorted(miss_kw)} (got {sorted(kw_set)})")
        if miss_act:
            errors.append(f"Sentinel {code} missing action_designators: {sorted(miss_act)} (got {sorted(act_set)})")
        if miss_trig:
            errors.append(f"Sentinel {code} missing trigger_designators: {sorted(miss_trig)} (got {sorted(all_tags)})")

        doc_rel = card.get("doc_path")
        if not doc_rel:
            errors.append(f"Sentinel {code} missing doc_path")
        else:
            doc_path, doc_anchor = _split_doc_ref(doc_rel)
            if not doc_path.exists():
                errors.append(f"Sentinel {code} doc file missing: {doc_rel}")
            else:
                doc_links = _doc_keyword_targets(doc_path, doc_anchor, doc_cache)
                missing_links = (req_kw | req_act | req_trig) - doc_links
                if missing_links:
                    errors.append(f"Sentinel {code} doc {doc_rel} missing Markdown links for: {sorted(missing_links)}")

    c13024 = cards_by_code.get("13024")
    if c13024 and not c13024.get("text_is_fallback_en"):
        errors.append("Sentinel 13024 (cob) expected text_is_fallback_en=True")

    # Hidden vs Veiled (06) vs Concealed (09): zero conflation
    hidden_codes = {c for c, card in cards_by_code.items() if "hidden" in (card.get("keywords") or [])}
    veiled_codes = {c for c, card in cards_by_code.items() if "veiled" in (card.get("keywords") or [])}
    concealed_codes = {c for c, card in cards_by_code.items() if "concealed" in (card.get("keywords") or [])}

    carcosa_hidden = [c for c in hidden_codes if c.startswith("03")]
    de_hidden = [c for c in hidden_codes if c.startswith("06")]
    if not carcosa_hidden or not de_hidden:
        errors.append(
            f"Expected Hidden cards in both Carcosa (03={len(carcosa_hidden)}) and Dream-Eaters (06={len(de_hidden)})"
        )
    if not veiled_codes:
        errors.append("Expected Veiled cards (>0) in Dream-Eaters (06)")
    elif any(not c.startswith("06") for c in veiled_codes):
        bad_v = sorted(c for c in veiled_codes if not c.startswith("06"))[:10]
        errors.append(f"Veiled keyword matched non-06 cards: {bad_v}")
    if not concealed_codes:
        errors.append("Expected Concealed cards (>0)")
    elif any(c.startswith("06") for c in concealed_codes):
        bad_c = sorted(c for c in concealed_codes if c.startswith("06"))[:10]
        errors.append(f"Concealed keyword conflated onto 06 cards: {bad_c}")

    overlap_hvc = (hidden_codes & veiled_codes) | (hidden_codes & concealed_codes) | (veiled_codes & concealed_codes)
    if overlap_hvc:
        errors.append(f"Conflation among hidden/veiled/concealed cards: {sorted(overlap_hvc)[:15]}")

    for c, sc in src_base.items():
        en = f"{sc.get('real_text') or ''}\n{sc.get('real_back_text') or ''}"
        card = cards_by_code.get(c)
        if not card:
            continue
        kws = set(card.get("keywords") or [])
        if re.search(r"(?m)^Hidden\.", en) and "hidden" not in kws:
            errors.append(f"{c}: EN starts with Hidden. but 'hidden' not detected")
        if c.startswith("06") and re.search(r"(?m)^Veiled\.", en) and "veiled" not in kws:
            errors.append(f"{c}: EN 06 card starts with Veiled. but 'veiled' not detected")
        if re.search(r"(?m)^Concealed\b", en) and "concealed" not in kws:
            errors.append(f"{c}: EN starts with Concealed but 'concealed' not detected")

    # Relentless: all 8 printed tdcc enemies + any tdcc cards referencing/granting relentless, excluding traps
    expected_relentless = {"11573", "11671", "11674b", "11686", "11725", "11726", "11727", "11744"}
    actual_relentless = {c for c, card in cards_by_code.items() if "relentless" in _all_card_tags(card)}
    missing_relentless = expected_relentless - actual_relentless
    if missing_relentless:
        errors.append(f"Relentless missing required tdcc enemies: {sorted(missing_relentless)}")
    for c in sorted(actual_relentless):
        sc = src_base.get(c, {})
        en = f"{sc.get('real_text') or ''}\n{sc.get('real_back_text') or ''}"
        if not c.startswith("11") or not re.search(r"(?i)\brelentless\b", en):
            errors.append(f"Non-tdcc or non-relentless card tagged as relentless: {c}")
    for non_rel in ("60180", "60109", "01179"):
        if non_rel in cards_by_code and "relentless" in _all_card_tags(cards_by_code[non_rel]):
            errors.append(f"Trap card {non_rel} falsely tagged as relentless")

    # Exact deckbuilding/flag counts
    exact_kw_counts = {
        "customizable": 16,
        "bonded": 31,
        "permanent": 99,
        "exceptional": 28,
        "myriad": 25,
        "exile": 16,
    }
    for slug, expected_n in exact_kw_counts.items():
        found_codes = [c for c, card in cards_by_code.items() if slug in (card.get("keywords") or [])]
        if len(found_codes) != expected_n:
            errors.append(f"Keyword '{slug}' count mismatch: got {len(found_codes)}, expected {expected_n}")

    for trap_exile in ("09034", "09122", "11027"):
        if trap_exile in cards_by_code and "exile" in (cards_by_code[trap_exile].get("keywords") or []):
            errors.append(f"Trap card {trap_exile} (Council-in-Exile) falsely tagged as exile")

    elusive_count = sum(1 for card in cards_by_code.values() if "elusive" in (card.get("keywords") or []))
    if elusive_count == 0:
        errors.append("Expected >0 elusive cards")

    details.append(
        f"Sentinels verified: hidden={len(hidden_codes)} (03={len(carcosa_hidden)}, 06={len(de_hidden)}), "
        f"veiled={len(veiled_codes)}, concealed={len(concealed_codes)}, elusive={elusive_count}, "
        f"relentless={len(actual_relentless)}"
    )


def _extract_en_bold_actions(en_all: str) -> set[str]:
    """Extract lowercase action designator words from EN <b>Action</b> / <b>A/B</b> tags."""
    pat = re.compile(
        r"(?i)<b>\s*((?:Fight|Evade|Investigate|Move|Engage|Parley|Resign|Activate)"
        r"(?:\s*/\s*(?:Fight|Evade|Investigate|Move|Engage|Parley|Resign|Activate))*)\s*[.:]?\s*</b>"
    )
    found: set[str] = set()
    for m in pat.finditer(en_all):
        for part in m.group(1).split("/"):
            w = part.strip().lower()
            if w:
                found.add(w)
    return found


def _audit_full_corpus(
    cards_by_code: dict[str, dict[str, Any]],
    src_base: dict[str, dict[str, Any]],
    known_kw_slugs: set[str],
    doc_cache: dict[Path, str],
    errors: list[str],
    details: list[str],
) -> None:
    """Cross-check all 6,047 cards for precision/recall on keywords & action designators."""
    unknown_slugs: list[str] = []
    missing_docs: list[str] = []
    narrative_fight_fp: list[str] = []
    narrative_attack_checked = 0
    action_recall_misses: list[str] = []
    action_fp: list[str] = []
    kw_recall_misses: list[str] = []

    bold_action_words = [
        ("fight", r"(?:攻击|战斗|攻擊|戰鬥)"),
        ("evade", r"(?:躲避|迴避|逃脫)"),
        ("investigate", r"(?:调查|調查)"),
        ("parley", r"(?:谈判|交涉|談判)"),
        ("resign", r"(?:撤退|投降|放棄)"),
    ]
    standalone_en_checks = [
        ("permanent", re.compile(r"(?m)^Permanent\.")),
        ("exceptional", re.compile(r"(?m)^Exceptional\.")),
        ("myriad", re.compile(r"(?m)^Myriad\.")),
        ("massive", re.compile(r"(?m)^Massive\.")),
        ("hunter", re.compile(r"(?m)^Hunter\.")),
        ("retaliate", re.compile(r"(?m)^Retaliate\.")),
        ("alert", re.compile(r"(?m)^Alert\.")),
        ("aloof", re.compile(r"(?m)^Aloof\.")),
        ("peril", re.compile(r"(?m)^Peril\.")),
        ("surge", re.compile(r"(?m)^Surge\.")),
        ("elusive", re.compile(r"(?m)^Elusive\.")),
        ("uses", re.compile(r"(?m)^Uses\s*\(")),
        ("seal", re.compile(r"(?m)^Seal\s*\(")),
    ]
    narrative_attack_re = re.compile(r"(?i)(?:an\s+enemy|enemies|it|that\s+enemy)\s+attacks?\s+(?:you|an\s+investigator)")

    for code, card in cards_by_code.items():
        all_tags = _all_card_tags(card)
        bad_tags = sorted(t for t in all_tags if t not in known_kw_slugs)
        if bad_tags:
            unknown_slugs.append(f"{code}: {bad_tags}")

        doc_rel = card.get("doc_path")
        doc_path, doc_anchor = _split_doc_ref(doc_rel) if doc_rel else (None, "")
        if not doc_path or not doc_path.exists():
            missing_docs.append(code)

        sc = src_base.get(code, {})
        en_parts = [
            sc.get("real_text") or "",
            sc.get("real_back_text") or "",
            sc.get("real_customization_text") or "",
        ]
        zh_parts = [
            card.get("text") or "",
            card.get("back_text") or "",
            sc.get("customization_text") or "",
            card.get("customization_text_md_tpl") or "",
        ]
        for opt in sc.get("customization_options") or []:
            if isinstance(opt, dict):
                if opt.get("real_text"):
                    en_parts.append(opt["real_text"])
                if opt.get("text"):
                    zh_parts.append(opt["text"])
        en_all = "\n".join(en_parts)
        zh_all = "\n".join(zh_parts)

        acts = set(card.get("action_designators") or [])
        kws = set(card.get("keywords") or [])
        en_bold_actions = _extract_en_bold_actions(en_all)

        for slug, pat in standalone_en_checks:
            if pat.search(en_all) and slug not in kws:
                kw_recall_misses.append(f"{code}: EN '{slug}' missed")

        for slug, zh_pat in bold_action_words:
            has_en_bold = slug in en_bold_actions
            has_zh_bold = bool(re.search(rf"(?:<b>|\*\*)\s*{zh_pat}", zh_all))
            if has_en_bold and slug not in acts:
                action_recall_misses.append(f"{code}: bold EN '{slug}' missing from action_designators")
            if slug in acts and not (has_en_bold or has_zh_bold):
                action_fp.append(f"{code}: '{slug}' in action_designators without bold designator")

        if narrative_attack_re.search(en_all) and "fight" not in en_bold_actions and not re.search(
            r"(?:<b>|\*\*)\s*(?:攻击|战斗|攻擊|戰鬥)", zh_all
        ):
            narrative_attack_checked += 1
            if "fight" in acts:
                narrative_fight_fp.append(f"{code}: fight in action_designators")
            elif doc_path and doc_path.exists() and "fight" in _doc_keyword_targets(doc_path, doc_anchor, doc_cache):
                narrative_fight_fp.append(f"{code}: fight.md linked in narrative attack card")

    if unknown_slugs:
        errors.append(f"Cards reference unknown keyword slugs ({len(unknown_slugs)}): {unknown_slugs[:10]}")
    if missing_docs:
        errors.append(f"Cards missing doc_path Markdown file ({len(missing_docs)}): {missing_docs[:10]}")
    if kw_recall_misses:
        errors.append(f"EN standalone keyword recall misses ({len(kw_recall_misses)}): {kw_recall_misses[:15]}")
    if action_recall_misses:
        errors.append(f"Action designator recall misses ({len(action_recall_misses)}): {action_recall_misses[:15]}")
    if action_fp:
        errors.append(f"False positive action designators ({len(action_fp)}): {action_fp[:15]}")
    if narrative_fight_fp:
        errors.append(f"Narrative attack cards falsely linked to fight ({len(narrative_fight_fp)}): {narrative_fight_fp[:15]}")

    details.append(
        f"Audited {len(cards_by_code)} cards: narrative-attack precision sample={narrative_attack_checked} (0 FP target), "
        f"kw_recall_misses={len(kw_recall_misses)}, action_fp={len(action_fp)}."
    )


def verify_gate_4_keyword_audit() -> GateResult:
    """Gate 4: Precision & recall audit of keyword markup across all 6,047 cards."""
    errors: list[str] = []
    details: list[str] = []

    kw_json_path = DATA_DIR / "keywords.json"
    if not kw_json_path.exists():
        return GateResult("Gate 4: Keyword Markup Precision & Recall Audit", False, "Missing data/keywords.json", errors=[str(kw_json_path)])
    if not SOURCE_CARDS_PATH.exists():
        return GateResult(
            "Gate 4: Keyword Markup Precision & Recall Audit",
            False,
            f"client source not found ({SOURCE_CARDS_PATH}); set ARKHAM_CLIENT_ROOT",
            skipped=True,
        )

    kw_raw = load_json(kw_json_path)
    kw_list = kw_raw.get("keywords", []) if isinstance(kw_raw, dict) else kw_raw
    known_kw_slugs = {k["slug"] for k in kw_list if isinstance(k, dict) and k.get("slug")}

    campaigns_path = DATA_DIR / "campaigns.json"
    if not campaigns_path.exists():
        errors.append("Missing data/campaigns.json")
    else:
        camp_raw = load_json(campaigns_path)
        camp_items = camp_raw.get("campaigns", camp_raw) if isinstance(camp_raw, dict) else camp_raw
        fan_camps = [
            c.get("id") or c.get("code")
            for c in (camp_items or [])
            if isinstance(c, dict) and (":" in str(c.get("id") or c.get("code") or "") or c.get("is_fan"))
        ]
        if fan_camps:
            errors.append(f"Fan/homebrew campaigns leaked into data/campaigns.json: {fan_camps[:10]}")

    player_cards, encounter_cards = load_all_generated_cards()
    cards_by_code = {c["code"]: c for c in (player_cards + encounter_cards) if c.get("code")}
    src_data = load_json(SOURCE_CARDS_PATH, encoding="utf-8-sig")
    all_src = src_data["data"]["all_card"] if isinstance(src_data, dict) else src_data
    src_base = {c["code"]: c for c in all_src if c.get("taboo_set_id") is None}

    doc_cache: dict[Path, str] = {}
    _audit_sentinel_cards(cards_by_code, src_base, doc_cache, errors, details)
    _audit_full_corpus(cards_by_code, src_base, known_kw_slugs, doc_cache, errors, details)

    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 4: Keyword Markup Precision & Recall Audit", passed, summary, details, errors)


def verify_gate_5_rules_completeness() -> GateResult:
    """Gate 5: Verify 100% coverage & Chinese translation quality of all 285 rules."""
    errors: list[str] = []
    details: list[str] = []

    if not PARSED_RULES_PATH.exists():
        return GateResult("Gate 5: Rules Reference Completeness", False, "Missing arkhamdb_rules_parsed.json", errors=["Missing parsed rules"])

    src_rules = load_json(PARSED_RULES_PATH)
    src_pairs = {(int(r["order"]), str(r["id"])) for r in src_rules}
    src_ids = {str(r["id"]) for r in src_rules}
    if len(src_rules) != EXPECTED_RULES_COUNT:
        errors.append(f"Expected {EXPECTED_RULES_COUNT} source rules, got {len(src_rules)}")

    rules_ref_path = DATA_DIR / "rules_reference.json"
    if not rules_ref_path.exists():
        errors.append(f"Missing {rules_ref_path}")
        return GateResult("Gate 5: Rules Reference Completeness", False, "Missing rules_reference.json", errors=errors)

    ref_data = load_json(rules_ref_path)
    entries = ref_data.get("entries", ref_data) if isinstance(ref_data, dict) else ref_data
    if not isinstance(entries, list):
        errors.append("rules_reference.json has unexpected structure (not list or dict.entries)")
        return GateResult("Gate 5: Rules Reference Completeness", False, "Invalid rules_reference.json", errors=errors)

    if len(entries) != EXPECTED_TOTAL_RULES:
        errors.append(f"Expected {EXPECTED_TOTAL_RULES} entries in rules_reference.json, got {len(entries)}")
    grimoire_entries = [e for e in entries if e.get("origin") == "grimoire"]
    if len(grimoire_entries) != EXPECTED_GRIMOIRE_RULES:
        errors.append(f"Expected {EXPECTED_GRIMOIRE_RULES} Grimoire-added rules, got {len(grimoire_entries)}")
    all_entries = entries
    entries = [e for e in entries if e.get("origin") != "grimoire"]

    ref_pairs = [(e.get("order"), e.get("id")) for e in entries]
    ref_pair_set = {(int(o), str(i)) for o, i in ref_pairs if o is not None and i is not None}
    if len(ref_pairs) != len(ref_pair_set):
        errors.append(f"Duplicate (order, id) pairs in rules_reference.json: {len(ref_pairs) - len(ref_pair_set)}")

    missing_pairs = src_pairs - ref_pair_set
    extra_pairs = ref_pair_set - src_pairs
    if missing_pairs:
        errors.append(f"Missing rule (order, id) pairs ({len(missing_pairs)}): {sorted(missing_pairs)[:15]}")
    if extra_pairs:
        errors.append(f"Extra rule (order, id) pairs ({len(extra_pairs)}): {sorted(extra_pairs)[:15]}")

    missing_ids = src_ids - {str(e.get("id")) for e in entries}
    if missing_ids:
        errors.append(f"Missing rule IDs ({len(missing_ids)}): {sorted(missing_ids)[:15]}")

    slugs = [e.get("slug") for e in all_entries if e.get("slug")]
    if len(slugs) != len(all_entries) or len(slugs) != len(set(slugs)):
        errors.append(
            f"Rule slugs must be non-empty and unique: total={len(entries)}, "
            f"non_empty={len(slugs)}, unique={len(set(slugs))}"
        )

    low_zh_entries: list[str] = []
    empty_fields: list[str] = []
    for entry in all_entries:
        rid = str(entry.get("id", "<missing>"))
        title_zh = str(entry.get("title_zh") or "").strip()
        body_zh = str(entry.get("body_md_zh") or entry.get("body_zh") or "").strip()
        if not title_zh:
            empty_fields.append(f"{rid}: empty title_zh")
        if not body_zh:
            empty_fields.append(f"{rid}: empty body_md_zh")
            continue

        # Strip markdown placeholders, badges, links, and code for CJK ratio check
        plain = re.sub(r"\{\{(?:KW|RULE):[^|}]+\|([^}]+)\}\}", r"\1", body_zh)
        plain = re.sub(r"`[^`]+`", "", plain)
        plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", plain)
        cjk_chars = len(CJK_RE.findall(plain))
        latin_chars = sum(len(w) for w in LATIN_WORD_RE.findall(plain))
        total_alpha = cjk_chars + latin_chars
        ratio = (cjk_chars / total_alpha) if total_alpha > 0 else 0.0
        if cjk_chars < 2 or (total_alpha > 40 and ratio < 0.25):
            low_zh_entries.append(f"{rid}: cjk={cjk_chars}, latin={latin_chars}, ratio={ratio:.2f}")

    if empty_fields:
        errors.append(f"Empty title_zh/body_md_zh entries: {len(empty_fields)}")
        errors.extend(empty_fields[:20])
    if low_zh_entries:
        errors.append(f"Suspicious low-Chinese/stub rule entries: {len(low_zh_entries)}")
        errors.extend(low_zh_entries[:20])

    rules_docs_dir = DOCS_DIR / "rules"
    if not (rules_docs_dir / "README.md").exists():
        errors.append("Missing docs/rules/README.md")
    rule_md_count = len(list(rules_docs_dir.rglob("*.md"))) if rules_docs_dir.exists() else 0
    if rule_md_count == 0:
        errors.append("No Markdown files found under docs/rules/")

    details.append(f"Checked {len(entries)} rule entries, {rule_md_count} Markdown files in docs/rules/.")
    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 5: Rules Reference Completeness", passed, summary, details, errors)


def _verify_sqlite_db(
    db_path: Path,
    expected_kw_count: int,
    errors: list[str],
    details: list[str],
) -> None:
    """Verify SQLite table row counts, purity, and FTS5 index queries."""
    if not db_path.exists() or db_path.stat().st_size == 0:
        errors.append(f"Missing or empty SQLite database: {db_path}")
        return

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").fetchall()
        }
        required_tables = {
            "cycles",
            "packs",
            "encounter_sets",
            "campaigns",
            "cards",
            "card_keywords",
            "keywords",
            "rules",
            "taboo_sets",
            "taboo_entries",
            "cards_fts",
            "keywords_fts",
            "rules_fts",
        }
        missing_tables = sorted(required_tables - tables)
        if missing_tables:
            errors.append(f"SQLite missing tables: {missing_tables}")
            return

        expected_queries = [
            ("cards", "SELECT COUNT(*) FROM cards", EXPECTED_BASE_COUNT),
            ("player_cards", "SELECT COUNT(*) FROM cards WHERE is_encounter = 0", 1983),
            ("encounter_cards", "SELECT COUNT(*) FROM cards WHERE is_encounter = 1", 4064),
            ("core_investigators", "SELECT COUNT(*) FROM cards WHERE is_core_investigator = 1", 79),
            ("rules", "SELECT COUNT(*) FROM rules", EXPECTED_TOTAL_RULES),
            ("taboo_sets", "SELECT COUNT(*) FROM taboo_sets", len(EXPECTED_TABOO_VERSIONS)),
            ("taboo_entries", "SELECT COUNT(*) FROM taboo_entries", EXPECTED_TABOO_COUNT),
            ("cycles", "SELECT COUNT(*) FROM cycles", 19),
            ("packs", "SELECT COUNT(*) FROM packs", 114),
            ("encounter_sets", "SELECT COUNT(*) FROM encounter_sets", 387),
        ]
        if expected_kw_count > 0:
            expected_queries.append(("keywords", "SELECT COUNT(*) FROM keywords", expected_kw_count))

        counts_summary: list[str] = []
        for label, sql, exp in expected_queries:
            actual = conn.execute(sql).fetchone()[0]
            counts_summary.append(f"{label}={actual}")
            if actual != exp:
                errors.append(f"SQLite {label} count={actual}, expected {exp}")

        hb = conn.execute(
            "SELECT COUNT(*) FROM cards WHERE code LIKE '%:%' OR code LIKE 'zdm_%'"
        ).fetchone()[0]
        if hb:
            errors.append(f"SQLite contains {hb} homebrew card rows")

        for fts_table, term in (
            ("cards_fts", "01016"),
            ("keywords_fts", "veiled"),
            ("rules_fts", "Attack_of_Opportunity"),
        ):
            hits = conn.execute(f"SELECT COUNT(*) FROM {fts_table} WHERE {fts_table} MATCH ?", (term,)).fetchone()[0]
            if hits < 1:
                errors.append(f"SQLite FTS table {fts_table} returned 0 rows for MATCH {term!r}")

        details.append("SQLite verified: " + ", ".join(counts_summary))
    finally:
        conn.close()


def _run_cli(cli_path: Path, *cli_args: str) -> tuple[int, str, str]:
    """Run tools/arkham_cli.py as a real UTF-8 subprocess."""
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(cli_path), *cli_args],
        cwd=str(LIB_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    return proc.returncode, proc.stdout, proc.stderr


def _run_cli_json(cli_path: Path, errors: list[str], *cli_args: str) -> Any:
    """Execute a CLI subcommand with --format json and parse its stdout JSON."""
    rc, out, err = _run_cli(cli_path, *cli_args, "--format", "json")
    label = " ".join(cli_args)
    if rc != 0:
        errors.append(f"CLI `{label} --format json` failed (exit {rc}): {(err or out).strip()[:200]}")
        return None
    try:
        return json.loads(out)
    except json.JSONDecodeError as exc:
        errors.append(f"CLI `{label} --format json` produced invalid JSON ({exc}): {out[:200]}")
        return None


def verify_gate_6_sqlite_and_cli() -> GateResult:
    """Gate 6: SQLite integrity & end-to-end subprocess checks of tools/arkham_cli.py."""
    errors: list[str] = []
    details: list[str] = []

    expected_kw_count = 0
    kw_json_path = DATA_DIR / "keywords.json"
    if kw_json_path.exists():
        kw_raw = load_json(kw_json_path)
        expected_kw_count = len(kw_raw.get("keywords", []) if isinstance(kw_raw, dict) else kw_raw)

    _verify_sqlite_db(DATA_DIR / "arkham_library.sqlite", expected_kw_count, errors, details)

    cli_path = TOOLS_DIR / "arkham_cli.py"
    if not cli_path.exists():
        errors.append(f"Missing CLI script: {cli_path}")
        return GateResult("Gate 6: SQLite & CLI End-to-End Tests", False, "Missing arkham_cli.py", details, errors)

    # Human-readable CLI smoke tests
    text_checks = [
        (("stats",), ("6047", str(EXPECTED_TOTAL_RULES))),
        (("card", "01016"), ("01016", "uses.md", "fight.md")),
        (("card", "01001"), ("01001", "罗兰")),
        (("card", "12181"), ("12181", "reward.md")),
        (("cards", "--keyword", "hunter"), ("剧透",)),
        (("cards", "--keyword", "hunter", "--spoilers"), ()),
        (("keyword", "隐匿"), ("隐匿", "剧透")),
        (("keyword", "封印"), ("封印", "seal")),
        (("rule", "借机攻击"), ("借机攻击", "Attack_of_Opportunity")),
        (("taboo", "2.5"), ("2.5",)),
    ]
    for args_tuple, must_contain in text_checks:
        rc, out, err = _run_cli(cli_path, *args_tuple)
        cmd_str = " ".join(args_tuple)
        if rc != 0:
            errors.append(f"CLI `{cmd_str}` failed (exit {rc}): {(err or out).strip()[:200]}")
            continue
        if not out.strip():
            errors.append(f"CLI `{cmd_str}` returned empty stdout")
            continue
        for needle in must_contain:
            if needle not in out:
                errors.append(f"CLI `{cmd_str}` output missing expected text {needle!r}")

    # JSON end-to-end assertions
    stats_j = _run_cli_json(cli_path, errors, "stats")
    if isinstance(stats_j, dict):
        sc = stats_j.get("sqlite_counts", {})
        if sc.get("total_cards") != EXPECTED_BASE_COUNT or sc.get("rules") != EXPECTED_TOTAL_RULES:
            errors.append(f"CLI stats JSON unexpected sqlite_counts: {sc}")

    c16_j = _run_cli_json(cli_path, errors, "card", "01016")
    if isinstance(c16_j, dict) and ("uses" not in (c16_j.get("keywords") or []) or "fight" not in (c16_j.get("action_designators") or [])):
        errors.append(f"CLI card 01016 JSON missing uses/fight: {c16_j.get('keywords')} / {c16_j.get('action_designators')}")

    c01_j = _run_cli_json(cli_path, errors, "card", "01001")
    if isinstance(c01_j, dict) and c01_j.get("code") != "01001":
        errors.append("CLI card 01001 JSON invalid code")

    c12181_j = _run_cli_json(cli_path, errors, "card", "12181")
    if isinstance(c12181_j, dict) and "reward" not in (c12181_j.get("keywords") or []):
        errors.append(f"CLI card 12181 JSON missing 'reward': {c12181_j.get('keywords')}")

    hunter_no = _run_cli_json(cli_path, errors, "cards", "--keyword", "hunter", "--limit", "0")
    hunter_sp = _run_cli_json(cli_path, errors, "cards", "--keyword", "hunter", "--spoilers", "--limit", "0")
    if isinstance(hunter_no, dict) and isinstance(hunter_sp, dict):
        no_cards = hunter_no.get("cards") or []
        sp_cards = hunter_sp.get("cards") or []
        if hunter_no.get("hidden_encounter_count", 0) <= 0:
            errors.append("CLI `cards --keyword hunter` expected hidden_encounter_count > 0")
        if any(c.get("is_encounter") for c in no_cards):
            errors.append("CLI `cards --keyword hunter` leaked encounter cards without --spoilers!")
        if not any(c.get("is_encounter") for c in sp_cards) or len(sp_cards) <= len(no_cards):
            errors.append("CLI `cards --keyword hunter --spoilers` failed to include encounter cards")

    kw_hidden_j = _run_cli_json(cli_path, errors, "keyword", "隐匿")
    if isinstance(kw_hidden_j, dict):
        slugs = {m.get("slug") for m in (kw_hidden_j.get("matches") or []) if isinstance(m, dict)}
        if not {"veiled", "concealed"}.issubset(slugs) or slugs - {"hidden", "veiled", "concealed"}:
            errors.append(f"CLI `keyword 隐匿` disambiguation mismatch: got {sorted(slugs)}")

    kw_seal_j = _run_cli_json(cli_path, errors, "keyword", "封印")
    if isinstance(kw_seal_j, dict) and kw_seal_j.get("slug") != "seal":
        errors.append(f"CLI `keyword 封印` unexpected slug: {kw_seal_j.get('slug')}")

    rule_aoo_j = _run_cli_json(cli_path, errors, "rule", "借机攻击")
    if isinstance(rule_aoo_j, dict):
        r_obj = rule_aoo_j.get("rule") or {}
        if r_obj.get("id") != "Attack_of_Opportunity" or not str(r_obj.get("body_md_zh") or "").strip():
            errors.append(f"CLI `rule 借机攻击` unexpected response: id={r_obj.get('id')}")

    tab25_j = _run_cli_json(cli_path, errors, "taboo", "2.5")
    if isinstance(tab25_j, dict):
        if str(tab25_j.get("version") or (tab25_j.get("taboo_set") or {}).get("name") or "") != "2.5" and tab25_j.get("count", 0) < 90:
            errors.append(f"CLI `taboo 2.5` unexpected JSON keys/count: {list(tab25_j.keys())}")
        if not (tab25_j.get("entries") or tab25_j.get("cards")):
            errors.append("CLI `taboo 2.5` JSON returned empty entries")

    details.append("Executed 20 CLI text/JSON end-to-end invocations successfully." if not errors else "CLI checks completed with failures.")
    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 6: SQLite & CLI End-to-End Tests", passed, summary, details, errors)


def verify_gate_7_web_bundle() -> GateResult:
    """Gate 7: Verify web/* files, node --check web/app.js, and window.ARKHAM_DATA integrity."""
    errors: list[str] = []
    details: list[str] = []

    required_files = [
        WEB_DIR / "index.html",
        WEB_DIR / "styles.css",
        WEB_DIR / "app.js",
        WEB_DIR / "data-bundle.js",
    ]
    missing = [str(p.relative_to(LIB_ROOT)) for p in required_files if not p.exists() or p.stat().st_size == 0]
    if missing:
        return GateResult(
            "Gate 7: Web Bundle & Syntax Verification",
            False,
            f"Missing or empty web files: {', '.join(missing)}",
            errors=[f"Missing/empty: {m}" for m in missing],
        )

    app_js = WEB_DIR / "app.js"
    syntax_proc = subprocess.run(
        ["node", "--check", str(app_js)],
        cwd=str(LIB_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    if syntax_proc.returncode != 0:
        errors.append(f"node --check web/app.js failed: {syntax_proc.stderr.strip() or syntax_proc.stdout.strip()}")
    else:
        details.append("node --check web/app.js passed.")

    expected_kw_count = 0
    kw_json_path = DATA_DIR / "keywords.json"
    if kw_json_path.exists():
        kw_raw = load_json(kw_json_path)
        if isinstance(kw_raw, dict):
            expected_kw_count = len(kw_raw.get("keywords", []))
        elif isinstance(kw_raw, list):
            expected_kw_count = len(kw_raw)

    bundle_path = WEB_DIR / "data-bundle.js"
    node_script = r"""
const fs = require('fs');
const vm = require('vm');
const bundlePath = process.argv[1];
const expectedKwCount = parseInt(process.argv[2] || '0', 10);
const expectedRules = parseInt(process.argv[3] || '0', 10);
const code = fs.readFileSync(bundlePath, 'utf8');
const context = { window: {} };
vm.runInNewContext(code, context, { filename: 'data-bundle.js' });
const d = context.window.ARKHAM_DATA;
if (!d || typeof d !== 'object') {
  console.error(JSON.stringify({ ok: false, errors: ['window.ARKHAM_DATA missing or not an object'] }));
  process.exit(1);
}
const errors = [];
const cards = Array.isArray(d.cards) ? d.cards : [];
const keywords = Array.isArray(d.keywords) ? d.keywords : [];
const rules = Array.isArray(d.rules) ? d.rules : [];
const taboo = d.taboo || {};
const tabooVersions = Array.isArray(taboo.versions) ? taboo.versions : [];
const tabooEntries = Array.isArray(taboo.entries) ? taboo.entries : [];

if (cards.length !== 6047) errors.push(`cards.length=${cards.length}, expected 6047`);
const cardCodes = new Set();
let missingCardFields = 0;
let homebrewCards = 0;
let missingImg = 0;
let withBackImg = 0;
for (const c of cards) {
  if (!c.code || !(c.name || c.real_name) || !c.type_code || !c.pack_code || !c.cycle_code || !c.faction_code || typeof c.is_encounter !== 'boolean') {
    missingCardFields++;
  }
  if (!c.img) missingImg++;
  if (c.img_b) withBackImg++;
  if (c.code) {
    if (String(c.code).includes(':')) homebrewCards++;
    cardCodes.add(c.code);
  }
}
if (cardCodes.size !== 6047) errors.push(`unique card codes=${cardCodes.size}, expected 6047`);
if (missingCardFields > 0) errors.push(`cards with missing critical fields=${missingCardFields}`);
if (homebrewCards > 0) errors.push(`homebrew cards in bundle=${homebrewCards}`);
if (missingImg > 0) errors.push(`cards missing img in web bundle=${missingImg}`);

if (keywords.length === 0) errors.push('keywords.length === 0');
if (expectedKwCount > 0 && keywords.length !== expectedKwCount) {
  errors.push(`keywords.length=${keywords.length}, expected ${expectedKwCount}`);
}
let missingKwFields = 0;
for (const k of keywords) {
  if (!k.slug || !k.category || !k.name_zh || !k.name_en || !k.summary_zh || !k.rules_zh) {
    missingKwFields++;
  }
}
if (missingKwFields > 0) errors.push(`keywords with missing critical fields=${missingKwFields}`);

if (rules.length !== expectedRules) errors.push(`rules.length=${rules.length}, expected ${expectedRules}`);
let missingRuleFields = 0;
for (const r of rules) {
  if (r.order == null || !r.id || !r.slug || !r.title_zh || !r.body_md_zh) {
    missingRuleFields++;
  }
}
if (missingRuleFields > 0) errors.push(`rules with missing critical fields=${missingRuleFields}`);

if (tabooVersions.length !== 10) errors.push(`taboo.versions.length=${tabooVersions.length}, expected 10`);
if (tabooEntries.length !== 559) errors.push(`taboo.entries.length=${tabooEntries.length}, expected 559`);
let missingTabooFields = 0;
for (const t of tabooEntries) {
  if (!t.code || !(t.taboo_set_id != null || t.taboo_version)) {
    missingTabooFields++;
  }
}
if (missingTabooFields > 0) errors.push(`taboo entries with missing critical fields=${missingTabooFields}`);

const report = {
  ok: errors.length === 0,
  errors,
  counts: {
    cards: cards.length,
    player_cards: cards.filter(c => !c.is_encounter).length,
    encounter_cards: cards.filter(c => c.is_encounter).length,
    keywords: keywords.length,
    rules: rules.length,
    taboo_versions: tabooVersions.length,
    taboo_entries: tabooEntries.length,
    with_front_img: cards.length - missingImg,
    with_back_img: withBackImg,
    missing_critical_fields: missingCardFields + missingKwFields + missingRuleFields + missingTabooFields,
  }
};
console.log(JSON.stringify(report));
process.exit(errors.length === 0 ? 0 : 1);
"""
    bundle_proc = subprocess.run(
        ["node", "-e", node_script, str(bundle_path), str(expected_kw_count), str(EXPECTED_TOTAL_RULES)],
        cwd=str(LIB_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
    )
    stdout_txt = bundle_proc.stdout.strip()
    stderr_txt = bundle_proc.stderr.strip()
    if stdout_txt:
        try:
            payload = json.loads(stdout_txt.splitlines()[-1])
            counts = payload.get("counts", {})
            size_mb = bundle_path.stat().st_size / (1024 * 1024)
            details.append(
                f"web/data-bundle.js ({size_mb:.2f} MB): cards={counts.get('cards')}, "
                f"img={counts.get('with_front_img')}/{counts.get('with_back_img')}, "
                f"keywords={counts.get('keywords')}, rules={counts.get('rules')}, "
                f"taboo={counts.get('taboo_entries')}/{counts.get('taboo_versions')}v, "
                f"missing_fields={counts.get('missing_critical_fields')}"
            )
            for err in payload.get("errors", []):
                errors.append(f"ARKHAM_DATA: {err}")
        except json.JSONDecodeError:
            errors.append(f"Unexpected node output: {stdout_txt[:300]}")
    if bundle_proc.returncode != 0 and not errors:
        errors.append(f"Node bundle validation failed (exit {bundle_proc.returncode}): {stderr_txt[:300]}")
    elif stderr_txt and bundle_proc.returncode != 0:
        errors.append(stderr_txt[:300])

    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 7: Web Bundle & Syntax Verification", passed, summary, details, errors)


def _is_valid_image_magic(path: Path) -> bool:
    """Verify image header matches its suffix (.webp / .jpg / .png)."""
    if not path.exists() or not path.is_file() or path.stat().st_size == 0:
        return False
    with path.open("rb") as fh:
        hdr = fh.read(16)
    ext = path.suffix.lower()
    if ext == ".webp":
        return len(hdr) >= 12 and hdr[:4] == b"RIFF" and hdr[8:12] == b"WEBP"
    if ext in (".jpg", ".jpeg"):
        return hdr.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return hdr.startswith(b"\x89PNG\r\n\x1a\n")
    return False


def verify_gate_8_card_images() -> GateResult:
    """Gate 8: Verify card_images.json, JSONL/SQLite art references, magic bytes, and zero homebrew."""
    errors: list[str] = []
    details: list[str] = []

    card_images_path = DATA_DIR / "card_images.json"
    if not card_images_path.exists():
        return GateResult(
            "Gate 8: Official Card Images & Purity",
            False,
            f"Missing {card_images_path}",
            errors=[f"Missing {card_images_path}"],
        )

    ci_data = load_json(card_images_path)
    ci_cards = ci_data.get("cards") or {}
    if len(ci_cards) != EXPECTED_BASE_COUNT:
        errors.append(f"card_images.json maps {len(ci_cards)} cards, expected {EXPECTED_BASE_COUNT}")

    player_cards, encounter_cards = load_all_generated_cards()
    all_cards = player_cards + encounter_cards
    official_codes = {str(c["code"]) for c in all_cards}
    homebrew_codes = collect_source_homebrew_codes()

    expected_paths: set[Path] = set()
    front_present = 0
    back_present = 0
    portrait_present = 0
    wide_present = 0

    for c in all_cards:
        code = str(c["code"])
        if code not in ci_cards:
            errors.append(f"card_images.json missing official card {code}")
            continue
        im = ci_cards[code]
        if c.get("image_front") != im.get("front"):
            errors.append(f"JSONL image_front mismatch for {code}: {c.get('image_front')} != {im.get('front')}")
        if c.get("image_back") != im.get("back"):
            errors.append(f"JSONL image_back mismatch for {code}: {c.get('image_back')} != {im.get('back')}")

        if not c.get("image_front"):
            errors.append(f"Official card {code} has null image_front")
        else:
            front_present += 1
            expected_paths.add((LIB_ROOT / c["image_front"]).resolve())
        if c.get("image_back"):
            back_present += 1
            expected_paths.add((LIB_ROOT / c["image_back"]).resolve())
        if c.get("image_portrait"):
            portrait_present += 1
            expected_paths.add((LIB_ROOT / c["image_portrait"]).resolve())
        if im.get("portrait_back"):
            expected_paths.add((LIB_ROOT / im["portrait_back"]).resolve())
        if c.get("image_portrait_wide"):
            wide_present += 1
            expected_paths.add((LIB_ROOT / c["image_portrait_wide"]).resolve())

    # Verify SQLite matches JSONL image fields
    db_path = DATA_DIR / "arkham_library.sqlite"
    if db_path.exists():
        conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            db_front_cnt = conn.execute("SELECT COUNT(*) FROM cards WHERE image_front IS NOT NULL").fetchone()[0]
            db_back_cnt = conn.execute("SELECT COUNT(*) FROM cards WHERE image_back IS NOT NULL").fetchone()[0]
            if db_front_cnt != front_present:
                errors.append(f"SQLite image_front count={db_front_cnt}, expected {front_present}")
            if db_back_cnt != back_present:
                errors.append(f"SQLite image_back count={db_back_cnt}, expected {back_present}")
        finally:
            conn.close()

    if not ART_PACK_PRESENT:
        details.append(
            f"Image index consistent for {len(expected_paths)} art paths "
            f"(fronts={front_present}/6047, backs={back_present}, portraits={portrait_present}, wide={wide_present})."
        )
        if errors:
            return GateResult(
                "Gate 8: Official Card Images & Purity", False, f"FAIL ({len(errors)} error(s))", details, errors
            )
        return GateResult(
            "Gate 8: Official Card Images & Purity",
            False,
            "image files not checked: local art pack (assets/cards etc.) is not unpacked",
            details,
            skipped=True,
        )

    # Check every referenced image exists and has valid WebP/JPG/PNG magic bytes
    bad_magic = 0
    for p in sorted(expected_paths):
        if not _is_valid_image_magic(p):
            bad_magic += 1
            if bad_magic <= 15:
                errors.append(f"Missing or corrupt image header: {p}")
    if bad_magic > 15:
        errors.append(f"... total {bad_magic} missing/corrupt image files")

    # Audit assets/ tree for orphan / homebrew art
    assets_root = LIB_ROOT / "assets"
    icons_root = (assets_root / "icons").resolve()
    actual_files = (
        {
            p.resolve()
            for p in assets_root.rglob("*")
            if p.is_file() and icons_root not in p.resolve().parents  # UI skill icons are not card art
        }
        if assets_root.exists()
        else set()
    )
    orphans = sorted(actual_files - expected_paths)
    if orphans:
        errors.append(f"Unexpected or orphan files under assets/ ({len(orphans)}): {[str(o) for o in orphans[:10]]}")

    hb_files = [
        str(p)
        for p in actual_files
        if ":" in p.stem or p.stem.startswith("zdm_") or p.stem in homebrew_codes
        or (p.stem not in official_codes and not (p.stem.endswith("b") and p.stem[:-1] in official_codes))
    ]
    if hb_files:
        errors.append(f"Non-official / homebrew art stems in assets/ ({len(hb_files)}): {hb_files[:10]}")

    details.append(
        f"Verified {len(expected_paths)} unique official art files "
        f"(fronts={front_present}/6047, backs={back_present}, portraits={portrait_present}, wide={wide_present}), "
        f"orphans={len(orphans)}, bad_magic={bad_magic}."
    )
    passed = not errors
    summary = "PASS" if passed else f"FAIL ({len(errors)} error(s))"
    return GateResult("Gate 8: Official Card Images & Purity", passed, summary, details, errors)


def main() -> int:
    """Run all 8 verification gates.

    Exit 0 iff no gate fails. Gates that need the read-only game client or the
    local art pack are reported as SKIP when those are absent; with --strict a
    skipped gate also counts as a failure (use it for the full local release check).
    """
    strict = "--strict" in sys.argv[1:]
    gates = [
        verify_gate_1_completeness_and_purity(),
        verify_gate_2_markdown_links(),
        verify_gate_3_markdown_cleanliness(),
        verify_gate_4_keyword_audit(),
        verify_gate_5_rules_completeness(),
        verify_gate_6_sqlite_and_cli(),
        verify_gate_7_web_bundle(),
        verify_gate_8_card_images(),
    ]

    all_passed = True
    counts = {"PASS": 0, "SKIP": 0, "FAIL": 0}
    for g in gates:
        status = "SKIP" if g.skipped else ("PASS" if g.passed else "FAIL")
        counts[status] += 1
        print(f"[{status}] {g.name}: {g.summary}")
        for d in g.details:
            print(f"  - {d}")
        for e in g.errors[:30]:
            print(f"  ! {e}")
        if len(g.errors) > 30:
            print(f"  ! ... and {len(g.errors) - 30} more errors")
        if status == "FAIL" or (strict and status == "SKIP"):
            all_passed = False

    print(
        f"\nSummary: {counts['PASS']} passed, {counts['SKIP']} skipped, {counts['FAIL']} failed"
        + (" (--strict: skipped gates count as failures)" if strict and counts["SKIP"] else "")
    )
    return 0 if all_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())

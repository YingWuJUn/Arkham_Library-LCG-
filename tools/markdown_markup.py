#!/usr/bin/env python3
"""HTML-to-Markdown normalization, icon badges, and bilingual keyword markup.

Driven by ``data/keywords_spec.json``. Produces clean Markdown templates with
``{{KW:slug|display}}`` placeholders for cards/investigators, and renders
relative Markdown links for any target file under ``docs/``.
"""

from __future__ import annotations

import html as html_lib
import json
import os
import re
from pathlib import Path
from typing import Any

# Canonical icon token normalization (handles all 7 upstream ArkhamUI typos)
ICON_EN_TO_ZH: dict[str, str] = {
    "action": "行动",
    "aciton": "行动",
    "reaction": "反应",
    "reation": "反应",
    "fast": "免费",
    "free": "免费",
    "willpower": "意志",
    "intellect": "智力",
    "intellent": "智力",
    "combat": "战力",
    "agility": "敏捷",
    "wild": "狂野",
    "elder_sign": "旧印",
    "auto_fail": "自动失败",
    "atuo_fail": "自动失败",
    "skull": "骷髅",
    "cultist": "异教徒",
    "tablet": "石碑",
    "elder_thing": "古神",
    "bless": "祝福",
    "curse": "诅咒",
    "frost": "寒霜",
    "blood": "鲜血",
    "per_investigator": "每位调查员",
    "per_inverstigator": "每位调查员",
    "per_invesetigator": "每位调查员",
    "guardian": "守护者",
    "seeker": "探求者",
    "rogue": "流浪者",
    "rouge": "流浪者",
    "mystic": "潜修者",
    "survivor": "求生者",
    "unique": "唯一",
    "codex": "密典",
    "day": "白日",
    "night": "黑夜",
}
for _ch in ("a", "b", "c", "d", "e"):
    ICON_EN_TO_ZH[f"seal_{_ch}"] = f"封印{_ch.upper()}"
for _i in range(26):
    _ch = chr(ord("a") + _i)
    ICON_EN_TO_ZH[f"tdc_rune_{_ch}"] = f"符文{_ch.upper()}"

KNOWN_ZH_ICONS: set[str] = set(ICON_EN_TO_ZH.values()) | {"快速", "万能"}

# Map Chinese/typo icon tokens inside rules or cards to canonical badge names
ICON_ZH_ALIASES: dict[str, str] = {
    "行动": "行动",
    "反应": "反应",
    "免费": "免费",
    "快速": "免费",
    "意志": "意志",
    "智力": "智力",
    "战力": "战力",
    "敏捷": "敏捷",
    "狂野": "狂野",
    "万能": "狂野",
    "旧印": "旧印",
    "自动失败": "自动失败",
    "骷髅": "骷髅",
    "异教徒": "异教徒",
    "石碑": "石碑",
    "古神": "古神",
    "祝福": "祝福",
    "诅咒": "诅咒",
    "寒霜": "寒霜",
    "鲜血": "鲜血",
    "每位调查员": "每位调查员",
    "守护者": "守护者",
    "探求者": "探求者",
    "流浪者": "流浪者",
    "潜修者": "潜修者",
    "求生者": "求生者",
    "唯一": "唯一",
    "密典": "密典",
    "法典": "密典",
    "典籍": "密典",
    "白日": "白日",
    "黑夜": "黑夜",
}
for _ch in ("a", "b", "c", "d", "e"):
    ICON_ZH_ALIASES[f"封印{_ch}"] = f"封印{_ch.upper()}"
    ICON_ZH_ALIASES[f"封印{_ch.upper()}"] = f"封印{_ch.upper()}"
for _i in range(26):
    _ch = chr(ord("a") + _i)
    ICON_ZH_ALIASES[f"符文{_ch}"] = f"符文{_ch.upper()}"
    ICON_ZH_ALIASES[f"符文{_ch.upper()}"] = f"符文{_ch.upper()}"

EN_ICON_TYPO_FIXES: dict[str, str] = {
    "aciton": "action",
    "atuo_fail": "auto_fail",
    "intellent": "intellect",
    "reation": "reaction",
    "rouge": "rogue",
    "per_inverstigator": "per_investigator",
    "per_invesetigator": "per_investigator",
}

DISALLOWED_HTML_TAG_RE = re.compile(
    r"</?(?:b|strong|i|em|u|cite|blockquote|center|p|span|div|hr|br|ul|ol|li|h[1-6]|table|tr|td|th|a|font|small|sub|sup|del|ins)\b[^>]*>",
    re.IGNORECASE,
)
KW_PLACEHOLDER_RE = re.compile(r"\{\{KW:([^|}]+)\|([^}]+)\}\}")
RULE_PLACEHOLDER_RE = re.compile(r"\{\{RULE:([^|}]+)(?:\|([^}]+))?\}\}")
DOUBLE_BRACKET_RE = re.compile(r"\[\[([^\[\]\n]+)\]\]")
SINGLE_BRACKET_RE = re.compile(r"(?<!\[)\[([^\[\]\n]{1,60})\](?!\])")

# Non-keyword preamble clauses commonly chained with keywords at the start of a line
EN_RESTRICTION_CLAUSE_RE = re.compile(
    r"^(?:"
    r".{1,45}\s+deck\s+only"
    r"|Campaign\s+Mode\s+only"
    r"|Standalone\s+Mode\s+only"
    r"|Multiplayer\s+only"
    r"|Purchase\s+only\s+at\s+deck\s+creation"
    r"|Limit\s+\d+\s+per\s+(?:deck|investigator|location|game|round|turn|phase|asset|enemy)"
    r"|Max\s+\d+\s+(?:committed\s+)?per\s+(?:skill\s+test|test|turn|round|phase|game|campaign)"
    r"|Play\s+only\s+[^.]{1,80}"
    r"|Cannot\s+be\s+discarded"
    r"|Attach\s+to\s+[^.]{1,60}"
    r")\s*\.?$",
    re.IGNORECASE,
)

ZH_RESTRICTION_CLAUSE_RE = re.compile(
    r"^(?:"
    r".{1,30}牌库专用"
    r"|(?:剧本|剧场|单人|多人游戏)模式?专用"
    r"|仅(?:当|在)构建牌库时购买"
    r"|(?:每套牌库|每位调查员|每个地点|每场游戏|每轮|每回合|每个阶段|每个支援|每个敌人)(?:仅限|最多)\s*[\d一二三四五六七八九十]+张?"
    r"|每次(?:技能)?检定最多投入\s*[\d一二三四五六七八九十]+张?"
    r"|(?:只能|只可)[^。]{1,50}打出"
    r"|不能被[丢丟][弃棄]"
    r"|附属到[^。]{1,40}"
    r")\s*[。.]?$"
)


def _wrap_md_span(inner: str, marker: str) -> str:
    """Wrap inner text in Markdown emphasis while keeping outer whitespace outside."""
    if not inner or not inner.strip():
        return inner
    lead_ws = inner[: len(inner) - len(inner.lstrip(" \t"))]
    trail_ws = inner[len(inner.rstrip(" \t")) :]
    core = inner.strip(" \t")
    if not re.search(r"[A-Za-z0-9\u4e00-\u9fff\[\]]", core):
        return inner
    if "\n" in core:
        lines = []
        for ln in core.split("\n"):
            if not ln.strip():
                lines.append("")
            else:
                l_lead = ln[: len(ln) - len(ln.lstrip(" \t"))]
                l_trail = ln[len(ln.rstrip(" \t")) :]
                lines.append(f"{l_lead}{marker}{ln.strip(' \t')}{marker}{l_trail}")
        return f"{lead_ws}" + "\n".join(lines) + f"{trail_ws}"
    return f"{lead_ws}{marker}{core}{marker}{trail_ws}"


def fix_english_icon_typos(text: str) -> str:
    """Normalize upstream ArkhamUI icon typos like [aciton] -> [action]."""
    if not text:
        return ""

    def _repl(m: re.Match[str]) -> str:
        raw = m.group(1)
        fixed = EN_ICON_TYPO_FIXES.get(raw.strip().lower())
        return f"[{fixed}]" if fixed else m.group(0)

    return SINGLE_BRACKET_RE.sub(_repl, text)


def clean_html_to_markdown(raw_text: str | None, *, en_plain: bool = False) -> str:
    """Convert raw card HTML + traits + icons into clean Markdown.

    - Converts ``[[Trait]]`` BEFORE single-bracket ``[icon]``.
    - Fixes ``[[free]]`` typo on card ``90009``.
    - Eliminates all raw HTML tags (including unclosed ``<i>`` tags).
    - If ``en_plain=True``, keeps English icons normalized (e.g. ``[action]``)
      for English ``<details>`` blocks while still converting HTML and traits.
    """
    if not raw_text:
        return ""
    text = str(raw_text).replace("\r\n", "\n").replace("\r", "\n")
    text = html_lib.unescape(text)

    # Fix rare double-bracket icon typo [[free]] -> [free]
    text = re.sub(r"\[\[(free|action|fast|reaction)\]\]", r"[\1]", text)

    # Convert line breaks & horizontal rules before inline/blockquote formatting
    text = re.sub(r"\s*<hr\s*/?>\s*", "\n\n---\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)

    # Convert <cite> and <u>
    text = re.sub(
        r"\s*<cite>(.*?)</cite>",
        lambda m: f"\n— *{m.group(1).strip()}*" if m.group(1).strip() else "",
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    text = re.sub(
        r"<u>(.*?)</u>",
        lambda m: _wrap_md_span(m.group(1), "*"),
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    text = re.sub(r"</?center\b[^>]*>", "", text, flags=re.IGNORECASE)

    # Convert <b>/<strong> and <i>/<em> (inner-first safe order)
    text = re.sub(
        r"<(i|em)>(.*?)</\1>",
        lambda m: _wrap_md_span(m.group(2), "*"),
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    text = re.sub(
        r"<(b|strong)>(.*?)</\1>",
        lambda m: _wrap_md_span(m.group(2), "**"),
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )

    # Convert <blockquote>...</blockquote> into Markdown > lines
    def _quote_repl(m: re.Match[str]) -> str:
        inner = m.group(1).strip()
        if not inner:
            return ""
        q_lines = []
        for ln in inner.split("\n"):
            s = ln.strip()
            q_lines.append(f"> {s}" if s else ">")
        return "\n\n" + "\n".join(q_lines) + "\n\n"

    text = re.sub(
        r"<blockquote>(.*?)</blockquote>",
        _quote_repl,
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )

    # Strip any leftover/unclosed HTML tags (e.g. unclosed <i>)
    text = DISALLOWED_HTML_TAG_RE.sub("", text)

    # Format [[Trait]] BEFORE single-bracket [icon]
    def _trait_repl(m: re.Match[str]) -> str:
        inner = m.group(1).strip()
        # Avoid double asterisks if HTML <i> was inside [[...]]
        inner_clean = inner.replace("*", "")
        return f"*{inner_clean}*" if inner_clean else ""

    text = DOUBLE_BRACKET_RE.sub(_trait_repl, text)

    # Normalize single-bracket [icon]
    def _icon_repl(m: re.Match[str]) -> str:
        token = m.group(1).strip()
        low = token.lower()
        if en_plain:
            fixed = EN_ICON_TYPO_FIXES.get(low)
            return f"[{fixed}]" if fixed else f"[{token}]"
        if low in ICON_EN_TO_ZH:
            return f"[{ICON_EN_TO_ZH[low]}]"
        if token in ICON_ZH_ALIASES:
            return f"[{ICON_ZH_ALIASES[token]}]"
        return f"[{token}]"

    text = SINGLE_BRACKET_RE.sub(_icon_repl, text)

    # Collapse excessive blank lines and clean trailing spaces
    lines = [ln.rstrip() for ln in text.split("\n")]
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def _strip_trail_punct(s: str) -> tuple[str, str]:
    """Split trailing period/colon punctuation from a bold or standalone token."""
    m = re.match(r"^(.*?)([。\.：:、；;！!？?]*)$", s)
    if not m:
        return s, ""
    return m.group(1), m.group(2)


def _normalize_token_icons(tok: str) -> str:
    """Normalize English icon placeholders inside spec bold tokens to ZH badge names."""
    return SINGLE_BRACKET_RE.sub(
        lambda m: f"[{ICON_EN_TO_ZH.get(m.group(1).strip().lower(), m.group(1).strip())}]",
        tok,
    )


def _norm_inline_pattern(pat: str) -> str:
    """Allow spec inline patterns using [per_investigator] to also match [每位调查员]."""
    return pat.replace(r"\[per_investigator\]", r"(?:\[per_investigator\]|\[每位调查员\])")


class KeywordAnnotator:
    """Spec-driven bilingual keyword & action/trigger designator annotator."""

    def __init__(self, spec: dict[str, Any]) -> None:
        self.spec = spec
        self.keywords: list[dict[str, Any]] = spec.get("keywords", [])
        self.by_slug: dict[str, dict[str, Any]] = {k["slug"]: k for k in self.keywords}

        # Build fast lookup tables strictly from spec detection rules
        self._bold_lookup_zh: dict[str, str] = {}
        self._bold_lookup_en: dict[str, str] = {}
        self._standalone_zh: list[tuple[str, dict[str, Any]]] = []
        self._standalone_en: list[tuple[str, dict[str, Any]]] = []
        self._inline_zh: list[tuple[re.Pattern[str], dict[str, Any]]] = []
        self._inline_en: list[tuple[re.Pattern[str], dict[str, Any]]] = []
        self._extract_zh: dict[str, list[str]] = {}
        self._extract_en: dict[str, list[str]] = {}

        for kw in self.keywords:
            slug = kw["slug"]
            det = kw.get("detection") or {}

            # Bold tokens strictly from det.zh_bold_tokens / det.en_bold_tokens
            for tok in det.get("zh_bold_tokens") or []:
                for cand in (tok.strip(), _normalize_token_icons(tok.strip())):
                    clean_tok = _strip_trail_punct(cand)[0]
                    if clean_tok and clean_tok not in self._bold_lookup_zh:
                        self._bold_lookup_zh[clean_tok] = slug
            for tok in det.get("en_bold_tokens") or []:
                for cand in (tok.strip(), _normalize_token_icons(tok.strip())):
                    clean_tok = _strip_trail_punct(cand)[0].lower()
                    if clean_tok and clean_tok not in self._bold_lookup_en:
                        self._bold_lookup_en[clean_tok] = slug

            # Standalone preamble terms STRICTLY from det.zh_standalone / det.en_standalone
            for term in sorted(set(det.get("zh_standalone") or []), key=len, reverse=True):
                t = term.strip()
                if t:
                    self._standalone_zh.append((t, kw))

            for term in sorted(set(det.get("en_standalone") or []), key=len, reverse=True):
                t = term.strip()
                if t:
                    self._standalone_en.append((t, kw))

            # Extraction terms used ONLY inside already-verified inline regex matches
            ex_zh = {t.strip() for t in (det.get("zh_standalone") or []) if t.strip()}
            ex_zh.update(t.strip() for t in (kw.get("aliases_zh") or []) if t.strip())
            if kw.get("name_zh", "").strip():
                ex_zh.add(kw["name_zh"].strip())
            self._extract_zh[slug] = sorted(ex_zh, key=len, reverse=True)

            ex_en = {t.strip() for t in (det.get("en_standalone") or []) if t.strip()}
            raw_en_name = (kw.get("name_en") or "").strip()
            for part in raw_en_name.split("/"):
                part = re.sub(r"\s*\([^)]*\)\s*", "", part).strip()
                part = re.sub(r"\s+X$", "", part).strip()
                if part:
                    ex_en.add(part)
            self._extract_en[slug] = sorted(ex_en, key=len, reverse=True)

            # Compiled inline regexes from spec
            for pat in det.get("zh_inline_patterns") or []:
                try:
                    self._inline_zh.append((re.compile(_norm_inline_pattern(pat)), kw))
                except re.error:
                    pass
            for pat in det.get("en_inline_patterns") or []:
                try:
                    self._inline_en.append(
                        (re.compile(_norm_inline_pattern(pat), re.IGNORECASE), kw)
                    )
                except re.error:
                    pass

        # Sort standalone matches longest-first so e.g. "研究完成" matches before "研究"
        self._standalone_zh.sort(key=lambda pair: (-len(pair[0]), pair[1]["slug"]))
        self._standalone_en.sort(key=lambda pair: (-len(pair[0]), pair[1]["slug"]))

    @classmethod
    def from_file(cls, spec_path: Path) -> "KeywordAnnotator":
        spec = json.loads(spec_path.read_text(encoding="utf-8-sig"))
        return cls(spec)

    def _is_eligible(self, kw: dict[str, Any], card_code: str) -> bool:
        det = kw.get("detection") or {}
        inc = det.get("prefix_filter") or []
        exc = det.get("exclude_prefix_filter") or []
        if inc and not any(card_code.startswith(p) for p in inc):
            return False
        if exc and any(card_code.startswith(p) for p in exc):
            return False
        return True

    def _resolve_bold_slug(
        self, token: str, *, is_english: bool, card_code: str
    ) -> str | None:
        base, _ = _strip_trail_punct(token.strip())
        if not base:
            return None
        # Handle parameterized victory / vengeance / blob in bold: e.g. "Vengeance 2" / "胜利X" / "软泥3"
        m_param = re.match(
            r"^(Victory|Vengeance|Blob|胜利|勝利|复仇|復仇|软泥|軟泥)\s*([0-9X]+)$",
            base,
            re.IGNORECASE,
        )
        if m_param:
            head_map = {
                "victory": "victory",
                "胜利": "victory",
                "勝利": "victory",
                "vengeance": "vengeance",
                "复仇": "vengeance",
                "復仇": "vengeance",
                "blob": "blob",
                "软泥": "blob",
                "軟泥": "blob",
            }
            slug = head_map.get(m_param.group(1).lower())
            if slug and slug in self.by_slug and self._is_eligible(self.by_slug[slug], card_code):
                return slug

        lookup = self._bold_lookup_en if is_english else self._bold_lookup_zh
        slug = lookup.get(base.lower() if is_english else base)
        if not slug:
            other = self._bold_lookup_zh if is_english else self._bold_lookup_en
            slug = other.get(base if not is_english else base.lower())
        if slug and self._is_eligible(self.by_slug[slug], card_code):
            return slug
        return None

    def _annotate_bold_designators(
        self, md_text: str, *, is_english: bool, card_code: str
    ) -> tuple[str, set[str]]:
        found: set[str] = set()

        def _format_day_night_expr(expr: str) -> str:
            m_d = re.match(
                r"^([\(（])(白日|黑夜|Day|Night)(\s*\[[^\]]+\])?([\)）])$",
                expr.strip(),
                re.IGNORECASE,
            )
            if m_d and "day-night" in self.by_slug:
                found.add("day-night")
                return f"{m_d.group(1)}{{{{KW:day-night|{m_d.group(2)}}}}}{m_d.group(3) or ''}{m_d.group(4)}"
            return f"{{{{KW:day-night|{expr}}}}}"

        def _bold_repl(m: re.Match[str]) -> str:
            inner = m.group(1)
            stripped = inner.strip()

            # Pattern 1: Day/Night prefix + Revelation / Forced / etc. e.g. "(白日[白日])显现"
            m_dn = re.match(
                r"^([\(（](?:白日|黑夜|Day|Night)(?:\s*\[[^\]]+\])?[\)）]\s*)(.+)$",
                stripped,
                re.IGNORECASE,
            )
            if m_dn:
                prefix, rest = m_dn.group(1), m_dn.group(2)
                base, punct = _strip_trail_punct(rest.strip())
                slug = self._resolve_bold_slug(base, is_english=is_english, card_code=card_code)
                if slug:
                    found.add(slug)
                    dn_hdr = _format_day_night_expr(prefix) if "day-night" in self.by_slug else f"**{prefix.strip()}**"
                    return f"{dn_hdr} {{{{KW:{slug}|{base}}}}}{punct}"

            # Pattern 2: Dual designator like "攻击/躲避" or "Fight/Evade."
            if "/" in stripped and len(stripped) <= 24:
                body, punct = _strip_trail_punct(stripped)
                parts = [p.strip() for p in body.split("/")]
                if len(parts) == 2:
                    s1 = self._resolve_bold_slug(parts[0], is_english=is_english, card_code=card_code)
                    s2 = self._resolve_bold_slug(parts[1], is_english=is_english, card_code=card_code)
                    if s1 and s2:
                        found.update((s1, s2))
                        return f"{{{{KW:{s1}|{parts[0]}}}}}/{{{{KW:{s2}|{parts[1]}}}}}{punct}"

            # Pattern 3: Single designator, optionally followed by " ([icon])"
            m_paren = re.match(r"^([^()（）]+?)(\s*[\(（]\[[^\]]+\][\)）][。.]?)$", stripped)
            if m_paren:
                head, tail = m_paren.group(1).strip(), m_paren.group(2)
                base, punct = _strip_trail_punct(head)
                slug = self._resolve_bold_slug(base, is_english=is_english, card_code=card_code)
                if slug:
                    found.add(slug)
                    return f"{{{{KW:{slug}|{base}}}}}{punct}{tail}"

            col_prefix = ""
            m_col = re.match(r"^([:：]\s*)(.+)$", stripped)
            candidate = stripped
            if m_col:
                col_prefix = m_col.group(1)
                candidate = m_col.group(2).strip()

            base, punct = _strip_trail_punct(candidate)
            slug = self._resolve_bold_slug(base, is_english=is_english, card_code=card_code)
            if slug:
                found.add(slug)
                if slug == "day-night":
                    return f"{col_prefix}{_format_day_night_expr(base)}{punct}"
                return f"{col_prefix}{{{{KW:{slug}|{base}}}}}{punct}"

            return m.group(0)

        out = re.sub(r"\*\*([^\*\n]+)\*\*", _bold_repl, md_text)
        return out, found

    def _split_clauses_respecting_parens(self, line: str) -> list[tuple[str, str]]:
        """Split a line into (clause, separator) pairs at '.' / '。' outside parens."""
        clauses: list[tuple[str, str]] = []
        depth = 0
        start = 0
        i = 0
        n = len(line)
        while i < n:
            ch = line[i]
            if ch in "(（[":
                depth += 1
            elif ch in ")）]" and depth > 0:
                depth -= 1
            elif depth == 0 and ch in ".。":
                # Don't split decimal numbers or card names like .45 / .41
                prev_ch = line[i - 1] if i > 0 else ""
                next_ch = line[i + 1] if i + 1 < n else ""
                if ch == "." and (next_ch.isdigit() or prev_ch == "."):
                    i += 1
                    continue
                clauses.append((line[start:i], ch))
                start = i + 1
            i += 1
        if start < n:
            clauses.append((line[start:], ""))
        return clauses

    def _match_preamble_clause(
        self, clause: str, *, is_english: bool, card_code: str
    ) -> tuple[str, str] | None:
        """If ``clause`` is a standalone/parameterized keyword clause, return (replaced, slug)."""
        lead_ws = clause[: len(clause) - len(clause.lstrip(" \t"))]
        core = clause.strip()
        if not core:
            return None

        # Allow optional italic FAQ tag prefix e.g. "*(FAQ v2.0)*使用(3充能)"
        faq_prefix = ""
        m_faq = re.match(r"^(\*\([^)]+\)\*\s*)(.+)$", core)
        if m_faq:
            faq_prefix = m_faq.group(1)
            core = m_faq.group(2).strip()

        # Allow optional Day/Night prefix inside any preamble clause e.g. "({{KW:day-night|黑夜}}[黑夜])反击"
        dn_prefix = ""
        m_dn = re.match(
            r"^((?:\*\*[\(（](?:白日|黑夜|Day|Night)(?:\s*\[[^\]]+\])?[\)）]\*\*|[\(（]\{\{KW:day-night\|[^}]+\}\}(?:\s*\[[^\]]+\])?[\)）])\s*)(.+)$",
            core,
            re.IGNORECASE,
        )
        if m_dn:
            dn_prefix = m_dn.group(1)
            core = m_dn.group(2).strip()

        # Check already-marked {{KW:...}} (from bold pass e.g. {{KW:prey|Prey}})
        if core.startswith("{{KW:"):
            m_kw = re.match(r"^\{\{KW:([^|}]+)\|[^}]+\}\}(.*)$", core)
            if m_kw and len(m_kw.group(2).strip()) <= 20:
                return clause, m_kw.group(1)
            return None

        terms = self._standalone_en if is_english else self._standalone_zh
        for term, kw in terms:
            if not self._is_eligible(kw, card_code):
                continue
            slug = kw["slug"]
            det = kw.get("detection") or {}
            param = bool(det.get("parameterized"))

            if is_english:
                # Exact match or parameterized match at start of clause
                if re.fullmatch(re.escape(term), core, re.IGNORECASE):
                    return f"{lead_ws}{faq_prefix}{dn_prefix}{{{{KW:{slug}|{core}}}}}", slug
                if param:
                    # e.g. "Uses (3 charges)", "Concealed 1 [每位调查员]", "Bonded (Miss Doyle)", "Victory 1"
                    m_p = re.match(
                        rf"^({re.escape(term)})(\s*(?:\([^\)]*\)|(?:[0-9X]+|\?)?(?:\s*\[[^\]]+\])?))(\s*(?:\*\([^)]+\)\*)?)$",
                        core,
                        re.IGNORECASE,
                    )
                    if m_p and (m_p.group(2).strip() or m_p.group(3).strip()):
                        head = m_p.group(1)
                        tail = m_p.group(2) + m_p.group(3)
                        return f"{lead_ws}{faq_prefix}{dn_prefix}{{{{KW:{slug}|{head}}}}}{tail}", slug
            else:
                if core == term:
                    return f"{lead_ws}{faq_prefix}{dn_prefix}{{{{KW:{slug}|{core}}}}}", slug
                if param:
                    m_p = re.match(
                        rf"^({re.escape(term)})(\s*(?:[\(（][^\)）]*[\)）]|(?:[0-9X]+|\?)?(?:\s*\[[^\]]+\])?))(\s*(?:\*\([^)]+\)\*)?)$",
                        core,
                    )
                    if m_p and (m_p.group(2).strip() or m_p.group(3).strip()):
                        head = m_p.group(1)
                        tail = m_p.group(2) + m_p.group(3)
                        return f"{lead_ws}{faq_prefix}{dn_prefix}{{{{KW:{slug}|{head}}}}}{tail}", slug
                # Also allow trailing *(FAQ ...)* on non-param ZH clause e.g. "研究完成。*(FAQ v2.0)*"
                m_f = re.match(rf"^({re.escape(term)})(\s*\*\([^)]+\)\*)$", core)
                if m_f:
                    return f"{lead_ws}{faq_prefix}{dn_prefix}{{{{KW:{slug}|{m_f.group(1)}}}}}{m_f.group(2)}", slug

        return None

    def _annotate_preambles(
        self, md_text: str, *, is_english: bool, card_code: str
    ) -> tuple[str, set[str]]:
        found: set[str] = set()
        out_lines: list[str] = []
        restr_re = EN_RESTRICTION_CLAUSE_RE if is_english else ZH_RESTRICTION_CLAUSE_RE

        for line in md_text.split("\n"):
            stripped = line.lstrip()
            if not stripped or stripped.startswith((">", "---", "- ", "* ")):
                out_lines.append(line)
                continue

            prefix = ""
            body = line

            clauses = self._split_clauses_respecting_parens(body)
            rebuilt: list[str] = []
            in_preamble = True
            for clause, sep in clauses:
                if not in_preamble:
                    rebuilt.append(clause + sep)
                    continue

                core = clause.strip()
                if not core:
                    rebuilt.append(clause + sep)
                    continue

                matched = self._match_preamble_clause(
                    clause, is_english=is_english, card_code=card_code
                )
                if matched:
                    new_clause, slug = matched
                    found.add(slug)
                    rebuilt.append(new_clause + sep)
                    continue

                # Keep scanning preamble across deck/play restriction sentences
                core_no_faq = re.sub(r"^\*\([^)]+\)\*\s*", "", core)
                if restr_re.match(core_no_faq):
                    rebuilt.append(clause + sep)
                    continue

                in_preamble = False
                rebuilt.append(clause + sep)

            out_lines.append(prefix + "".join(rebuilt))

        return "\n".join(out_lines), found

    def _annotate_explicit_inline(
        self,
        md_text: str,
        *,
        is_english: bool,
        card_code: str,
        card: dict[str, Any],
    ) -> tuple[str, set[str]]:
        """Safely mark explicit keyword references outside protected spans."""
        found: set[str] = set()

        # Protect {{KW:...}}, *traits*, `[...]`/`[...]` tokens so card names & traits are untouched
        protected: list[str] = []

        def _mask(text: str, pat: re.Pattern[str]) -> str:
            def _save(m: re.Match[str]) -> str:
                idx = len(protected)
                protected.append(m.group(0))
                return f"\x00P{idx}P\x00"

            return pat.sub(_save, text)

        masked = _mask(md_text, KW_PLACEHOLDER_RE)
        masked = _mask(masked, re.compile(r"\*[^*\n]+\*"))
        masked = _mask(masked, re.compile(r"`[^`\n]+`"))
        masked = _mask(masked, SINGLE_BRACKET_RE)

        def _mark_slug(slug: str, display: str) -> str:
            kw = self.by_slug.get(slug)
            if not kw or not self._is_eligible(kw, card_code):
                return display
            found.add(slug)
            return f"{{{{KW:{slug}|{display}}}}}"

        def _mask_kw_spans(text: str) -> str:
            return _mask(text, KW_PLACEHOLDER_RE)

        def _wrap_kw_in_match(span: str, slug: str, *, is_en: bool) -> str:
            terms = self._extract_en.get(slug, []) if is_en else self._extract_zh.get(slug, [])
            for term in terms:
                if is_en:
                    if re.fullmatch(r"[A-Za-z0-9' -]+", term):
                        pat_t = re.compile(rf"\b({re.escape(term)}(?:s|ed|ing)?)\b", re.IGNORECASE)
                    else:
                        pat_t = re.compile(re.escape(term), re.IGNORECASE)
                else:
                    pat_t = re.compile(re.escape(term))
                m_t = pat_t.search(span)
                if m_t:
                    s0, e0 = m_t.span()
                    return span[:s0] + _mark_slug(slug, span[s0:e0]) + span[e0:]
            return _mark_slug(slug, span)

        # Keywords safe for bare "gains X" / "loses X" / "获得X" / "失去X" matching
        grantable_slugs = {
            "hunter", "retaliate", "aloof", "alert", "massive", "fast", "peril",
            "surge", "elusive", "patrol", "relentless", "doomed", "warring",
            "hidden", "veiled", "concealed", "swarming", "permanent", "exceptional",
            "myriad", "predator", "haunted",
        }

        if not is_english:
            # 1) Explicit "X关键词" / "获得X" / "失去X" references strictly from det.zh_standalone
            kw_words_zh: dict[str, str] = {}
            grant_words_zh: dict[str, str] = {}
            for kw in self.keywords:
                det = kw.get("detection") or {}
                if det.get("kind") != "keyword" or not self._is_eligible(kw, card_code):
                    continue
                for alias in det.get("zh_standalone") or []:
                    alias = alias.strip()
                    if alias and len(alias) >= 2:
                        kw_words_zh[alias] = kw["slug"]
                        if kw["slug"] in grantable_slugs:
                            grant_words_zh[alias] = kw["slug"]

            if kw_words_zh:
                alt = "|".join(sorted((re.escape(w) for w in kw_words_zh), key=len, reverse=True))
                masked = re.sub(
                    rf"({alt})([0-9X]*关键词)",
                    lambda m: _mark_slug(kw_words_zh[m.group(1)], m.group(1)) + m.group(2),
                    masked,
                )
                masked = _mask_kw_spans(masked)
            if grant_words_zh:
                g_alt = "|".join(sorted((re.escape(w) for w in grant_words_zh), key=len, reverse=True))
                masked = re.sub(
                    rf"(获得|失去)((?:{g_alt})(?:(?:和|与|、|及|或)(?:{g_alt}))*)",
                    lambda m: m.group(1)
                    + re.sub(
                        rf"({g_alt})",
                        lambda sm: _mark_slug(grant_words_zh[sm.group(1)], sm.group(1)),
                        m.group(2),
                    ),
                    masked,
                )
                masked = _mask_kw_spans(masked)

            # 2) Standalone Victory X / Vengeance X at line start or trailing
            if "victory" in self.by_slug:
                masked = re.sub(
                    r"(?:(?<=^)|(?<=\n)|(?<=。))(胜利|勝利)(\s*[0-9X]+)(?=[。.\s]|$)",
                    lambda m: _mark_slug("victory", m.group(1)) + m.group(2),
                    masked,
                )
                masked = _mask_kw_spans(masked)
            if "vengeance" in self.by_slug:
                masked = re.sub(
                    r"(?:(?<=^)|(?<=\n)|(?<=。))(复仇|復仇)(\s*[0-9X]+)(?=[。.\s]|$)",
                    lambda m: _mark_slug("vengeance", m.group(1)) + m.group(2),
                    masked,
                )
                masked = _mask_kw_spans(masked)

            # 3) Spec zh_inline_patterns (excluding all masked spans)
            for pat, kw in self._inline_zh:
                if not self._is_eligible(kw, card_code):
                    continue
                slug = kw["slug"]
                parts = re.split(r"(\x00P\d+P\x00)", masked)
                changed = False
                new_parts = []
                for part in parts:
                    if part.startswith("\x00P"):
                        new_parts.append(part)
                    else:
                        subbed, cnt = pat.subn(
                            lambda m, _s=slug: _wrap_kw_in_match(m.group(0), _s, is_en=False),
                            part,
                        )
                        if cnt:
                            changed = True
                        new_parts.append(subbed)
                masked = "".join(new_parts)
                if changed:
                    masked = _mask_kw_spans(masked)

            # 4) Fallback for exile:True cards whose exile text wasn't matched above
            if card.get("exile") and "exile" in self.by_slug and "exile" not in found:
                parts = re.split(r"(\x00P\d+P\x00)", masked)
                masked = "".join(
                    part
                    if part.startswith("\x00P")
                    else re.sub(
                        r"(?<![-A-Za-z])(放逐)(?![-A-Za-z])",
                        lambda m: _mark_slug("exile", m.group(1)),
                        part,
                        count=2,
                    )
                    for part in parts
                )
        else:
            kw_words_en: dict[str, str] = {}
            grant_words_en: dict[str, str] = {}
            for kw in self.keywords:
                det = kw.get("detection") or {}
                if det.get("kind") != "keyword" or not self._is_eligible(kw, card_code):
                    continue
                for alias in det.get("en_standalone") or []:
                    alias = alias.strip()
                    if alias:
                        kw_words_en[alias.lower()] = kw["slug"]
                        if kw["slug"] in grantable_slugs:
                            grant_words_en[alias.lower()] = kw["slug"]

            if kw_words_en:
                alt = "|".join(sorted((re.escape(w) for w in kw_words_en), key=len, reverse=True))
                masked = re.sub(
                    rf"\b({alt})\b(?=\s+(?:X\s+)?keyword\b)",
                    lambda m: _mark_slug(kw_words_en[m.group(1).lower()], m.group(1)),
                    masked,
                    flags=re.IGNORECASE,
                )
                masked = _mask_kw_spans(masked)
            if grant_words_en:
                g_alt = "|".join(sorted((re.escape(w) for w in grant_words_en), key=len, reverse=True))
                masked = re.sub(
                    rf"\b(gains?|loses?)\s+(the\s+)?((?:{g_alt})(?:\s+and\s+(?:{g_alt}))*)\b",
                    lambda m: f"{m.group(1)} {m.group(2) or ''}"
                    + re.sub(
                        rf"\b({g_alt})\b",
                        lambda sm: _mark_slug(grant_words_en[sm.group(1).lower()], sm.group(1)),
                        m.group(3),
                        flags=re.IGNORECASE,
                    ),
                    masked,
                    flags=re.IGNORECASE,
                )
                masked = _mask_kw_spans(masked)

            for pat, kw in self._inline_en:
                if not self._is_eligible(kw, card_code):
                    continue
                slug = kw["slug"]
                parts = re.split(r"(\x00P\d+P\x00)", masked)
                changed = False
                new_parts = []
                for part in parts:
                    if part.startswith("\x00P"):
                        new_parts.append(part)
                    else:
                        subbed, cnt = pat.subn(
                            lambda m, _s=slug: _wrap_kw_in_match(m.group(0), _s, is_en=True),
                            part,
                        )
                        if cnt:
                            changed = True
                        new_parts.append(subbed)
                masked = "".join(new_parts)
                if changed:
                    masked = _mask_kw_spans(masked)

            if card.get("exile") and "exile" in self.by_slug and "exile" not in found:
                parts = re.split(r"(\x00P\d+P\x00)", masked)
                masked = "".join(
                    part
                    if part.startswith("\x00P")
                    else re.sub(
                        r"(?<!-)\b(Exile|exile)\b(?!-)",
                        lambda m: _mark_slug("exile", m.group(1)),
                        part,
                        count=2,
                    )
                    for part in parts
                )

        # Unmask protected spans
        for _ in range(2):
            masked = re.sub(r"\x00P(\d+)P\x00", lambda m: protected[int(m.group(1))], masked)

        return masked, found

    def annotate_text(
        self,
        raw_text: str | None,
        *,
        is_english: bool,
        card_code: str,
        card: dict[str, Any],
    ) -> tuple[str, set[str]]:
        """Convert raw HTML text to Markdown and embed ``{{KW:slug|display}}`` tokens."""
        if not raw_text:
            return "", set()
        md = clean_html_to_markdown(raw_text, en_plain=False)
        found: set[str] = set()

        md, b_kws = self._annotate_bold_designators(md, is_english=is_english, card_code=card_code)
        found.update(b_kws)

        md, p_kws = self._annotate_preambles(md, is_english=is_english, card_code=card_code)
        found.update(p_kws)

        md, i_kws = self._annotate_explicit_inline(
            md, is_english=is_english, card_code=card_code, card=card
        )
        found.update(i_kws)

        return md, found

    def process_card(self, card: dict[str, Any]) -> dict[str, Any]:
        """Run bilingual cross-verified keyword detection & markup on a card."""
        code = str(card.get("code", ""))
        all_kws: set[str] = set()

        # 1. Card metadata flags from spec + canonical ArkhamDB booleans
        for kw in self.keywords:
            if not self._is_eligible(kw, code):
                continue
            det = kw.get("detection") or {}
            for flag in det.get("card_flags") or []:
                val = card.get(flag)
                if flag in ("victory", "vengeance"):
                    if val is not None:
                        all_kws.add(kw["slug"])
                elif val:
                    all_kws.add(kw["slug"])

        # Fallback flag checks in case spec leaves card_flags sparse
        for flag, slug in (
            ("permanent", "permanent"),
            ("exceptional", "exceptional"),
            ("myriad", "myriad"),
            ("exile", "exile"),
            ("customization_options", "customizable"),
        ):
            if slug in self.by_slug and card.get(flag):
                all_kws.add(slug)
        if "victory" in self.by_slug and card.get("victory") is not None:
            all_kws.add("victory")
        if "vengeance" in self.by_slug and card.get("vengeance") is not None:
            all_kws.add("vengeance")

        # 2. Front text (ZH + EN cross-check; fallback to EN if ZH missing e.g. cob)
        zh_front = card.get("text")
        en_front = card.get("real_text")
        front_tpl, f_kws_primary = self.annotate_text(
            zh_front if zh_front else en_front,
            is_english=not bool(zh_front),
            card_code=code,
            card=card,
        )
        all_kws.update(f_kws_primary)
        if zh_front and en_front:
            _, f_kws_en = self.annotate_text(en_front, is_english=True, card_code=code, card=card)
            all_kws.update(f_kws_en)

        # 3. Back text (ZH + EN cross-check)
        zh_back = card.get("back_text")
        en_back = card.get("real_back_text")
        back_tpl, b_kws_primary = self.annotate_text(
            zh_back if zh_back else en_back,
            is_english=not bool(zh_back),
            card_code=code,
            card=card,
        )
        all_kws.update(b_kws_primary)
        if zh_back and en_back:
            _, b_kws_en = self.annotate_text(en_back, is_english=True, card_code=code, card=card)
            all_kws.update(b_kws_en)

        # 4. Customization text (ZH + EN cross-check)
        zh_cust = card.get("customization_text")
        en_cust = card.get("real_customization_text")
        cust_tpl, c_kws_primary = self.annotate_text(
            zh_cust if zh_cust else en_cust,
            is_english=not bool(zh_cust),
            card_code=code,
            card=card,
        )
        all_kws.update(c_kws_primary)
        if zh_cust and en_cust:
            _, c_kws_en = self.annotate_text(en_cust, is_english=True, card_code=code, card=card)
            all_kws.update(c_kws_en)

        # Preserve spec order for deterministic keyword lists
        ordered_all = [kw["slug"] for kw in self.keywords if kw["slug"] in all_kws]
        action_designators = [
            s
            for s in ordered_all
            if (self.by_slug[s].get("detection") or {}).get("kind") == "action"
            or self.by_slug[s].get("category") == "action"
        ]
        trigger_designators = [
            s
            for s in ordered_all
            if (self.by_slug[s].get("detection") or {}).get("kind") == "trigger"
            or self.by_slug[s].get("category") == "trigger"
        ]

        return {
            "text_md_tpl": front_tpl,
            "back_text_md_tpl": back_tpl,
            "customization_text_md_tpl": cust_tpl,
            "text_en_md": clean_html_to_markdown(en_front, en_plain=True),
            "back_text_en_md": clean_html_to_markdown(en_back, en_plain=True),
            "customization_text_en_md": clean_html_to_markdown(en_cust, en_plain=True),
            "text_is_fallback_en": bool(not zh_front and en_front),
            "keywords": ordered_all,
            "action_designators": action_designators,
            "trigger_designators": trigger_designators,
        }


_MD_URL_TAIL_RE = re.compile(
    r"^\((?:https?://|\.{0,2}/|#|[^\s()]*\.(?:md|html)(?:#[^\s()]*)?\))"
)


def format_doc_icons(md_text: str) -> str:
    """Wrap known ``[icon]`` badges in backticks and convert non-icon ``[Ref]`` to ``「Ref」``."""
    if not md_text:
        return ""

    # Skip code spans so we don't double-backtick
    parts = re.split(r"(`[^`\n]*`)", md_text)
    out: list[str] = []
    icon_pat = re.compile(r"(?<!\[)\[([^\[\]\n]{1,60})\](?!\])")
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            out.append(part)
            continue

        def _repl(m: re.Match[str]) -> str:
            tok = m.group(1).strip()
            low = tok.lower()
            canonical = (
                ICON_EN_TO_ZH.get(low)
                or ICON_ZH_ALIASES.get(tok)
                or (tok if tok in KNOWN_ZH_ICONS else None)
            )
            after = part[m.end() :]
            if after.startswith("("):
                # Known icon followed by "(3)" or "(如果...)" MUST still become `[icon]`!
                if canonical and not _MD_URL_TAIL_RE.match(after):
                    return f"`[{canonical}]`"
                return m.group(0)
            if canonical:
                return f"`[{canonical}]`"
            return f"「{tok}」"

        out.append(icon_pat.sub(_repl, part))
    return "".join(out)


def format_en_doc_icons(md_text: str) -> str:
    """Wrap English ``[icon]`` tags in backticks when followed by ``(`` so Markdown won't parse links."""
    if not md_text:
        return ""

    parts = re.split(r"(`[^`\n]*`)", md_text)
    out: list[str] = []
    icon_pat = re.compile(r"(?<!\[)\[([^\[\]\n]{1,60})\](?!\])")
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            out.append(part)
            continue

        def _repl(m: re.Match[str]) -> str:
            tok = m.group(1).strip()
            low = tok.lower()
            after = part[m.end() :]
            if after.startswith("(") and not _MD_URL_TAIL_RE.match(after):
                if low in ICON_EN_TO_ZH or tok in ICON_ZH_ALIASES or tok in KNOWN_ZH_ICONS:
                    return f"`[{tok}]`"
                return f"\\[{tok}\\]"
            return m.group(0)

        out.append(icon_pat.sub(_repl, part))
    return "".join(out)


def render_keyword_links(
    template: str,
    source_md_path: Path,
    docs_dir: Path,
    *,
    format_icons: bool = True,
) -> str:
    """Resolve ``{{KW:slug|display}}`` placeholders to relative Markdown links."""
    if not template:
        return ""
    kw_dir = docs_dir / "keywords"

    def _kw_repl(m: re.Match[str]) -> str:
        slug = m.group(1).strip()
        display = m.group(2).strip()
        target_path = kw_dir / f"{slug}.md"
        rel = os.path.relpath(target_path, source_md_path.parent).replace("\\", "/")
        return f"[**{display}**]({rel})"

    rendered = KW_PLACEHOLDER_RE.sub(_kw_repl, template)
    if format_icons:
        rendered = format_doc_icons(rendered)
    return rendered


def render_rule_and_keyword_links(
    template: str,
    source_md_path: Path,
    docs_dir: Path,
    rule_targets: dict[str, Path],
    rule_anchors: dict[str, str],
    *,
    format_icons: bool = True,
) -> str:
    """Resolve both ``{{RULE:id|label}}`` and ``{{KW:slug|display}}`` for rule docs."""
    if not template:
        return ""

    # Upstream broken anchor aliases -> canonical IDs
    alias_ids = {
        "Evade": "Evade_Action",
        "Per Investigator": "Per_Investigator",
        "Per_Investigator": "Per_Investigator",
    }

    def _rule_repl(m: re.Match[str]) -> str:
        raw_id = m.group(1).strip()
        label = (m.group(2) or raw_id).strip()
        rid = alias_ids.get(raw_id, raw_id)
        if rid not in rule_targets:
            # Case-insensitive fallback
            low = rid.lower()
            for cand in rule_targets:
                if cand.lower() == low:
                    rid = cand
                    break
        target_file = rule_targets.get(rid)
        if not target_file:
            return f"**{label}**"
        rel = os.path.relpath(target_file, source_md_path.parent).replace("\\", "/")
        anchor = rule_anchors.get(rid, "")
        if target_file.resolve() == source_md_path.resolve() and anchor:
            return f"[{label}](#{anchor})"
        return f"[{label}]({rel}#{anchor})" if anchor else f"[{label}]({rel})"

    rendered = RULE_PLACEHOLDER_RE.sub(_rule_repl, template)
    # Card references ({{CARD:code|name}}, used in Arkham Grimoire text) read as the card name here.
    rendered = re.sub(r"\{\{CARD:[0-9a-z]+\|([^}]*)\}\}", r"“\1”", rendered)
    rendered = render_keyword_links(
        rendered, source_md_path, docs_dir, format_icons=format_icons
    )
    return rendered


def strip_placeholders_plain(template: str) -> str:
    """Strip ``{{KW:...}}`` and ``{{RULE:...}}`` to plain readable text."""
    if not template:
        return ""
    out = KW_PLACEHOLDER_RE.sub(r"\2", template)
    out = RULE_PLACEHOLDER_RE.sub(lambda m: (m.group(2) or m.group(1)).strip(), out)
    return out

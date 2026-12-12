# ArkhamLibrary Independent Verification Report

> **Scope note**: this is the record of the full local verification run on 2026-12-05, on a machine with the read-only game client (`ArkhamUI-New-win64`) and the unpacked art pack. On a plain git clone, gates that need those resources report `SKIP`; run `python -X utf8 tools/verify_library.py --strict` on a fully provisioned machine to reproduce the result below. The web front-end, `server.ts` and the Android shell were added after this report.

- **Verification Script**: `tools/verify_library.py`
- **Command Verified**:
  `python -X utf8 E:\AI\ArkhamOnline\ArkhamLibrary\tools\verify_library.py && node --check E:\AI\ArkhamOnline\ArkhamLibrary\web\app.js`
- **Overall Result**: **PASS — 8/8 Hard Gates Passed (exit 0, 33.9s) + Live Browser QA Passed (5/5 Suites, 0 Console/Network Errors)**

---

## Gate Summary

| Gate | Name | Status | Key Verified Metrics |
| --- | --- | --- | --- |
| Gate 1 | Card Completeness & Purity | **PASS** | `6,047` base cards (`1,983` player + `4,064` encounter), `559` taboo entries (`10` versions), `0` homebrew, client data matches the build |
| Gate 2 | Markdown Link & Anchor Integrity | **PASS** | `865` Markdown files, `36,897` relative links, `9,162` Markdown image links, `0` broken links/anchors/images, `0` unresolved `{{KW:...}}` / `{{RULE:...}}` |
| Gate 3 | Markdown Cleanliness | **PASS** | `587` card/investigator pages & `864` total `docs/` pages, `0` uncleaned HTML tags, `0` source icon typos |
| Gate 4 | Keyword Markup Precision & Recall Audit | **PASS** | All `6,047` cards + sentinels verified (`kw_recall_misses=0`, `action_fp=0`, narrative-attack sample=`66` with `0` FP) |
| Gate 5 | Rules Reference Completeness | **PASS** | `285` rule entries (`100%` of `arkhamdb_rules_parsed.json`), `0` empty/stub translations, `204` files in `docs/rules/` |
| Gate 6 | SQLite & CLI End-to-End Tests | **PASS** | SQLite counts + FTS5 tables verified; `20` CLI text/JSON subprocess invocations passed |
| Gate 7 | Web Bundle & Syntax Verification | **PASS** | `node --check web/app.js` PASS; `web/data-bundle.js` (`7.56 MB`, `6,047` cards with `6,047` front + `2,344` back art paths, `61` keywords, `285` rules, `559` taboo, `missing_fields=0`) |
| Gate 8 | Official Card Images & Purity | **PASS** | `8,341` unique official art files verified (`6,047/6,047` front WebPs, `2,344` back refs, `107` portraits, `87` wide PNGs), `0` orphans, `0` homebrew, valid image headers |

---

## Detailed Gate Verification

### Gate 1 — Card Completeness & Purity
- Verified `data/cards/player/*.jsonl` (`1,983` cards) and `data/cards/encounter/*.jsonl` (`4,064` cards) total exactly **`6,047`** unique official base cards matching `ArkhamUI-New-win64/game/assets/build-data/cards-zh-cn.json` (`taboo_set_id is None`), with **0 duplicates**, **0 missing codes**, and **0 overlap** between partitions.
- Verified `data/taboo.json` contains exactly **`559`** taboo entries across all **`10`** official versions (`1.5`, `1.6`, `1.8`, `1.9`, `2.0`, `2.1`, `2.2`, `2.3`, `2.4`, `2.5`).
- Verified **0 homebrew cards** (`homebrew-cards.json` codes, `:`, `zdm_`, `c:` prefixes absent across cards and taboo entries).
- Compares the SHA-256 of the client files the build read (`cards-zh-cn.json`, `metadata-zh-cn.json`, `campaigns-catalog.json`) with the fingerprints recorded in `data/manifest.json`. (Earlier versions compared file times against `sources/card_signals.json`, which failed whenever the client updated itself and passed on any fresh clone without checking anything.)

### Gate 2 — Markdown Link & Anchor Integrity
- Scanned **`865`** `.md` files (`README.md` + `docs/**/*.md`) and validated **`36,897`** relative Markdown links, `#anchor` targets, and **`9,162`** Markdown image links (`![...](...)`).
- Verified **0 broken file/image links**, **0 missing `<a id="...">` or heading anchors**, and **0 unresolved** `{{KW:...}}` / `{{RULE:...}}` placeholders.

### Gate 3 — Markdown Cleanliness
- Inspected **`587`** card and investigator Markdown pages (`docs/cards/**`, `docs/investigators/**`) and **`864`** total pages under `docs/**`.
- Verified **0 uncleaned HTML tags** outside allowed `<details>`, `<summary>`, and `<a id="...">` markers.
- Verified **0 unfixed source icon typos** (`[aciton]`, `[atuo_fail]`, `[intellent]`, `[reation]`, `[rouge]`, `[per_inverstigator]`, `[per_invesetigator]`) anywhere under `docs/**`.

### Gate 4 — Keyword Markup Precision & Recall Audit
- Verified `data/campaigns.json` contains **0 fan/homebrew campaigns** and every card references only valid slugs from the **`61`** official entries in `data/keywords.json`.
- **Sentinel Cards & Sets**:
  - `01016` (.45自动手枪): `uses` + `fight` detected and linked (`uses.md`, `fight.md`).
  - `01023` (闪躲): `fast` detected and linked (`fast.md`).
  - `04031` (保护咒语): `seal` + `forced` detected and linked (`seal.md`, `forced.md`).
  - Hidden / Veiled / Concealed non-conflation: `hidden=43` (`03` Carcosa=`10`, `06` Dream-Eaters=`18`), `veiled=24` (all prefix `06`), `concealed=45` (`0` prefix `06`), **0 overlap**.
  - `elusive=37` (full EN `Elusive.` recall).
  - `relentless=12`: includes all 8 printed `tdcc` enemies (`11573`, `11671`, `11674b`, `11686`, `11725`, `11726`, `11727`, `11744`) plus `tdcc` cards explicitly containing `relentless`; excludes trap cards `60180` (*Indomitable*), `60109` (*Relentless* asset), and `01179`.
  - Exact deckbuilding/flag counts: `customizable=16`, `bonded=31`, `permanent=99`, `exceptional=28`, `myriad=25`, `exile=16` (trap cards `09034`, `09122`, `11027` *Council-in-Exile* excluded).
  - Season 2 sentinels: `12181` (`core_2026`) has `reward` + `permanent` and links `reward.md`; `13024` (`cob`) has `predator` + `elusive` + `patrol`, `text_is_fallback_en=True`, and renders EN fallback text with Markdown links including `predator.md`.
- **Full-Corpus Precision & Recall**:
  - `kw_recall_misses=0`, `action_recall_misses=0`, `action_fp=0`.
  - Audited **`66`** cards containing narrative `"an enemy attacks you"` / `"attacks you"` phrasing without a bold `<b>Fight</b>` designator: **0** false-positive `fight` action designators or `fight.md` links.

### Gate 5 — Rules Reference Completeness
- Verified `data/rules_reference.json` matches **`285`** of **`285`** entries (`285` `(order, id)` pairs / `285` unique slugs) from `sources/arkhamdb_rules_parsed.json`.
- Verified **0 empty** `title_zh` or `body_md_zh` fields and **0 English-only stubs** via CJK character-ratio auditing.
- Verified **`204`** Markdown files generated under `docs/rules/` (including `docs/rules/README.md`).

### Gate 6 — SQLite & CLI End-to-End Tests
- Verified `data/arkham_library.sqlite`: `cards=6,047`, `player_cards=1,983`, `encounter_cards=4,064`, `core_investigators=79`, `rules=285`, `keywords=61`, `taboo_sets=10`, `taboo_entries=559`, `cycles=19`, `packs=114`, `encounter_sets=387`, `0` homebrew rows, and active FTS5 search (`cards_fts`, `keywords_fts`, `rules_fts`).
- Executed **`20`** real subprocess invocations of `tools/arkham_cli.py` (human-readable + `--format json` valid JSON parsing):
  - `stats`
  - `card 01016`, `card 01001`, `card 12181`
  - `cards --keyword hunter` (verified encounter cards hidden by default with `hidden_encounter_count > 0`)
  - `cards --keyword hunter --spoilers` (verified encounter cards included)
  - `keyword 隐匿` (verified disambiguation across `hidden`, `veiled`, `concealed`), `keyword 封印` (`seal`)
  - `rule 借机攻击` (`Attack_of_Opportunity`)
  - `taboo 2.5`

### Gate 7 — Web Bundle & Syntax Verification
- Verified presence and non-empty sizes of `web/index.html`, `web/styles.css`, `web/app.js`, and `web/data-bundle.js` (`7.56 MB`).
- `node --check web/app.js` passed (exit `0`).
- Loaded `web/data-bundle.js` in an isolated Node `vm` sandbox and verified `window.ARKHAM_DATA`: `6,047` cards (`6,047` with `img`, `2,344` with `img_b`), `61` keywords, `285` rules, `10` taboo versions, `559` taboo entries, `0` homebrew cards, and `missing_fields=0`.

### Gate 8 — Official Card Images & Purity
- Verified `data/card_images.json` maps all **`6,047`** official base cards (**100.0%** front coverage: `5,147` from `game/artstore` official cards + `900` extracted from `诡镇奇谈.pck` Godot `.ctex`), plus **`2,344`** back card art mappings (`1,653` artstore + `340` `.pck` + `351` `back_link_id` card links), **`107`** investigator portraits (`+ 107` portrait backs), and **`87`** wide investigator banners (`assets/portraits-wide/`).
- Audited all **`8,341`** unique image files under `assets/` against magic bytes (`RIFF....WEBP`, `\x89PNG`) and JSONL / SQLite references: **`0` corrupt/missing headers**, **`0` orphan files**, **`0` homebrew files**.
- Verified HTTP serving via `tools/serve.py` returns HTTP `200` with `Content-Type: image/webp`.
- Executed Live Browser QA across all 5 suites (Grid thumbnails, Gallery Wall + inline front/back flip, Card Detail Modal split view + front/back/pair toggle + `#art-lightbox` zoom + keyword drawer, Investigator wide banners, Taboo thumbnails, and Spoiler-enabled Encounter `01111` 书房 double-sided art): **0 console errors**, **0 broken/failed HTTP requests** across all checked views.

---

## Defects Found & Resolved During Independent QA
1. `tools/markdown_markup.py` L358-368 (`#52`): `KeywordAnnotator.__init__` mixed `aliases_zh`/`name_zh`/`name_en` into `_standalone_zh`/`_standalone_en` whenever `kind == "keyword"`, bypassing `keywords_spec.json` omissions and risking `"隐匿"` conflation onto `hidden`. Fixed by `@pipeline-builder`.
2. `data/keywords_spec.json` (`#68`, `#78`): `exile` (`19` -> `16`), `customizable` (`17` -> `16`), `bonded` (`61` -> `31`), and `relentless` (`12` exact `tdcc`) tightened against Gate 4 targets by `@keyword-curator`.
3. `tools/markdown_markup.py` (`#83`, `#90`): `format_doc_icons()` skipped `[意志]` before `(3)` (producing broken Markdown links like `[意志](3)` detected by Gate 2). Fixed across both Chinese text and English `<details>` blocks by `@pipeline-builder`.

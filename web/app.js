/* ==========================================================================
   阿卡姆图书馆 (Arkham Library) — Offline Zero-Dependency Web App
   Compatible with both file:// double-click and tools/serve.py
   ========================================================================== */

(function () {
  "use strict";

  const FACTION_META = {
    guardian: { zh: "守护者", en: "Guardian", order: 1 },
    seeker:   { zh: "探求者", en: "Seeker",   order: 2 },
    rogue:    { zh: "流浪者", en: "Rogue",    order: 3 },
    mystic:   { zh: "潜修者", en: "Mystic",   order: 4 },
    survivor: { zh: "求生者", en: "Survivor", order: 5 },
    neutral:  { zh: "中立",   en: "Neutral",  order: 6 },
    mythos:   { zh: "神话遭遇", en: "Mythos", order: 7 }
  };

  const TYPE_META = {
    investigator:   "调查员 Investigator",
    asset:          "支援 Asset",
    event:          "事件 Event",
    skill:          "技能 Skill",
    treachery:      "诡计 Treachery",
    enemy:          "敌人 Enemy",
    enemy_location: "敌人/地点 Enemy-Location",
    location:       "地点 Location",
    act:            "场景 Act",
    agenda:         "密谋 Agenda",
    scenario:       "冒险参考 Scenario",
    story:          "剧情 Story",
    key:            "钥匙 Key"
  };

  const KEYWORD_CAT_DEFAULTS = [
    { id: "core",         name_zh: "核心关键词", name_en: "Core" },
    { id: "deckbuilding", name_zh: "构筑关键词", name_en: "Deckbuilding" },
    { id: "expansion",    name_zh: "循环扩展",   name_en: "Expansion" },
    { id: "season2",      name_zh: "第二季新增", name_en: "Chapter 2" },
    { id: "action",       name_zh: "行动标识",   name_en: "Action Designators" },
    { id: "trigger",      name_zh: "触发标识",   name_en: "Triggered / Structural" }
  ];

  // Canonical mapping of icon tokens (both EN keys and localized ZH keys)
  const ICON_DEFS = {
    action:            { cls: "action",     glyph: "➜", label: "行动",     title: "行动 [action]" },
    aciton:            { cls: "action",     glyph: "➜", label: "行动",     title: "行动 [action]" },
    "行动":            { cls: "action",     glyph: "➜", label: "行动",     title: "行动 [action]" },
    free:              { cls: "free",       glyph: "⚡", label: "免费",     title: "免费行动 [free]" },
    fast:              { cls: "free",       glyph: "⚡", label: "快速",     title: "免费/快速 [fast]" },
    "免费":            { cls: "free",       glyph: "⚡", label: "免费",     title: "免费行动 [free]" },
    "快速":            { cls: "free",       glyph: "⚡", label: "快速",     title: "免费/快速 [fast]" },
    reaction:          { cls: "reaction",   glyph: "↺", label: "反应",     title: "反应触发 [reaction]" },
    reation:           { cls: "reaction",   glyph: "↺", label: "反应",     title: "反应触发 [reaction]" },
    "反应":            { cls: "reaction",   glyph: "↺", label: "反应",     title: "反应触发 [reaction]" },
    willpower:         { cls: "willpower",  glyph: "◈", img: "assets/icons/skill_willpower.svg", label: "意志",     title: "意志 [willpower]" },
    "意志":            { cls: "willpower",  glyph: "◈", img: "assets/icons/skill_willpower.svg", label: "意志",     title: "意志 [willpower]" },
    intellect:         { cls: "intellect",  glyph: "📖", img: "assets/icons/skill_intellect.svg", label: "智力",    title: "智力 [intellect]" },
    intellent:         { cls: "intellect",  glyph: "📖", img: "assets/icons/skill_intellect.svg", label: "智力",    title: "智力 [intellect]" },
    "智力":            { cls: "intellect",  glyph: "📖", img: "assets/icons/skill_intellect.svg", label: "智力",    title: "智力 [intellect]" },
    combat:            { cls: "combat",     glyph: "⚔", img: "assets/icons/skill_combat.svg",    label: "战力",     title: "战力 [combat]" },
    "战力":            { cls: "combat",     glyph: "⚔", img: "assets/icons/skill_combat.svg",    label: "战力",     title: "战力 [combat]" },
    agility:           { cls: "agility",    glyph: "✦", img: "assets/icons/skill_agility.svg",   label: "敏捷",     title: "敏捷 [agility]" },
    "敏捷":            { cls: "agility",    glyph: "✦", img: "assets/icons/skill_agility.svg",   label: "敏捷",     title: "敏捷 [agility]" },
    wild:              { cls: "wild",       glyph: "?", img: "assets/icons/skill_wild.svg",      label: "狂野",     title: "狂野 [wild]" },
    "狂野":            { cls: "wild",       glyph: "?", img: "assets/icons/skill_wild.svg",      label: "狂野",     title: "狂野 [wild]" },
    "万能":            { cls: "wild",       glyph: "?", img: "assets/icons/skill_wild.svg",      label: "狂野",     title: "狂野 [wild]" },
    per_investigator:  { cls: "neutral",    glyph: "👤", label: "每人",    title: "每位调查员 [per_investigator]" },
    per_inverstigator: { cls: "neutral",    glyph: "👤", label: "每人",    title: "每位调查员 [per_investigator]" },
    per_invesetigator: { cls: "neutral",    glyph: "👤", label: "每人",    title: "每位调查员 [per_investigator]" },
    "每位调查员":      { cls: "neutral",    glyph: "👤", label: "每人",    title: "每位调查员 [per_investigator]" },
    elder_sign:        { cls: "elder_sign", glyph: "★", label: "旧印",     title: "旧印 [elder_sign]" },
    "旧印":            { cls: "elder_sign", glyph: "★", label: "旧印",     title: "旧印 [elder_sign]" },
    auto_fail:         { cls: "auto_fail",  glyph: "⊗", label: "自动失败", title: "自动失败 [auto_fail]" },
    atuo_fail:         { cls: "auto_fail",  glyph: "⊗", label: "自动失败", title: "自动失败 [auto_fail]" },
    "自动失败":        { cls: "auto_fail",  glyph: "⊗", label: "自动失败", title: "自动失败 [auto_fail]" },
    skull:             { cls: "chaos",      glyph: "💀", label: "骷髅",    title: "骷髅 [skull]" },
    "骷髅":            { cls: "chaos",      glyph: "💀", label: "骷髅",    title: "骷髅 [skull]" },
    cultist:           { cls: "chaos",      glyph: "🕯", label: "异教徒",   title: "异教徒 [cultist]" },
    "异教徒":          { cls: "chaos",      glyph: "🕯", label: "异教徒",   title: "异教徒 [cultist]" },
    tablet:            { cls: "chaos",      glyph: "⌺", label: "石碑",     title: "石碑 [tablet]" },
    "石碑":            { cls: "chaos",      glyph: "⌺", label: "石碑",     title: "石碑 [tablet]" },
    elder_thing:       { cls: "chaos",      glyph: "✧", label: "古神",     title: "古神 [elder_thing]" },
    "古神":            { cls: "chaos",      glyph: "✧", label: "古神",     title: "古神 [elder_thing]" },
    bless:             { cls: "bless",      glyph: "☀", label: "祝福",     title: "祝福 [bless]" },
    "祝福":            { cls: "bless",      glyph: "☀", label: "祝福",     title: "祝福 [bless]" },
    curse:             { cls: "curse",      glyph: "☾", label: "诅咒",     title: "诅咒 [curse]" },
    "诅咒":            { cls: "curse",      glyph: "☾", label: "诅咒",     title: "诅咒 [curse]" },
    frost:             { cls: "frost",      glyph: "❄", label: "寒霜",     title: "寒霜 [frost]" },
    "寒霜":            { cls: "frost",      glyph: "❄", label: "寒霜",     title: "寒霜 [frost]" },
    blood:             { cls: "blood",      glyph: "🩸", label: "鲜血",    title: "鲜血标记 [blood]" },
    "鲜血":            { cls: "blood",      glyph: "🩸", label: "鲜血",    title: "鲜血标记 [blood]" },
    codex:             { cls: "wild",       glyph: "📜", label: "密典",    title: "密典 [codex]" },
    "密典":            { cls: "wild",       glyph: "📜", label: "密典",    title: "密典 [codex]" },
    day:               { cls: "intellect",  glyph: "☀", label: "白日",     title: "白日 [day]" },
    "白日":            { cls: "intellect",  glyph: "☀", label: "白日",     title: "白日 [day]" },
    night:             { cls: "chaos",      glyph: "🌙", label: "黑夜",    title: "黑夜 [night]" },
    "黑夜":            { cls: "chaos",      glyph: "🌙", label: "黑夜",    title: "黑夜 [night]" },
    guardian:          { cls: "willpower",  glyph: "🛡", label: "守护者",  title: "守护者 [guardian]" },
    "守护者":          { cls: "willpower",  glyph: "🛡", label: "守护者",  title: "守护者 [guardian]" },
    seeker:            { cls: "intellect",  glyph: "🔍", label: "探求者",  title: "探求者 [seeker]" },
    "探求者":          { cls: "intellect",  glyph: "🔍", label: "探求者",  title: "探求者 [seeker]" },
    rogue:             { cls: "agility",    glyph: "🗝", label: "流浪者",  title: "流浪者 [rogue]" },
    rouge:             { cls: "agility",    glyph: "🗝", label: "流浪者",  title: "流浪者 [rogue]" },
    "流浪者":          { cls: "agility",    glyph: "🗝", label: "流浪者",  title: "流浪者 [rogue]" },
    mystic:            { cls: "chaos",      glyph: "🔮", label: "潜修者",  title: "潜修者 [mystic]" },
    "潜修者":          { cls: "chaos",      glyph: "🔮", label: "潜修者",  title: "潜修者 [mystic]" },
    survivor:          { cls: "combat",     glyph: "🔥", label: "求生者",  title: "求生者 [survivor]" },
    "求生者":          { cls: "combat",     glyph: "🔥", label: "求生者",  title: "求生者 [survivor]" },
    accessory:         { cls: "neutral",    glyph: "💍", label: "饰品槽",  title: "饰品槽位 [accessory]" },
    "饰品槽":          { cls: "neutral",    glyph: "💍", label: "饰品槽",  title: "饰品槽位 [accessory]" },
    body:              { cls: "neutral",    glyph: "🧥", label: "身体槽",  title: "身体槽位 [body]" },
    "身体槽":          { cls: "neutral",    glyph: "🧥", label: "身体槽",  title: "身体槽位 [body]" },
    ally:              { cls: "neutral",    glyph: "👥", label: "盟友槽",  title: "盟友槽位 [ally]" },
    "盟友槽":          { cls: "neutral",    glyph: "👥", label: "盟友槽",  title: "盟友槽位 [ally]" },
    hand:              { cls: "neutral",    glyph: "✋", label: "手部",    title: "1个手部槽位 [hand]" },
    "手部":            { cls: "neutral",    glyph: "✋", label: "手部",    title: "1个手部槽位 [hand]" },
    hand_2:            { cls: "neutral",    glyph: "👐", label: "双手",    title: "2个手部槽位 [hand_2]" },
    "双手":            { cls: "neutral",    glyph: "👐", label: "双手",    title: "2个手部槽位 [hand_2]" },
    arcane:            { cls: "chaos",      glyph: "✧",  label: "法术",    title: "1个法术槽位 [arcane]" },
    "法术":            { cls: "chaos",      glyph: "✧",  label: "法术",    title: "1个法术槽位 [arcane]" },
    arcane_2:          { cls: "chaos",      glyph: "✦",  label: "双法术",  title: "2个法术槽位 [arcane_2]" },
    "双法术":          { cls: "chaos",      glyph: "✦",  label: "双法术",  title: "2个法术槽位 [arcane_2]" }
  };

  // Add seal_a..e and tdc_rune_a..z + Chinese aliases
  for (const ch of ["a", "b", "c", "d", "e"]) {
    ICON_DEFS[`seal_${ch}`] = { cls: "chaos", glyph: "◈", label: `封印${ch.toUpperCase()}`, title: `Seal ${ch.toUpperCase()}` };
    ICON_DEFS[`封印${ch}`] = ICON_DEFS[`seal_${ch}`];
  }
  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(97 + i);
    ICON_DEFS[`tdc_rune_${ch}`] = { cls: "wild", glyph: "᛭", label: `符文${ch.toUpperCase()}`, title: `Rune ${ch.toUpperCase()}` };
    ICON_DEFS[`符文${ch}`] = ICON_DEFS[`tdc_rune_${ch}`];
  }

  const PAGE_SIZE = 48;

  const state = {
    activeTab: "decks",
    spoilers: false,

    // Cards tab state
    cardSearch: "",
    cardFaction: "",
    cardCycle: "",
    cardPack: "",
    cardHideReturn: false,
    cardType: "",
    cardXp: "",
    cardSlot: "",
    cardCost: "",
    cardKeyword: "",
    cardTraitsInclude: [],
    cardTraitsExclude: [],
    cardTraitsMode: "AND",
    cardIcons: {
      willpower: 0,
      intellect: 0,
      combat: 0,
      agility: 0,
      wild: 0,
      total: 0,
      wildCountsAsSkill: false
    },
    cardTaboo: "off",
    cardSort: "code_asc",
    cardViewMode: "grid",
    cardPage: 1,
    filteredCards: [],

    // Personal deck repository & local usage rate
    decks: [],
    storageEnv: { mode: "localStorage", engineAvailable: false },
    usageStats: null,

    // Investigators tab state
    invScope: "core",
    invFaction: "",
    invSearch: "",

    // Keywords tab state
    kwCategory: "",
    kwSearch: "",
    kwHighlightSlug: "",

    // Rules tab state
    rulesSearch: "",
    rulesLetter: "",
    activeRuleId: "",
    ruleHistory: [],

    // Taboo tab state
    tabooVersion: "2.5",
    tabooKind: "",
    tabooFaction: "",
    tabooSearch: "",

    // Modal & Drawer state
    modalCode: "",
    modalLang: "zh",
    modalSide: "front",
    modalTabooVersion: "off",
    modalListCodes: [],
    flippedGallery: new Set(),
    drawerSlug: ""
  };

  const store = {
    data: null,
    cards: [],
    cardByCode: new Map(),
    cycles: [],
    cycleByCode: new Map(),
    packs: [],
    packByCode: new Map(),
    encSets: [],
    encSetByCode: new Map(),
    keywords: [],
    kwCategories: [],
    kwBySlug: new Map(),
    kwByName: new Map(),
    kwCardsMap: new Map(),
    rules: [],
    ruleById: new Map(),
    ruleBySlug: new Map(),
    ruleChildren: new Map(),
    tabooVersions: [],
    tabooByVerCode: new Map(),
    tabooListByVer: new Map(),
    tabooHistoryByCode: new Map(),
    coreInvestigators: [],
    allInvestigators: [],
    invSignatures: new Map()
  };

  // ========================================================================
  // Utilities & Safe Renderers
  // ========================================================================

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeAttr(str) {
    return escapeHtml(str);
  }

  function assetUrl(relPath) {
    if (!relPath) return "";
    if (window.ArkhamArt) return window.ArkhamArt.resolveUrl(relPath);
    return `../${String(relPath).replace(/^\/+/, "")}`;
  }

  function artRelAttr(relPath) {
    if (!relPath || !window.ArkhamArt) return "";
    const norm = window.ArkhamArt.normalizeRelPath(relPath);
    if (!window.ArkhamArt.isRemoteArtPath(norm)) return "";
    return ` data-art-rel="${escapeAttr(norm)}"`;
  }

  function renderCardArtImg(relPath, altText, imgClass = "", extraAttrs = "") {
    if (!relPath) {
      return `<div class="art-fallback-box ${escapeAttr(imgClass)}"><span>暂无卡图</span></div>`;
    }
    return `<img class="${escapeAttr(imgClass)}" src="${escapeAttr(assetUrl(relPath))}"${artRelAttr(relPath)} alt="${escapeAttr(altText || "")}" loading="lazy" decoding="async"${extraAttrs ? " " + extraAttrs : ""}>`;
  }

  function openLightbox(relPath, altText) {
    if (!relPath) return;
    const lb = document.getElementById("art-lightbox");
    const img = document.getElementById("lightbox-img");
    const cap = document.getElementById("lightbox-caption");
    if (!lb || !img) return;
    img.classList.remove("is-art-broken");
    const norm = window.ArkhamArt ? window.ArkhamArt.normalizeRelPath(relPath) : String(relPath).replace(/^\/+/, "");
    if (window.ArkhamArt && window.ArkhamArt.isRemoteArtPath(norm)) {
      img.dataset.artRel = norm;
    } else {
      delete img.dataset.artRel;
    }
    delete img.dataset.artTriedRemote;
    img.src = assetUrl(relPath);
    img.alt = altText || "";
    if (cap) cap.textContent = altText || "";
    lb.hidden = false;
    lb.setAttribute("aria-hidden", "false");
  }

  function closeLightbox() {
    const lb = document.getElementById("art-lightbox");
    const img = document.getElementById("lightbox-img");
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    lb.setAttribute("aria-hidden", "true");
    if (img) img.removeAttribute("src");
  }

  function debounce(fn, delayMs) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delayMs);
    };
  }

  function getFactionClass(card) {
    if (card.faction2_code) return "fc-dual";
    return `fc-${card.faction_code || "neutral"}`;
  }

  function getFactionLabel(card) {
    const f1 = FACTION_META[card.faction_code]?.zh || card.faction_code || "中立";
    if (!card.faction2_code) return f1;
    const f2 = FACTION_META[card.faction2_code]?.zh || card.faction2_code;
    if (card.faction3_code) {
      const f3 = FACTION_META[card.faction3_code]?.zh || card.faction3_code;
      return `${f1} / ${f2} / ${f3}`;
    }
    return `${f1} / ${f2}`;
  }

  function renderIconBadge(tokenKey) {
    const raw = String(tokenKey || "").trim();
    const def = ICON_DEFS[raw.toLowerCase()] || ICON_DEFS[raw];
    if (def) {
      const glyphHtml = def.img
        ? `<img class="ah-skill-ico is-inline" src="${escapeAttr(assetUrl(def.img))}" alt="">`
        : escapeHtml(def.glyph);
      return `<span class="ah-icon ah-icon-${def.cls}" title="${escapeAttr(def.title)}">${glyphHtml} ${escapeHtml(def.label)}</span>`;
    }
    // Chinese card self-reference like [长弓] or [坚韧不屈]
    return `<strong class="card-self-ref">[${escapeHtml(raw)}]</strong>`;
  }

  /**
   * Render card/rule Markdown text safely into HTML with interactive
   * {{KW:slug|display}} pills, {{RULE:id|label}} links, and [icon] badges.
   */
  function renderRichMarkdown(rawText, options = {}) {
    if (!rawText) return "";
    let text = String(rawText).replace(/\r\n/g, "\n");

    // Protect interactive tokens before escaping/formatting
    const tokens = [];
    const pushToken = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000T${idx}T\u0000`;
    };

    // 1. {{KW:slug|display}}
    text = text.replace(/\{\{KW:([^|}]+)\|([^}]+)\}\}/g, (_, slug, display) => {
      const s = slug.trim();
      return pushToken(
        `<button type="button" class="kw-pill" data-kw="${escapeAttr(s)}" title="点击查看关键词规则">${escapeHtml(display)}</button>`
      );
    });

    // 2. {{RULE:id|label}}
    text = text.replace(/\{\{RULE:([^|}]+)(?:\|([^}]+))?\}\}/g, (_, id, label) => {
      const rid = id.trim();
      const disp = (label || rid).trim();
      return pushToken(
        `<button type="button" class="rule-link" data-rule="${escapeAttr(rid)}">${escapeHtml(disp)}</button>`
      );
    });

    // 2.5 Unwrap backticks around known icon tokens (e.g., `[行动]` -> [行动])
    text = text.replace(/`\[([^\[\]\n]{1,24})\]`/g, (full, key) => {
      const k = key.trim();
      return ICON_DEFS[k.toLowerCase()] || ICON_DEFS[k] ? `[${k}]` : full;
    });

    // 2.6 Protect remaining inline backtick code spans so literal HTML/brackets stay intact
    text = text.replace(/`([^`\n]+)`/g, (_, codeStr) => {
      return pushToken(`<code>${escapeHtml(codeStr)}</code>`);
    });

    // 3. Handle raw source HTML tags if rendering real_text / customization_text
    // Convert known harmless tags into sentinel markers BEFORE HTML escaping
    text = text.replace(/<br\s*\/?>/gi, "\n");
    text = text.replace(/<hr\s*\/?>/gi, "\n---\n");
    text = text.replace(/<b>([\s\S]*?)<\/b>/gi, "**$1**");
    text = text.replace(/<strong>([\s\S]*?)<\/strong>/gi, "**$1**");
    text = text.replace(/<i>([\s\S]*?)<\/i>/gi, "*$1*");
    text = text.replace(/<em>([\s\S]*?)<\/em>/gi, "*$1*");
    text = text.replace(/<u>([\s\S]*?)<\/u>/gi, "**$1**");
    text = text.replace(/<blockquote>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
      return "\n> " + inner.trim().replace(/\n+/g, "\n> ") + "\n";
    });
    text = text.replace(/<cite>([\s\S]*?)<\/cite>/gi, "— *$1*");
    text = text.replace(/<\/?(?:p|center|span)[^>]*>/gi, "");

    // 4. Handle [[Trait]] before [icon]
    text = text.replace(/\[\[([^\]]+)\]\]/g, (_, trait) => {
      return pushToken(`<em class="trait-inline">【${escapeHtml(trait)}】</em>`);
    });

    // 5. Handle [icon] badges (and [Card Ref] unless it's a Markdown [label](url) link)
    text = text.replace(/\[([^\[\]\n]{1,36})\]/g, (full, key, offset, str) => {
      const k = key.trim();
      const isKnownIcon = Boolean(ICON_DEFS[k.toLowerCase()] || ICON_DEFS[k]);
      if (!isKnownIcon && str[offset + full.length] === "(") {
        return full;
      }
      return pushToken(renderIconBadge(k));
    });

    // Escape remaining HTML safely
    text = escapeHtml(text);

    // Block-level rendering (tables, headings, lists, blockquotes, paragraphs)
    const lines = text.split("\n");
    const htmlBlocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^---+$/.test(trimmed)) {
        htmlBlocks.push("<hr>");
        i++;
        continue;
      }

      // Markdown table (used in Rules Reference timing charts)
      if (trimmed.startsWith("|")) {
        const tableLines = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          tableLines.push(lines[i].trim());
          i++;
        }
        htmlBlocks.push(renderMarkdownTable(tableLines, options));
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = Math.min(4, Math.max(2, hMatch[1].length + 1));
        htmlBlocks.push(`<h${lvl}>${formatInlineMarkdown(hMatch[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith("&gt;")) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith("&gt;")) {
          quoteLines.push(lines[i].trim().replace(/^&gt;\s?/, ""));
          i++;
        }
        htmlBlocks.push(`<blockquote>${quoteLines.map(formatInlineMarkdown).join("<br>")}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^[-*•]\s+/, ""))}</li>`);
          i++;
        }
        htmlBlocks.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i++;
        }
        htmlBlocks.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // Normal paragraph (collect consecutive non-special lines)
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^---+$/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith("|") &&
        !/^#{1,4}\s+/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith("&gt;") &&
        !/^[-*•]\s+/.test(lines[i].trim()) &&
        !/^\d+\.\s+/.test(lines[i].trim())
      ) {
        paraLines.push(formatInlineMarkdown(lines[i].trim()));
        i++;
      }
      htmlBlocks.push(`<p>${paraLines.join("<br>")}</p>`);
    }

    let finalHtml = htmlBlocks.join("");
    // Restore protected tokens (up to 2 passes in case a token wraps another)
    for (let pass = 0; pass < 2; pass++) {
      finalHtml = finalHtml.replace(/\u0000T(\d+)T\u0000/g, (_, idx) => tokens[Number(idx)] || "");
    }
    return finalHtml;
  }

  function formatInlineMarkdown(escapedLine) {
    let out = escapedLine;
    // Inline code
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Italic (avoid matching inside tokens)
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    // Markdown links [label](url_or_anchor)
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, lbl, href) => {
      const h = href.trim();
      if (h.startsWith("#")) {
        const targetId = h.slice(1);
        return `<button type="button" class="rule-link" data-rule="${escapeAttr(targetId)}">${lbl}</button>`;
      }
      return `<span class="md-ext-ref">${lbl}</span>`;
    });
    return out;
  }

  function renderMarkdownTable(tableLines, options) {
    if (!tableLines.length) return "";
    const splitRow = (line) => {
      let inner = line.trim();
      if (inner.startsWith("|")) inner = inner.slice(1);
      if (inner.endsWith("|")) inner = inner.slice(0, -1);
      return inner.split("|").map((c) => c.trim());
    };
    const isSeparator = (cells) => cells.every((c) => /^:?-{2,}:?$/.test(c));

    const rows = tableLines.map(splitRow);
    const hasHeaderSep = rows.length >= 2 && isSeparator(rows[1]);
    const isTimingChart = Boolean(options.timingChart);
    const cls = isTimingChart ? "timing-chart" : "timing-chart";

    let html = `<table class="${cls}">`;
    let startIdx = 0;
    if (hasHeaderSep) {
      html += "<thead><tr>" + rows[0].map((c) => `<th>${formatInlineMarkdown(c)}</th>`).join("") + "</tr></thead>";
      startIdx = 2;
    }
    html += "<tbody>";
    for (let r = startIdx; r < rows.length; r++) {
      if (isSeparator(rows[r])) continue;
      const joined = rows[r].join(" ");
      let rowCls = "";
      if (/PLAYER WINDOW|玩家窗口|自由玩家窗口/i.test(joined)) {
        rowCls = "is-player-window";
      } else if (/框架事件|^\d+\.\d+|ST\.\d+/.test(joined)) {
        rowCls = "is-framework";
      }
      html += `<tr class="${rowCls}">` + rows[r].map((c) => `<td>${formatInlineMarkdown(c)}</td>`).join("") + "</tr>";
    }
    html += "</tbody></table>";
    return html;
  }

  // ========================================================================
  // Data Indexing & Initialization
  // ========================================================================

  const CYCLE_NAME_OVERRIDES = {
    core_ch2: "基础游戏(第二季)",
    investigator: "调查员包",
    investigator_decks_ch2: "调查员包（第二季）"
  };

  const RETURN_PACK_TO_CYCLE = {
    rtnotz: "core",
    rtdwl: "dwl",
    rtptc: "ptc",
    rttfa: "tfa",
    rttcu: "tcu"
  };

  function buildDataIndex() {
    const d = window.ARKHAM_DATA;
    store.data = d;
    store.packs = (Array.isArray(d.packs) ? d.packs : []).map((p) => {
      const isReturn = p.cycle_code === "return" || p.type === "return_to" || Boolean(RETURN_PACK_TO_CYCLE[p.code]);
      const mappedCycle = RETURN_PACK_TO_CYCLE[p.code] || p.cycle_code;
      return { ...p, cycle_code: mappedCycle, _isReturn: isReturn, _origCycleCode: p.cycle_code };
    });

    const returnCountsByCycle = new Map();
    for (const p of store.packs) {
      if (!p._isReturn || !p.cycle_code) continue;
      const cur = returnCountsByCycle.get(p.cycle_code) || { player: 0, encounter: 0, total: 0 };
      cur.player += Number(p.player_count) || 0;
      cur.encounter += Number(p.encounter_count) || 0;
      cur.total += Number(p.total_count) || 0;
      returnCountsByCycle.set(p.cycle_code, cur);
    }

    store.cycles = (Array.isArray(d.cycles) ? d.cycles : [])
      .filter((c) => c.code !== "return")
      .map((c) => {
        const extra = returnCountsByCycle.get(c.code);
        const next = CYCLE_NAME_OVERRIDES[c.code] ? { ...c, name: CYCLE_NAME_OVERRIDES[c.code] } : { ...c };
        if (extra) {
          if (typeof next.player_count === "number") next.player_count += extra.player;
          if (typeof next.encounter_count === "number") next.encounter_count += extra.encounter;
          if (typeof next.total_count === "number") next.total_count += extra.total;
        }
        return next;
      });
    store.encSets = Array.isArray(d.encounter_sets) ? d.encounter_sets : [];
    store.keywords = Array.isArray(d.keywords) ? d.keywords : [];
    store.kwCategories = (Array.isArray(d.keyword_categories) && d.keyword_categories.length)
      ? d.keyword_categories
      : KEYWORD_CAT_DEFAULTS;
    store.rules = Array.isArray(d.rules) ? d.rules : [];
    store.cards = Array.isArray(d.cards) ? d.cards : [];

    store.cycles.forEach((c) => store.cycleByCode.set(c.code, c));
    store.packs.forEach((p) => store.packByCode.set(p.code, p));
    store.encSets.forEach((e) => store.encSetByCode.set(e.code, e));

    store.keywords.forEach((k) => {
      store.kwBySlug.set(k.slug, k);
      store.kwCardsMap.set(k.slug, []);
      for (const alias of [k.slug, k.name_zh, k.name_en, ...(k.aliases_zh || [])]) {
        if (alias) store.kwByName.set(String(alias).toLowerCase(), k);
      }
    });

    store.rules.sort((a, b) => (a.order || 0) - (b.order || 0));
    store.rules.forEach((r) => {
      // If duplicate IDs exist in ArkhamDB (e.g. Experience/Trauma), prefer non-stub longest entry
      const prev = store.ruleById.get(r.id);
      if (!prev || (r.body_md_zh || "").length > (prev.body_md_zh || "").length) {
        store.ruleById.set(r.id, r);
      }
      if (r.slug) store.ruleBySlug.set(r.slug, r);
    });

    // Build parent -> child map for Rules Reference
    let currentL1 = null;
    let currentL2 = null;
    for (const r of store.rules) {
      if (r.level === 1) {
        currentL1 = r;
        currentL2 = null;
      } else if (r.level === 2) {
        currentL2 = r;
        if (r.section === "appendix" && currentL1) {
          const list = store.ruleChildren.get(currentL1.slug || currentL1.id) || [];
          list.push(r);
          store.ruleChildren.set(currentL1.slug || currentL1.id, list);
        }
      } else if (r.level === 3) {
        const parent = currentL2 || currentL1;
        if (parent) {
          const key = parent.slug || parent.id;
          const list = store.ruleChildren.get(key) || [];
          list.push(r);
          store.ruleChildren.set(key, list);
        }
      }
    }

    // Taboo indexing
    const tabooObj = d.taboo || { versions: [], entries: [] };
    store.tabooVersions = [...(tabooObj.versions || [])].sort((a, b) => (b.id || 0) - (a.id || 0));
    const verById = new Map();
    store.tabooVersions.forEach((v) => {
      verById.set(v.id, v.name);
      store.tabooByVerCode.set(v.name, new Map());
      store.tabooListByVer.set(v.name, []);
    });

    for (const entry of (tabooObj.entries || [])) {
      const verName = entry.taboo_version || verById.get(entry.taboo_set_id) || String(entry.taboo_set_id || "");
      if (!store.tabooByVerCode.has(verName)) {
        store.tabooByVerCode.set(verName, new Map());
        store.tabooListByVer.set(verName, []);
      }
      store.tabooByVerCode.get(verName).set(entry.code, entry);
      store.tabooListByVer.get(verName).push(entry);

      const hist = store.tabooHistoryByCode.get(entry.code) || [];
      hist.push({ ...entry, taboo_version: verName });
      store.tabooHistoryByCode.set(entry.code, hist);
    }

    // Cards indexing
    for (const card of store.cards) {
      store.cardByCode.set(card.code, card);
      const packObj = card.pack_code ? store.packByCode.get(card.pack_code) : null;
      card._origCycleCode = card._origCycleCode || card.cycle_code || "";
      card._isReturn = Boolean(
        card._origCycleCode === "return" ||
        RETURN_PACK_TO_CYCLE[card.pack_code] ||
        (packObj && packObj._isReturn)
      );
      if (RETURN_PACK_TO_CYCLE[card.pack_code]) {
        card.cycle_code = RETURN_PACK_TO_CYCLE[card.pack_code];
      } else if (!card.cycle_code && packObj) {
        card.cycle_code = packObj.cycle_code;
      }

      // Build unified keyword list for card
      const kwSlugs = new Set([
        ...(card.keywords || []),
        ...(card.action_designators || []),
        ...(card.trigger_designators || [])
      ]);
      card._allKw = Array.from(kwSlugs);
      for (const slug of card._allKw) {
        if (store.kwCardsMap.has(slug)) {
          store.kwCardsMap.get(slug).push(card);
        }
      }

      // Pre-compute searchable text (strips {{KW:slug|display}} markup to plain display)
      const plainText = (card.text_md_tpl || "").replace(/\{\{KW:[^|}]+\|([^}]+)\}\}/g, "$1");
      const plainBack = (card.back_text_md_tpl || "").replace(/\{\{KW:[^|}]+\|([^}]+)\}\}/g, "$1");
      card._search = [
        card.code,
        card.name,
        card.real_name,
        card.subname,
        card.real_subname,
        card.traits,
        card.real_traits,
        plainText,
        card.real_text,
        plainBack,
        card.real_back_text
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    }

    // Investigators indexing & signature resolution
    const allInvs = store.cards.filter((c) => c.type_code === "investigator");
    allInvs.sort((a, b) => {
      const fa = FACTION_META[a.faction_code]?.order || 9;
      const fb = FACTION_META[b.faction_code]?.order || 9;
      if (fa !== fb) return fa - fb;
      return String(a.code).localeCompare(String(b.code));
    });
    store.allInvestigators = allInvs;
    store.coreInvestigators = allInvs.filter(
      (c) =>
        c.is_core_investigator === true ||
        (!c.is_encounter &&
          !c.encounter_code &&
          !c.duplicate_of_code &&
          !c.alternate_of_code)
    );

    // Map investigator signatures from deck_requirements & restrictions
    for (const inv of allInvs) {
      const sigCodes = new Set();
      const reqCards = inv.deck_requirements?.card;
      if (reqCards && typeof reqCards === "object") {
        for (const [k, v] of Object.entries(reqCards)) {
          if (store.cardByCode.has(k)) sigCodes.add(k);
          if (v && typeof v === "object") {
            for (const subCode of Object.keys(v)) {
              if (store.cardByCode.has(subCode)) sigCodes.add(subCode);
            }
          }
        }
      }
      store.invSignatures.set(inv.code, Array.from(sigCodes));
    }

    // Also attach cards referencing an investigator via restrictions.investigator
    for (const card of store.cards) {
      const restInv = card.restrictions?.investigator;
      if (restInv && typeof restInv === "object") {
        for (const invCode of Object.keys(restInv)) {
          if (store.invSignatures.has(invCode)) {
            const list = store.invSignatures.get(invCode);
            if (!list.includes(card.code)) list.push(card.code);
          }
        }
      }
    }

    // Inherit signatures for duplicate_of_code investigators when none set directly
    for (const inv of allInvs) {
      const sigs = store.invSignatures.get(inv.code) || [];
      if (!sigs.length && inv.duplicate_of_code && store.invSignatures.has(inv.duplicate_of_code)) {
        store.invSignatures.set(inv.code, [...store.invSignatures.get(inv.duplicate_of_code)]);
      }
    }

    // Default active taboo version to latest (2.5) if present
    if (store.tabooVersions.length) {
      state.tabooVersion = store.tabooVersions[0].name;
    }
  }

  // ========================================================================
  // Filter Dropdown Population & Global Controls
  // ========================================================================

  function populateFilterControls() {
    const meta = store.data.meta || {};
    const statsEl = document.getElementById("header-stats");
    if (statsEl) {
      statsEl.textContent =
        `${(meta.card_count || store.cards.length).toLocaleString()} 张官方卡牌 ` +
        `(${meta.player_count || "?"} 玩家 + ${meta.encounter_count || "?"} 遭遇) · ` +
        `${store.keywords.length} 个关键词 · ${store.rules.length} 条规则 · ` +
        `${store.tabooVersions.length} 版禁限表`;
    }

    // Cycles
    const cycleSelect = document.getElementById("filter-cycle");
    const sortedCycles = [...store.cycles].sort((a, b) => (a.position || 999) - (b.position || 999));
    for (const cyc of sortedCycles) {
      const opt = document.createElement("option");
      opt.value = cyc.code;
      opt.textContent = `${cyc.name || cyc.real_name} (${cyc.real_name || cyc.code})`;
      cycleSelect.appendChild(opt);
    }

    populatePackSelect("");

    // Types
    const typeSelect = document.getElementById("filter-type");
    for (const [code, label] of Object.entries(TYPE_META)) {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = label;
      typeSelect.appendChild(opt);
    }

    // Keywords grouped by category
    const kwSelect = document.getElementById("filter-keyword");
    for (const cat of store.kwCategories) {
      const matching = store.keywords.filter((k) => k.category === cat.id);
      if (!matching.length) continue;
      const grp = document.createElement("optgroup");
      grp.label = `${cat.name_zh} (${cat.name_en})`;
      for (const kw of matching) {
        const opt = document.createElement("option");
        opt.value = kw.slug;
        opt.textContent = `${kw.name_zh} · ${kw.name_en}`;
        grp.appendChild(opt);
      }
      kwSelect.appendChild(grp);
    }

    // Taboo dropdown in Cards view
    const tabooSelect = document.getElementById("filter-taboo");
    for (const ver of store.tabooVersions) {
      const opt = document.createElement("option");
      opt.value = ver.name;
      const dateStr = ver.date ? String(ver.date).slice(0, 10) : "";
      opt.textContent = `v${ver.name}${dateStr ? ` (${dateStr})` : ""}`;
      tabooSelect.appendChild(opt);
    }

    // Slot, Cost & Trait autocomplete in Cards view
    if (window.ArkhamFilters) {
      const slotSelect = document.getElementById("filter-slot");
      if (slotSelect) {
        slotSelect.innerHTML = window.ArkhamFilters.SLOT_OPTIONS.map(
          (o) => `<option value="${escapeAttr(o.value)}">${escapeHtml(o.label)}</option>`
        ).join("");
      }
      const costSelect = document.getElementById("filter-cost");
      if (costSelect) {
        costSelect.innerHTML = window.ArkhamFilters.COST_OPTIONS.map(
          (o) => `<option value="${escapeAttr(o.value)}">${escapeHtml(o.label)}</option>`
        ).join("");
      }
      const traitDatalist = document.getElementById("cards-trait-datalist");
      if (traitDatalist) {
        const traitIdx = window.ArkhamFilters.buildTraitIndex(store.cards);
        traitDatalist.innerHTML = traitIdx
          .map((t) => `<option value="${escapeAttr(t.trait)}">${escapeHtml(t.trait)} (${t.count})</option>`)
          .join("");
      }
    }
    renderCardsTraitPills();

    // Investigator scope labels
    document.getElementById("inv-scope-core").textContent =
      `核心调查员 (${store.coreInvestigators.length})`;
    document.getElementById("inv-scope-all").textContent =
      `全部调查员卡 (${store.allInvestigators.length} · 含平行/异画/剧情)`;

    // Keyword category pills
    const catBar = document.getElementById("kw-category-pills");
    for (const cat of store.kwCategories) {
      const count = store.keywords.filter((k) => k.category === cat.id).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-pill";
      btn.dataset.cat = cat.id;
      btn.textContent = `${cat.name_zh} (${count})`;
      catBar.appendChild(btn);
    }

    // Taboo version buttons
    const tabooVerBar = document.getElementById("taboo-version-bar");
    for (const ver of store.tabooVersions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `taboo-ver-btn${ver.name === state.tabooVersion ? " is-active" : ""}`;
      btn.dataset.ver = ver.name;
      const dateStr = ver.date ? String(ver.date).slice(0, 10) : "";
      btn.textContent = `v${ver.name}${dateStr ? ` · ${dateStr}` : ""}`;
      tabooVerBar.appendChild(btn);
    }

    // Rules alpha jump bar & TOC
    buildRulesControls();
  }

  function populatePackSelect(cycleCode) {
    const packSelect = document.getElementById("filter-pack");
    const prev = packSelect.value;
    packSelect.innerHTML = '<option value="">全部扩充包</option>';
    const packs = store.packs
      .filter((p) => !cycleCode || p.cycle_code === cycleCode)
      .filter((p) => !(state.cardHideReturn && p._isReturn))
      .sort((a, b) => (a.date_release || "").localeCompare(b.date_release || ""));
    for (const p of packs) {
      const opt = document.createElement("option");
      opt.value = p.code;
      opt.textContent = `${p.name || p.real_name} (${p.code})`;
      packSelect.appendChild(opt);
    }
    if (packs.some((p) => p.code === prev)) {
      packSelect.value = prev;
    } else {
      state.cardPack = "";
    }
  }

  function updateSpoilerUI() {
    const btn = document.getElementById("spoiler-toggle-btn");
    const lbl = document.getElementById("spoiler-toggle-label");
    btn.setAttribute("aria-pressed", state.spoilers ? "true" : "false");
    btn.classList.toggle("is-on", state.spoilers);
    lbl.textContent = state.spoilers
      ? "⚠ 遭遇剧透已开启 · 含剧本与遭遇卡"
      : "遭遇剧透已隐藏 · 仅玩家卡牌";
  }

  function setSpoilers(enabled) {
    state.spoilers = Boolean(enabled);
    state.cardPage = 1;
    updateSpoilerUI();
    if (state.activeTab === "cards") renderCardsView();
    if (state.activeTab === "keywords") {
      renderKeywordsView();
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".tab-view").forEach((sec) => {
      const active = sec.id === `view-${tabName}`;
      sec.classList.toggle("is-active", active);
      sec.hidden = !active;
    });

    if (tabName === "cards") renderCardsView();
    else if (tabName === "investigators") renderInvestigatorsView();
    else if (tabName === "keywords") renderKeywordsView();
    else if (tabName === "rules") renderRulesView();
    else if (tabName === "taboo") renderTabooView();
    else if (tabName === "decks" && window.ArkhamDeckBuilder) window.ArkhamDeckBuilder.render();
  }

  // ========================================================================
  // View 1: Cards Explorer
  // ========================================================================

  function getTabooForCard(code, tabooVersion) {
    if (!tabooVersion || tabooVersion === "off") return null;
    return store.tabooByVerCode.get(tabooVersion)?.get(code) || null;
  }

  function getEffectiveXp(card, tabooEntry) {
    const baseXp = card.xp;
    if (!tabooEntry || tabooEntry.taboo_xp == null) return baseXp;
    return (baseXp || 0) + Number(tabooEntry.taboo_xp);
  }

  function matchesXpFilter(card, xpFilter, tabooEntry) {
    if (!xpFilter) return true;
    const effXp = getEffectiveXp(card, tabooEntry);
    if (xpFilter === "none") return effXp === undefined || effXp === null;
    if (xpFilter === "1-5") return typeof effXp === "number" && effXp >= 1 && effXp <= 5;
    return effXp === Number(xpFilter);
  }

  function getCardUsage(code, investigatorCodeOrNull) {
    if (!state.usageStats || !window.ArkhamDeckStore) return null;
    return window.ArkhamDeckStore.getCardUsageView(state.usageStats, code, investigatorCodeOrNull);
  }

  function renderCardsTraitPills() {
    const wrap = document.getElementById("cards-trait-pills");
    if (!wrap) return;
    const pills = [
      ...state.cardTraitsInclude.map((t) => ({ trait: t, kind: "include" })),
      ...state.cardTraitsExclude.map((t) => ({ trait: t, kind: "exclude" }))
    ];
    wrap.innerHTML = pills
      .map(
        (item) => `
          <span class="trait-pill ${item.kind === "exclude" ? "is-exclude" : "is-include"}">
            <button type="button" class="trait-pill-toggle" data-card-trait-toggle="${escapeAttr(item.trait)}" title="点击切换包含 / 排除 (NOT)">
              ${item.kind === "exclude" ? "排除 " : ""}${escapeHtml(item.trait)}
            </button>
            <button type="button" class="trait-pill-remove" data-card-trait-remove="${escapeAttr(item.trait)}">×</button>
          </span>
        `
      )
      .join("");
  }

  function filterAndSortCards() {
    const q = state.cardSearch.trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const activeTaboo = state.cardTaboo;
    const filters = window.ArkhamFilters;

    const results = store.cards.filter((card) => {
      if (!state.spoilers && card.is_encounter) return false;
      if (state.cardHideReturn && card._isReturn) return false;
      if (state.cardCycle && card.cycle_code !== state.cardCycle) return false;
      if (state.cardPack && card.pack_code !== state.cardPack) return false;
      if (state.cardType && card.type_code !== state.cardType) return false;
      if (state.cardKeyword && !(card._allKw || []).includes(state.cardKeyword)) return false;

      if (state.cardFaction) {
        if (state.cardFaction === "__dual__") {
          if (!card.faction2_code) return false;
        } else {
          const matchesFaction =
            card.faction_code === state.cardFaction ||
            card.faction2_code === state.cardFaction ||
            card.faction3_code === state.cardFaction;
          if (!matchesFaction) return false;
        }
      }

      const tabooEntry = getTabooForCard(card.code, activeTaboo);
      if (!matchesXpFilter(card, state.cardXp, tabooEntry)) return false;

      if (filters) {
        if (!filters.matchesSlot(card, state.cardSlot)) return false;
        if (!filters.matchesCost(card, state.cardCost)) return false;
        if (
          !filters.matchesTraits(card, {
            include: state.cardTraitsInclude,
            exclude: state.cardTraitsExclude,
            mode: state.cardTraitsMode
          })
        ) {
          return false;
        }
        if (!filters.matchesSkillIcons(card, state.cardIcons)) return false;
      }

      if (terms.length) {
        for (const t of terms) {
          if (!card._search.includes(t)) return false;
        }
      }
      return true;
    });

    const sortMode = state.cardSort;
    if (filters) {
      results.sort((a, b) =>
        filters.compareCards(a, b, sortMode, {
          getEffectiveXp: (c) => getEffectiveXp(c, getTabooForCard(c.code, activeTaboo)),
          getUsageRate: (c) => {
            const u = getCardUsage(c.code, null);
            return u ? u.rate : -1;
          }
        })
      );
    } else {
      results.sort((a, b) => String(a.code).localeCompare(String(b.code)));
    }

    state.filteredCards = results;
    return results;
  }

  function renderCardStatsSummary(card, tabooEntry) {
    const chips = [];
    if (typeof card.cost === "number") {
      chips.push(`<span class="stat-chip">费用 ${card.cost}</span>`);
    }
    if (card.slot) {
      chips.push(`<span class="stat-chip">${escapeHtml(card.slot)}</span>`);
    }
    if (card.type_code === "investigator") {
      chips.push(
        `<span class="stat-chip">意${card.skill_willpower ?? "-"} 智${card.skill_intellect ?? "-"} 战${card.skill_combat ?? "-"} 敏${card.skill_agility ?? "-"}</span>`
      );
      chips.push(`<span class="stat-chip">血${card.health ?? "-"} / 脑${card.sanity ?? "-"}</span>`);
    } else if (card.type_code === "enemy" || card.type_code === "enemy_location") {
      const f = `${card.enemy_fight ?? "-"}${card.enemy_fight_per_investigator ? "👤" : ""}`;
      const h = `${card.health ?? "-"}${card.health_per_investigator ? "👤" : ""}`;
      const e = `${card.enemy_evade ?? "-"}${card.enemy_evade_per_investigator ? "👤" : ""}`;
      chips.push(`<span class="stat-chip">攻${f} · 血${h} · 躲${e}</span>`);
      if (card.enemy_damage || card.enemy_horror) {
        chips.push(`<span class="stat-chip">伤${card.enemy_damage ?? 0} / 恐${card.enemy_horror ?? 0}</span>`);
      }
    } else if (card.type_code === "location") {
      const s = `${card.shroud ?? "-"}${card.shroud_per_investigator ? "👤" : ""}`;
      const c = `${card.clues ?? "-"}${card.clues_fixed ? "" : "👤"}`;
      chips.push(`<span class="stat-chip">隐藏${s} · 线索${c}</span>`);
    } else if (card.type_code === "asset" && (card.health || card.sanity)) {
      chips.push(`<span class="stat-chip">血${card.health ?? "-"} / 脑${card.sanity ?? "-"}</span>`);
    }

    // Commit icons
    const iconStr = [
      ["willpower", card.skill_willpower],
      ["intellect", card.skill_intellect],
      ["combat", card.skill_combat],
      ["agility", card.skill_agility],
      ["wild", card.skill_wild]
    ]
      .filter(([k, v]) => card.type_code !== "investigator" && v > 0)
      .map(([k, v]) => `${k === "willpower" ? "意" : k === "intellect" ? "智" : k === "combat" ? "战" : k === "agility" ? "敏" : "狂"}×${v}`)
      .join(" ");
    if (iconStr) {
      chips.push(`<span class="stat-chip">${escapeHtml(iconStr)}</span>`);
    }

    if (typeof card.victory === "number") {
      chips.push(`<span class="stat-chip">胜利 ${card.victory}</span>`);
    }
    if (typeof card.vengeance === "number") {
      chips.push(`<span class="stat-chip">复仇 ${card.vengeance}</span>`);
    }
    if (tabooEntry && tabooEntry.deck_limit === 0) {
      chips.push(`<span class="badge badge-spoiler">禁限: 禁止</span>`);
    }
    return chips.join("");
  }

  function renderCardGridItem(card) {
    const pack = store.packByCode.get(card.pack_code);
    const encSet = card.encounter_code ? store.encSetByCode.get(card.encounter_code) : null;
    const tabooEntry = getTabooForCard(card.code, state.cardTaboo);
    const effXp = getEffectiveXp(card, tabooEntry);
    const activeText = (tabooEntry && tabooEntry.text_md_tpl) || card.text_md_tpl || card.real_text || "";
    const typeLabel = TYPE_META[card.type_code]?.split(" ")[0] || card.type_code;

    const xpBadge =
      typeof effXp === "number"
        ? `<span class="badge badge-xp">${effXp} XP${
            tabooEntry && tabooEntry.taboo_xp ? ` (${tabooEntry.taboo_xp > 0 ? "+" : ""}${tabooEntry.taboo_xp})` : ""
          }</span>`
        : "";

    const tabooBadge = tabooEntry
      ? `<span class="badge badge-taboo">禁限 v${escapeHtml(state.cardTaboo)}</span>`
      : "";

    const spoilerBadge = card.is_encounter
      ? `<span class="badge badge-spoiler">遭遇/剧透</span>`
      : "";

    const fallbackBadge = card.text_is_fallback_en
      ? `<span class="badge">暂无官中 · 英文</span>`
      : "";

    const cardTitle = card.name || card.real_name || card.code;
    const usage = !card.is_encounter && card.type_code !== "investigator" ? getCardUsage(card.code, null) : null;
    const usageBadge = usage
      ? `<span class="badge badge-usage" title="在可用该卡的本地牌组中出现率（按升级路线去重）">使用率 ${(usage.rate * 100).toFixed(1)}% (${usage.usedCount}/${usage.denomCount})</span>`
      : "";
    const extBadge =
      window.ArkhamLibraryExtensions?.strengthEnabled && window.ArkhamLibraryExtensions.renderCardBadges
        ? window.ArkhamLibraryExtensions.renderCardBadges(card)
        : "";

    return `
      <article class="ah-card ${getFactionClass(card)}" data-code="${escapeAttr(card.code)}">
        <div class="ah-card-top">
          <div class="ah-card-thumb-wrap${card.img_land ? " is-landscape" : ""}">
            ${renderCardArtImg(card.img, cardTitle, "ah-card-thumb")}
            ${card.img_b ? '<span class="thumb-ds-badge" title="双面卡牌">双面</span>' : ""}
          </div>
          <div class="ah-card-main">
            <div class="ah-card-head">
              <div class="ah-card-title-block">
                <h3 class="ah-card-title">
                  ${card.is_unique ? '<span class="unique-star" title="唯一卡牌">✦</span>' : ""}${escapeHtml(cardTitle)}
                </h3>
                <div class="ah-card-sub">
                  ${escapeHtml(card.real_name || "")}${card.subname ? ` · ${escapeHtml(card.subname)}` : ""}
                </div>
              </div>
              <div class="ah-card-badges">
                <span class="card-code">#${escapeHtml(card.code)}</span>
                ${xpBadge}
              </div>
            </div>

            <div class="ah-card-meta-row">
              <span class="badge badge-faction">${escapeHtml(getFactionLabel(card))}</span>
              <span class="badge">${escapeHtml(typeLabel)}</span>
              ${spoilerBadge}
              ${fallbackBadge}
              ${tabooBadge}
              ${usageBadge}
              ${extBadge}
            </div>

            ${card.traits ? `<div class="ah-card-traits">${escapeHtml(card.traits)}</div>` : ""}

            <div class="ah-card-stats">${renderCardStatsSummary(card, tabooEntry)}</div>
          </div>
        </div>

        <div class="ah-card-body">${renderRichMarkdown(activeText)}</div>

        <div class="ah-card-foot">
          <span>${escapeHtml(pack ? (pack.name || pack.real_name) : card.pack_code)}</span>
          <span>${encSet ? `遭遇组：${escapeHtml(encSet.name || encSet.real_name)}` : ""}</span>
        </div>
      </article>
    `;
  }

  function renderCardGallery(pageItems) {
    const cardsHtml = pageItems
      .map((card) => {
        const pack = store.packByCode.get(card.pack_code);
        const tabooEntry = getTabooForCard(card.code, state.cardTaboo);
        const effXp = getEffectiveXp(card, tabooEntry);
        const isFlipped = Boolean(card.img_b && state.flippedGallery.has(card.code));
        const activeImg = isFlipped ? card.img_b : card.img;
        const cardTitle = card.name || card.real_name || card.code;
        const typeLabel = TYPE_META[card.type_code]?.split(" ")[0] || card.type_code;

        return `
          <article class="gallery-card ${getFactionClass(card)}" data-code="${escapeAttr(card.code)}">
            <div class="gallery-card-frame${card.img_land ? " is-landscape" : ""}">
              ${renderCardArtImg(activeImg, `${cardTitle}${isFlipped ? " (背面)" : ""}`, "gallery-img")}
              ${
                card.img_b
                  ? `<button type="button" class="gallery-flip-btn${isFlipped ? " is-back" : ""}" data-flip-code="${escapeAttr(card.code)}" title="正反翻面">↻ ${isFlipped ? "正面" : "背面"}</button>`
                  : ""
              }
              ${isFlipped ? '<span class="gallery-side-pill">背面 Back</span>' : ""}
            </div>
            <div class="gallery-caption">
              <div class="gallery-caption-row">
                <h3 class="gallery-title">${card.is_unique ? '<span class="unique-star">✦</span>' : ""}${escapeHtml(cardTitle)}</h3>
                <span class="card-code">#${escapeHtml(card.code)}</span>
              </div>
              <div class="gallery-caption-meta">
                <span>${escapeHtml(getFactionLabel(card))} · ${escapeHtml(typeLabel)}</span>
                <span>${typeof effXp === "number" ? `${effXp} XP` : escapeHtml(pack ? (pack.name || pack.real_name) : card.pack_code)}</span>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
    return `<div class="card-gallery-grid">${cardsHtml}</div>`;
  }

  function renderCardTable(pageItems) {
    const rowsHtml = pageItems
      .map((card) => {
        const pack = store.packByCode.get(card.pack_code);
        const tabooEntry = getTabooForCard(card.code, state.cardTaboo);
        const effXp = getEffectiveXp(card, tabooEntry);
        const typeLabel = TYPE_META[card.type_code]?.split(" ")[0] || card.type_code;
        const cardTitle = card.name || card.real_name || card.code;
        const usage = !card.is_encounter && card.type_code !== "investigator" ? getCardUsage(card.code, null) : null;
        return `
          <tr class="${getFactionClass(card)}" data-code="${escapeAttr(card.code)}">
            <td><span class="card-code">${escapeHtml(card.code)}</span></td>
            <td>
              <div class="table-name-cell">
                <div class="table-thumb-wrap${card.img_land ? " is-landscape" : ""}">
                  ${renderCardArtImg(card.img, cardTitle, "table-thumb")}
                </div>
                <div>
                  <strong>${card.is_unique ? "✦ " : ""}${escapeHtml(cardTitle)}</strong>
                  <div class="muted-meta">${escapeHtml(card.real_name || "")}</div>
                </div>
              </div>
            </td>
            <td>${escapeHtml(getFactionLabel(card))}</td>
            <td>${escapeHtml(typeLabel)}</td>
            <td>${card.cost === -2 ? "X" : typeof card.cost === "number" ? card.cost : "-"}</td>
            <td>${typeof effXp === "number" ? `${effXp} XP` : "-"}</td>
            <td>${usage ? `${(usage.rate * 100).toFixed(1)}% (${usage.usedCount}/${usage.denomCount})` : "-"}</td>
            <td>${escapeHtml(card.traits || "-")}</td>
            <td>${escapeHtml(pack ? (pack.name || pack.real_name) : card.pack_code)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="card-table-wrap">
        <table class="card-table">
          <thead>
            <tr>
              <th>编号</th>
              <th>名称 (ZH / EN)</th>
              <th>职阶</th>
              <th>类型</th>
              <th>费用</th>
              <th>经验</th>
              <th>使用率</th>
              <th>特性</th>
              <th>扩充包</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderPagination(containerEl, totalItems, currentPage) {
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
    if (totalPages <= 1) {
      containerEl.innerHTML = "";
      return;
    }

    const pages = [];
    const addPage = (p) => {
      if (!pages.includes(p)) pages.push(p);
    };
    addPage(1);
    for (let p = Math.max(2, currentPage - 2); p <= Math.min(totalPages - 1, currentPage + 2); p++) {
      addPage(p);
    }
    addPage(totalPages);

    let html = `<button type="button" class="btn btn-xs" data-page="${currentPage - 1}" ${currentPage <= 1 ? "disabled" : ""}>上一页</button>`;
    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) {
        html += `<span class="muted-meta">…</span>`;
      }
      html += `<button type="button" class="btn btn-xs${p === currentPage ? " is-active" : ""}" data-page="${p}">${p}</button>`;
      prev = p;
    }
    html += `<button type="button" class="btn btn-xs" data-page="${currentPage + 1}" ${currentPage >= totalPages ? "disabled" : ""}>下一页</button>`;
    containerEl.innerHTML = html;
  }

  function renderCardsView() {
    const filtered = filterAndSortCards();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.cardPage > totalPages) state.cardPage = totalPages;
    if (state.cardPage < 1) state.cardPage = 1;

    const startIdx = (state.cardPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

    const summaryEl = document.getElementById("cards-result-summary");
    const noticeEl = document.getElementById("cards-spoiler-notice");
    const hiddenEncCount = store.data.meta?.encounter_count || store.cards.filter((c) => c.is_encounter).length;

    summaryEl.textContent = total
      ? `显示第 ${startIdx + 1}–${startIdx + pageItems.length} 张 / 共 ${total.toLocaleString()} 张匹配卡牌`
      : "没有符合当前筛选条件的卡牌";

    if (!state.spoilers) {
      noticeEl.hidden = false;
      noticeEl.className = "spoiler-badge-inline";
      noticeEl.textContent = `已隐藏 ${hiddenEncCount.toLocaleString()} 张遭遇/剧本剧透卡`;
    } else {
      noticeEl.hidden = false;
      noticeEl.className = "spoiler-badge-inline is-warning";
      noticeEl.textContent = "剧透模式已开启（包含遭遇与剧本卡牌）";
    }

    const container = document.getElementById("cards-container");
    if (!pageItems.length) {
      const mythosBlocked = !state.spoilers && state.cardFaction === "mythos";
      container.innerHTML = mythosBlocked
        ? `
          <div class="empty-state">
            <p><strong>神话遭遇卡牌当前处于剧透保护状态。</strong></p>
            <p>点击下方按钮开启【遭遇剧透开关】即可浏览全部 4,064 张剧本与遭遇卡牌。</p>
            <button type="button" class="btn btn-gold" id="inline-enable-spoilers">开启遭遇剧透并查看</button>
          </div>
        `
        : `<div class="empty-state"><p>未找到匹配卡牌，请尝试放宽关键词或筛选条件。</p></div>`;
    } else if (state.cardViewMode === "table") {
      container.innerHTML = renderCardTable(pageItems);
    } else if (state.cardViewMode === "gallery") {
      container.innerHTML = renderCardGallery(pageItems);
    } else {
      container.innerHTML = `<div class="card-grid">${pageItems.map(renderCardGridItem).join("")}</div>`;
    }

    renderPagination(document.getElementById("pagination-top"), total, state.cardPage);
    renderPagination(document.getElementById("pagination-bottom"), total, state.cardPage);
  }

  // ========================================================================
  // View 2: Investigators Library
  // ========================================================================

  function renderInvestigatorsView() {
    const baseList = state.invScope === "core" ? store.coreInvestigators : store.allInvestigators;
    const q = state.invSearch.trim().toLowerCase();

    const filtered = baseList.filter((inv) => {
      if (state.invFaction && inv.faction_code !== state.invFaction) return false;
      if (q && !inv._search.includes(q)) return false;
      return true;
    });

    document.getElementById("inv-count").textContent = `共 ${filtered.length} 位调查员`;

    const container = document.getElementById("investigators-container");
    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state"><p>未找到匹配的调查员。</p></div>';
      return;
    }

    // Group by faction in canonical order
    const groups = new Map();
    for (const inv of filtered) {
      const f = inv.faction_code || "neutral";
      if (!groups.has(f)) groups.set(f, []);
      groups.get(f).push(inv);
    }

    const htmlParts = [];
    for (const [factionCode, invs] of groups.entries()) {
      const fMeta = FACTION_META[factionCode] || { zh: factionCode, en: factionCode };
      htmlParts.push(`
        <section class="inv-faction-group fc-${escapeAttr(factionCode)}">
          <h2 class="inv-group-header">
            <span class="inv-group-dot"></span>
            <span>${escapeHtml(fMeta.zh)} · ${escapeHtml(fMeta.en)}</span>
            <span class="badge">${invs.length}</span>
          </h2>
          <div class="inv-grid">
            ${invs.map(renderInvestigatorCard).join("")}
          </div>
        </section>
      `);
    }
    container.innerHTML = htmlParts.join("");
  }

  function renderInvestigatorCard(inv) {
    const pack = store.packByCode.get(inv.pack_code);
    const sigCodes = store.invSignatures.get(inv.code) || [];
    const tabooHist = store.tabooHistoryByCode.get(inv.code) || [];

    const badges = [];
    if (inv.alternate_of_code || inv.cycle_code === "parallel") {
      badges.push('<span class="badge badge-taboo">平行调查员</span>');
    } else if (inv.alt_art_investigator) {
      badges.push('<span class="badge">异画/小说推广</span>');
    } else if (inv.duplicate_of_code) {
      badges.push('<span class="badge">新版重印</span>');
    }
    if (inv.is_encounter || inv.encounter_code) {
      badges.push('<span class="badge badge-spoiler">剧本特殊卡</span>');
    }
    if (tabooHist.length) {
      const latest = tabooHist[tabooHist.length - 1];
      badges.push(`<span class="badge badge-taboo">禁限表 v${escapeHtml(latest.taboo_version)}</span>`);
    }

    const sigChipsHtml = sigCodes.length
      ? sigCodes
          .map((code) => {
            const c = store.cardByCode.get(code);
            if (!c) return "";
            const isWeakness = c.subtype_code === "weakness" || c.subtype_code === "basicweakness";
            return `<button type="button" class="card-chip${isWeakness ? " is-encounter" : ""}" data-code="${escapeAttr(code)}">
              <span>${escapeHtml(c.name || c.real_name)}</span>
              <span class="muted-meta">#${escapeHtml(code)}</span>
            </button>`;
          })
          .join("")
      : '<span class="muted-meta">无绑定专属卡牌</span>';

    const invTitle = inv.name || inv.real_name || inv.code;
    const bannerArt = inv.img_pw || inv.img || inv.img_p || "";
    const bannerModeCls = inv.img_pw ? "is-wide-portrait" : (inv.img ? "is-card-face" : "is-portrait-crop");
    const bannerHtml = bannerArt
      ? `<button type="button" class="inv-art-banner ${bannerModeCls}" data-open-card="${escapeAttr(inv.code)}" title="点击查看调查员正反完整卡图">
           ${renderCardArtImg(bannerArt, `${invTitle} 立绘`, "inv-banner-img")}
           <span class="inv-art-hint">查看正反卡图</span>
         </button>`
      : "";

    return `
      <article class="inv-card ${getFactionClass(inv)}">
        ${bannerHtml}
        <div class="inv-card-head">
          <div>
            <h3 class="ah-card-title">
              ${inv.is_unique ? '<span class="unique-star">✦</span>' : ""}${escapeHtml(inv.name || inv.real_name)}
            </h3>
            <div class="ah-card-sub">${escapeHtml(inv.real_name || "")}${inv.subname ? ` · ${escapeHtml(inv.subname)}` : ""}</div>
          </div>
          <div class="ah-card-badges">
            <span class="card-code">#${escapeHtml(inv.code)}</span>
            <button type="button" class="btn btn-xs" data-open-card="${escapeAttr(inv.code)}">详情</button>
            ${!inv.is_encounter && !inv.encounter_code ? `<button type="button" class="btn btn-xs btn-gold" data-build-inv="${escapeAttr(inv.code)}">用此调查员组牌</button>` : ""}
          </div>
        </div>

        <div class="ah-card-meta-row">
          <span class="badge">${escapeHtml(pack ? (pack.name || pack.real_name) : inv.pack_code)}</span>
          ${badges.join("")}
        </div>

        ${inv.traits ? `<div class="ah-card-traits">${escapeHtml(inv.traits)}</div>` : ""}

        <div class="inv-stats-bar">
          <div class="inv-stat-box"><span class="lbl">意志</span><span class="val">${inv.skill_willpower ?? "-"}</span></div>
          <div class="inv-stat-box"><span class="lbl">智力</span><span class="val">${inv.skill_intellect ?? "-"}</span></div>
          <div class="inv-stat-box"><span class="lbl">战力</span><span class="val">${inv.skill_combat ?? "-"}</span></div>
          <div class="inv-stat-box"><span class="lbl">敏捷</span><span class="val">${inv.skill_agility ?? "-"}</span></div>
          <div class="inv-stat-box"><span class="lbl">生命</span><span class="val">${inv.health ?? "-"}</span></div>
          <div class="inv-stat-box"><span class="lbl">神志</span><span class="val">${inv.sanity ?? "-"}</span></div>
        </div>

        <div class="inv-section-box">
          <h4>调查员正面能力 &amp; 旧印</h4>
          <div>${renderRichMarkdown(inv.text_md_tpl || inv.real_text || "")}</div>
        </div>

        ${
          inv.back_text_md_tpl || inv.real_back_text
            ? `<div class="inv-section-box">
                 <h4>背面 · 牌库构筑需求与选项</h4>
                 <div>${renderRichMarkdown(inv.back_text_md_tpl || inv.real_back_text)}</div>
               </div>`
            : ""
        }

        <div class="inv-section-box">
          <h4>专属支援与专属弱点</h4>
          <div class="sig-chips">${sigChipsHtml}</div>
        </div>
      </article>
    `;
  }

  // ========================================================================
  // View 3: Keywords Encyclopedia
  // ========================================================================

  function renderKeywordsView() {
    const q = state.kwSearch.trim().toLowerCase();
    const cat = state.kwCategory;

    const filtered = store.keywords.filter((kw) => {
      if (cat && kw.category !== cat) return false;
      if (q) {
        const hay = [
          kw.slug,
          kw.name_zh,
          kw.name_en,
          ...(kw.aliases_zh || []),
          kw.summary_zh,
          kw.rules_zh,
          kw.season2_notes,
          kw.pitfalls_zh
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById("kw-count").textContent = `共 ${filtered.length} 个词条`;
    const container = document.getElementById("keywords-container");

    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state"><p>没有匹配的关键词词条。</p></div>';
      return;
    }

    const catMap = new Map(store.kwCategories.map((c) => [c.id, c.name_zh]));

    container.innerHTML = filtered
      .map((kw) => {
        const cards = store.kwCardsMap.get(kw.slug) || [];
        const playerCards = cards.filter((c) => !c.is_encounter);
        const encCards = cards.filter((c) => c.is_encounter);

        const playerChips = playerCards.slice(0, 18).map((c) =>
          `<button type="button" class="card-chip" data-code="${escapeAttr(c.code)}">${escapeHtml(c.name || c.real_name)} <span class="muted-meta">#${escapeHtml(c.code)}</span></button>`
        ).join("");

        let encSection = "";
        if (encCards.length) {
          if (!state.spoilers) {
            encSection = `
              <div class="kw-cards-spoiler-note">
                <span>另含 ${encCards.length} 张剧本/遭遇卡牌（剧透已隐藏）</span>
                <button type="button" class="btn btn-xs" id="kw-enable-spoilers">开启剧透开关</button>
              </div>
            `;
          } else {
            const encChips = encCards.slice(0, 18).map((c) =>
              `<button type="button" class="card-chip is-encounter" data-code="${escapeAttr(c.code)}">${escapeHtml(c.name || c.real_name)} <span class="muted-meta">#${escapeHtml(c.code)}</span></button>`
            ).join("");
            encSection = `<div class="sig-chips">${encChips}</div>`;
          }
        }

        const aliasesHtml = (kw.aliases_zh || []).length
          ? `<div class="kw-aliases">${kw.aliases_zh.map((a) => `<span class="alias-chip">${escapeHtml(a)}</span>`).join("")}</div>`
          : "";

        return `
          <article class="kw-entry-card${state.kwHighlightSlug === kw.slug ? " is-highlighted" : ""}" id="kw-entry-${escapeAttr(kw.slug)}">
            <div class="kw-entry-head">
              <div>
                <h3>${escapeHtml(kw.name_zh)} <span class="muted-meta">· ${escapeHtml(kw.name_en)}</span></h3>
                ${kw.introduced_in ? `<div class="muted-meta">首次登场：${escapeHtml(kw.introduced_in)}</div>` : ""}
              </div>
              <span class="badge">${escapeHtml(catMap.get(kw.category) || kw.category)}</span>
            </div>

            ${aliasesHtml}

            ${kw.summary_zh ? `<div class="rule-summary-box">${escapeHtml(kw.summary_zh)}</div>` : ""}

            <div class="ah-card-body">${renderRichMarkdown(kw.rules_zh)}</div>

            ${kw.season2_notes ? `<div class="kw-callout is-s2"><strong>第二季 / FAQ 说明：</strong>${renderRichMarkdown(kw.season2_notes)}</div>` : ""}
            ${kw.pitfalls_zh ? `<div class="kw-callout is-pitfall"><strong>结算提示与常见误区：</strong>${renderRichMarkdown(kw.pitfalls_zh)}</div>` : ""}

            ${
              (kw.related_keywords || []).length || (kw.related_rules || []).length
                ? `<div class="ah-card-meta-row">
                     ${(kw.related_keywords || []).map((rk) => {
                       const rkw = store.kwBySlug.get(rk);
                       return rkw ? `<button type="button" class="kw-pill" data-kw="${escapeAttr(rk)}">${escapeHtml(rkw.name_zh)}</button>` : "";
                     }).join("")}
                     ${(kw.related_rules || []).map((rr) => {
                       const rule = store.ruleById.get(rr);
                       return `<button type="button" class="rule-link" data-rule="${escapeAttr(rr)}">${escapeHtml(rule ? rule.title_zh : rr)}</button>`;
                     }).join("")}
                   </div>`
                : ""
            }

            <div class="inv-section-box">
              <h4>关联卡牌 (玩家 ${playerCards.length} · 遭遇 ${encCards.length})</h4>
              ${playerChips ? `<div class="sig-chips" style="margin-bottom:6px;">${playerChips}</div>` : '<div class="muted-meta">暂无玩家卡牌</div>'}
              ${encSection}
              ${cards.length ? `<div style="margin-top:8px;"><button type="button" class="btn btn-xs" data-filter-by-kw="${escapeAttr(kw.slug)}">在卡牌图鉴中筛选全部 (${cards.length})</button></div>` : ""}
            </div>
          </article>
        `;
      })
      .join("");

    if (state.kwHighlightSlug) {
      const targetEl = document.getElementById(`kw-entry-${state.kwHighlightSlug}`);
      if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // ========================================================================
  // View 4: Rules Reference (mirrors arkhamdb.com/rules)
  // ========================================================================

  function buildRulesControls() {
    const alphaBar = document.getElementById("rules-alpha-bar");
    const letters = ["导论", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), "附录"];
    alphaBar.innerHTML = letters
      .map((l) => `<button type="button" class="alpha-btn" data-alpha="${escapeAttr(l)}">${escapeHtml(l)}</button>`)
      .join("");

    const toc = document.getElementById("rules-toc");
    const intro = store.rules.filter((r) => r.section === "intro");
    const glossary = store.rules.filter((r) => r.section === "glossary");
    const appendix = store.rules.filter((r) => r.section === "appendix");

    const renderGroup = (label, list) => {
      if (!list.length) return "";
      const items = list
        .map((r) => {
          const key = r.slug || r.id;
          return `<button type="button" class="toc-item lvl-${r.level || 2}" data-rule-slug="${escapeAttr(key)}" data-rule-id="${escapeAttr(r.id)}">${escapeHtml(r.title_zh || r.title_en)}</button>`;
        })
        .join("");
      return `<div class="toc-group-label">${escapeHtml(label)}</div>${items}`;
    };

    toc.innerHTML =
      renderGroup("导论 · Introduction", intro) +
      renderGroup("术语表 · Glossary (A–Z)", glossary) +
      renderGroup("附录 · Appendices I–IV", appendix);

    // Pick initial default rule
    if (!state.activeRuleId && store.rules.length) {
      const firstRule = store.rules.find((r) => r.id === "The_Thing_That_Should_Not_Be") || store.rules[0];
      state.activeRuleId = firstRule.slug || firstRule.id;
    }
    document.getElementById("rules-count").textContent = `共 ${store.rules.length} 条官方规则`;
  }

  function resolveRuleEntry(idOrSlug) {
    if (!idOrSlug) return null;
    if (store.ruleBySlug.has(idOrSlug)) return store.ruleBySlug.get(idOrSlug);
    if (store.ruleById.has(idOrSlug)) return store.ruleById.get(idOrSlug);
    const lower = String(idOrSlug).toLowerCase();
    for (const r of store.rules) {
      if ((r.id && r.id.toLowerCase() === lower) || (r.slug && r.slug.toLowerCase() === lower)) {
        return r;
      }
    }
    return null;
  }

  function openRuleById(idOrSlug, pushHistory = true) {
    const entry = resolveRuleEntry(idOrSlug);
    if (!entry) return;
    if (pushHistory && state.activeRuleId && state.activeRuleId !== (entry.slug || entry.id)) {
      state.ruleHistory.push(state.activeRuleId);
      if (state.ruleHistory.length > 30) state.ruleHistory.shift();
    }
    state.rulesSearch = "";
    document.getElementById("rules-search").value = "";
    document.getElementById("rules-search-clear").hidden = true;
    state.activeRuleId = entry.slug || entry.id;
    if (state.activeTab !== "rules") {
      switchTab("rules");
    } else {
      renderRulesView();
    }
    document.getElementById("rules-content").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderRulesView() {
    const backBtn = document.getElementById("rule-history-back");
    backBtn.disabled = state.ruleHistory.length === 0;

    // Highlight active TOC item
    document.querySelectorAll(".toc-item").forEach((btn) => {
      const active = btn.dataset.ruleSlug === state.activeRuleId || btn.dataset.ruleId === state.activeRuleId;
      btn.classList.toggle("is-active", active);
    });

    const contentEl = document.getElementById("rules-content");
    const q = state.rulesSearch.trim().toLowerCase();

    if (q) {
      const hits = store.rules.filter((r) => {
        const hay = [r.title_zh, r.title_en, r.summary_zh, r.body_md_zh, r.season2_notes, r.id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
      document.getElementById("rules-count").textContent = `找到 ${hits.length} 条匹配规则`;

      if (!hits.length) {
        contentEl.innerHTML = '<div class="empty-state"><p>没有匹配该关键词的规则条目。</p></div>';
        return;
      }

      contentEl.innerHTML = `
        <div class="rule-article-head">
          <div class="rule-breadcrumb">全文检索结果 · ${hits.length} 条</div>
          <h2>搜索：“${escapeHtml(state.rulesSearch)}”</h2>
        </div>
        <div class="rule-search-hits">
          ${hits
            .slice(0, 60)
            .map((r) => {
              const key = r.slug || r.id;
              return `
                <div class="rule-hit-card" data-jump-rule="${escapeAttr(key)}">
                  <div class="ah-card-meta-row" style="margin-bottom:4px;">
                    <span class="badge">${escapeHtml(r.section || "")}</span>
                    ${r.letter ? `<span class="badge">${escapeHtml(r.letter)}</span>` : ""}
                    <span class="muted-meta">${escapeHtml(r.title_en || "")}</span>
                  </div>
                  <strong>${escapeHtml(r.title_zh || r.title_en)}</strong>
                  <div class="muted-meta" style="margin-top:4px;">${escapeHtml((r.summary_zh || r.body_md_zh || "").replace(/\{\{[^}]+\}\}/g, "").slice(0, 140))}…</div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
      return;
    }

    document.getElementById("rules-count").textContent = `共 ${store.rules.length} 条官方规则`;
    const active = resolveRuleEntry(state.activeRuleId) || store.rules[0];
    if (!active) {
      contentEl.innerHTML = '<div class="empty-state"><p>暂无规则数据。</p></div>';
      return;
    }

    const activeKey = active.slug || active.id;
    const children = store.ruleChildren.get(activeKey) || [];

    const renderKwLinks = (r) => {
      const kws = r.related_keywords || [];
      if (!kws.length) return "";
      return `
        <div class="ah-card-meta-row" style="margin-top:12px;">
          <span class="muted-meta">关联关键词：</span>
          ${kws
            .map((slug) => {
              const kw = store.kwBySlug.get(slug);
              return kw
                ? `<button type="button" class="kw-pill" data-kw="${escapeAttr(slug)}">${escapeHtml(kw.name_zh)}</button>`
                : "";
            })
            .join("")}
        </div>
      `;
    };

    const isTimingEntry =
      active.id === "Phase_Sequence_Timing" ||
      active.id === "Skill_Test_Timing" ||
      active.section === "appendix";

    const childrenHtml = children.length
      ? `<div class="rule-subentries">
           ${children
             .map(
               (ch) => `
                 <section class="rule-subentry-card" id="rule-sub-${escapeAttr(ch.slug || ch.id)}">
                   <h3>${escapeHtml(ch.title_zh || ch.title_en)} <span class="muted-meta">· ${escapeHtml(ch.title_en || "")}</span></h3>
                   <div class="rule-body-md">${renderRichMarkdown(ch.body_md_zh, { timingChart: isTimingEntry })}</div>
                   ${ch.season2_notes ? `<div class="kw-callout is-s2" style="margin-top:8px;"><strong>第二季 / FAQ 说明：</strong>${renderRichMarkdown(ch.season2_notes)}</div>` : ""}
                 </section>
               `
             )
             .join("")}
         </div>`
      : "";

    contentEl.innerHTML = `
      <div class="rule-article-head">
        <div class="rule-breadcrumb">
          ${escapeHtml(active.section === "intro" ? "导论" : active.section === "appendix" ? "附录" : `术语表 · ${active.letter || ""}`)}
          ${active.parent_section ? ` › ${escapeHtml(active.parent_section)}` : ""}
        </div>
        <h2>${escapeHtml(active.title_zh || active.title_en)}</h2>
        <p class="rule-en-title">${escapeHtml(active.title_en || "")} · <code>#${escapeHtml(active.id)}</code></p>
      </div>

      ${active.summary_zh ? `<div class="rule-summary-box">${escapeHtml(active.summary_zh)}</div>` : ""}

      <div class="rule-body-md">${renderRichMarkdown(active.body_md_zh, { timingChart: isTimingEntry })}</div>

      ${
        active.season2_notes
          ? `<div class="kw-callout is-s2" style="margin-top:14px;"><strong>第二季 / FAQ v2.5 补充：</strong>${renderRichMarkdown(active.season2_notes)}</div>`
          : ""
      }

      ${renderKwLinks(active)}
      ${childrenHtml}
    `;
  }

  // ========================================================================
  // View 5: Taboo List
  // ========================================================================

  function classifyTabooEntry(entry) {
    if (entry.deck_limit === 0) return "forbidden";
    if (typeof entry.taboo_xp === "number") {
      if (entry.taboo_xp > 0) return "chained";
      if (entry.taboo_xp < 0) return "unchained";
    }
    return "mutated";
  }

  function renderTabooView() {
    const ver = state.tabooVersion;
    const entries = store.tabooListByVer.get(ver) || [];
    const kindFilter = state.tabooKind;
    const factionFilter = state.tabooFaction;
    const q = state.tabooSearch.trim().toLowerCase();

    document.querySelectorAll(".taboo-ver-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.ver === ver);
    });

    const filtered = entries.filter((entry) => {
      const base = store.cardByCode.get(entry.code) || entry;
      const kind = classifyTabooEntry(entry);
      if (kindFilter && kind !== kindFilter) return false;
      if (factionFilter && (base.faction_code || entry.faction_code) !== factionFilter) return false;
      if (q) {
        const hay = [
          entry.code,
          base.name,
          base.real_name,
          entry.taboo_text_change,
          entry.real_taboo_text_change,
          entry.text_md_tpl,
          entry.text
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById("taboo-summary").textContent =
      `v${ver} 共收录 ${entries.length} 项改动 · 当前显示 ${filtered.length} 项`;

    const container = document.getElementById("taboo-container");
    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state"><p>当前版本下没有符合筛选条件的禁限卡牌。</p></div>';
      return;
    }

    container.innerHTML = filtered
      .map((entry) => {
        const base = store.cardByCode.get(entry.code) || entry;
        const kind = classifyTabooEntry(entry);
        const baseXp = base.xp;
        const tabooXp = entry.taboo_xp;
        const effXp = getEffectiveXp(base, entry);

        let deltaPill = "";
        if (kind === "forbidden") {
          deltaPill = `<span class="xp-delta is-forbidden">禁止 (Forbidden)</span>`;
        } else if (kind === "chained") {
          deltaPill = `<span class="xp-delta is-chained">+${tabooXp} XP (${baseXp ?? 0} → ${effXp})</span>`;
        } else if (kind === "unchained") {
          deltaPill = `<span class="xp-delta is-unchained">${tabooXp} XP (${baseXp ?? 0} → ${effXp})</span>`;
        } else {
          deltaPill = `<span class="xp-delta is-mutated">变异 (Mutated)</span>`;
        }

        const changeNote = entry.taboo_text_change || entry.real_taboo_text_change || "";
        const alteredText = entry.text_md_tpl || entry.text || "";
        const tabooTitle = base.name || entry.name || base.real_name || entry.code;

        return `
          <article class="taboo-card ${getFactionClass(base)}" data-taboo-code="${escapeAttr(entry.code)}" data-taboo-ver="${escapeAttr(ver)}">
            <div class="taboo-card-top">
              <div class="taboo-thumb-wrap${base.img_land ? " is-landscape" : ""}">
                ${renderCardArtImg(base.img, tabooTitle, "taboo-thumb")}
              </div>
              <div class="taboo-card-main">
                <div class="ah-card-head">
                  <div>
                    <h3 class="ah-card-title">${escapeHtml(tabooTitle)}</h3>
                    <div class="ah-card-sub">${escapeHtml(base.real_name || entry.real_name || "")}</div>
                  </div>
                  <div class="ah-card-badges">
                    <span class="card-code">#${escapeHtml(entry.code)}</span>
                    ${deltaPill}
                  </div>
                </div>

                <div class="ah-card-meta-row">
                  <span class="badge badge-faction">${escapeHtml(getFactionLabel(base))}</span>
                  <span class="badge">${escapeHtml(TYPE_META[base.type_code]?.split(" ")[0] || base.type_code || "")}</span>
                </div>
              </div>
            </div>

            ${changeNote ? `<div class="kw-callout is-pitfall">${renderRichMarkdown(changeNote)}</div>` : ""}
            ${
              alteredText && (kind === "mutated" || Boolean(changeNote))
                ? `<div class="ah-card-body">${renderRichMarkdown(alteredText)}</div>`
                : ""
            }
          </article>
        `;
      })
      .join("");
  }

  // ========================================================================
  // Card Detail Modal
  // ========================================================================

  function openCardModal(code, opts = {}) {
    const card = store.cardByCode.get(code);
    if (!card) return;

    state.modalCode = code;
    state.modalSide = "front";
    if (opts.tabooVersion) {
      state.modalTabooVersion = opts.tabooVersion;
    } else if (state.activeTab === "cards") {
      state.modalTabooVersion = state.cardTaboo;
    } else if (state.activeTab === "taboo") {
      state.modalTabooVersion = state.tabooVersion;
    } else if (
      state.activeTab === "decks" &&
      window.ArkhamDeckBuilder &&
      typeof window.ArkhamDeckBuilder.getActiveTabooVersion === "function"
    ) {
      state.modalTabooVersion = window.ArkhamDeckBuilder.getActiveTabooVersion() || "off";
    } else {
      state.modalTabooVersion = "off";
    }

    if (Array.isArray(opts.listCodes) && opts.listCodes.length) {
      state.modalListCodes = opts.listCodes;
    } else if (state.activeTab === "cards" && state.filteredCards.length) {
      state.modalListCodes = state.filteredCards.map((c) => c.code);
    } else {
      state.modalListCodes = [code];
    }

    const modal = document.getElementById("card-modal");
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    renderCardModal();
  }

  function closeCardModal() {
    const modal = document.getElementById("card-modal");
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    state.modalCode = "";
  }

  function getRelatedUpgradeCards(card) {
    if (!card || card.is_encounter || card.type_code === "investigator") {
      return { items: [], hasXpUpgrades: false, slotCounts: new Map() };
    }
    const realName = String(card.real_name || "").trim().toLowerCase();
    if (!realName) {
      return { items: [], hasXpUpgrades: false, slotCounts: new Map() };
    }
    const matches = store.cards.filter((c) => {
      if (c.is_encounter || c.type_code !== card.type_code) return false;
      if (String(c.real_name || "").trim().toLowerCase() !== realName) return false;
      if (c.duplicate_of_code && c.code !== card.code) return false;
      if (card.duplicate_of_code && c.code === card.duplicate_of_code) return false;
      return true;
    });
    if (matches.length <= 1) {
      return { items: [], hasXpUpgrades: false, slotCounts: new Map() };
    }
    matches.sort((a, b) => {
      const xa = typeof a.xp === "number" ? a.xp : -1;
      const xb = typeof b.xp === "number" ? b.xp : -1;
      if (xa !== xb) return xa - xb;
      return String(a.code || "").localeCompare(String(b.code || ""));
    });
    const distinctXp = new Set(matches.filter((c) => typeof c.xp === "number").map((c) => c.xp));
    const slotCounts = new Map();
    for (const c of matches) {
      const k = `${typeof c.xp === "number" ? c.xp : "none"}||${c.subname || ""}`;
      slotCounts.set(k, (slotCounts.get(k) || 0) + 1);
    }
    return { items: matches, hasXpUpgrades: distinctXp.size > 1, slotCounts };
  }

  function renderCardModal() {
    const card = store.cardByCode.get(state.modalCode);
    if (!card) return;

    const idx = state.modalListCodes.indexOf(card.code);
    document.getElementById("modal-prev-btn").disabled = idx <= 0;
    document.getElementById("modal-next-btn").disabled = idx < 0 || idx >= state.modalListCodes.length - 1;

    document.querySelectorAll("[data-modal-lang]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.modalLang === state.modalLang);
    });

    const pack = store.packByCode.get(card.pack_code);
    const cycle = store.cycleByCode.get(card.cycle_code);
    const encSet = card.encounter_code ? store.encSetByCode.get(card.encounter_code) : null;
    const tabooHist = store.tabooHistoryByCode.get(card.code) || [];
    const activeTaboo = getTabooForCard(card.code, state.modalTabooVersion);
    const effXp = getEffectiveXp(card, activeTaboo);

    const lang = state.modalLang;
    const frontZh = (activeTaboo && activeTaboo.text_md_tpl) || card.text_md_tpl || card.real_text || "";
    const frontEn = (activeTaboo && activeTaboo.real_text) || card.real_text || "";
    const backZh = card.back_text_md_tpl || card.real_back_text || "";
    const backEn = card.real_back_text || "";
    const custZh = (activeTaboo && activeTaboo.customization_text_md_tpl) || card.customization_text_md_tpl || card.real_customization_text || "";
    const custEn = (activeTaboo && activeTaboo.real_customization_text) || card.real_customization_text || "";

    const renderDualBlock = (title, zhStr, enStr) => {
      if (!zhStr && !enStr) return "";
      let inner = "";
      if (lang === "zh") inner = renderRichMarkdown(zhStr || enStr);
      else if (lang === "en") inner = renderRichMarkdown(enStr || zhStr, { isEnglish: true });
      else {
        inner = `
          <div>${renderRichMarkdown(zhStr || enStr)}</div>
          ${enStr ? `<hr><div>${renderRichMarkdown(enStr, { isEnglish: true })}</div>` : ""}
        `;
      }
      return `<div class="modal-text-block"><h4>${escapeHtml(title)}</h4>${inner}</div>`;
    };

    const tabooSection = tabooHist.length
      ? `<div class="modal-taboo-box">
           <div class="ah-card-meta-row" style="justify-content:space-between; margin-bottom:6px;">
             <strong>禁限表记录 (${tabooHist.length} 个版本)</strong>
             <select id="modal-taboo-select" style="width:auto; padding:4px 8px; font-size:0.8rem;">
               <option value="off"${state.modalTabooVersion === "off" ? " selected" : ""}>关闭禁限表 (原版)</option>
               ${tabooHist
                 .map(
                   (t) =>
                     `<option value="${escapeAttr(t.taboo_version)}"${
                       state.modalTabooVersion === t.taboo_version ? " selected" : ""
                     }>v${escapeHtml(t.taboo_version)}${
                       t.taboo_xp ? ` (${t.taboo_xp > 0 ? "+" : ""}${t.taboo_xp} XP)` : ""
                     }${t.deck_limit === 0 ? " [禁止]" : ""}</option>`
                 )
                 .join("")}
             </select>
           </div>
           ${
             activeTaboo
               ? `<div class="muted-meta" style="color:#ffd89c;">
                    ${activeTaboo.taboo_text_change ? renderRichMarkdown(activeTaboo.taboo_text_change) : ""}
                    ${activeTaboo.taboo_xp != null ? `经验值调整：${activeTaboo.taboo_xp > 0 ? "+" : ""}${activeTaboo.taboo_xp} XP（当前总计 ${effXp} XP）` : ""}
                    ${activeTaboo.deck_limit === 0 ? "本卡牌在该版本禁限表中被禁止使用。" : ""}
                  </div>`
               : `<div class="muted-meta">选择上方下拉版本即可预览该卡牌在对应禁限表下的改动。</div>`
           }
         </div>`
      : "";

    const kwChipsHtml = (card._allKw || []).length
      ? `<div class="ah-card-meta-row">
           <span class="muted-meta">关键词与标识：</span>
           ${card._allKw
             .map((slug) => {
               const kw = store.kwBySlug.get(slug);
               return kw
                 ? `<button type="button" class="kw-pill" data-kw="${escapeAttr(slug)}">${escapeHtml(kw.name_zh)}</button>`
                 : "";
             })
             .join("")}
         </div>`
      : "";

    const backLinkCard = card.back_link_id ? store.cardByCode.get(card.back_link_id) : null;
    const backLinkHtml = backLinkCard
      ? `<button type="button" class="btn btn-sm" data-code="${escapeAttr(backLinkCard.code)}" style="align-self:flex-start;">
           查看关联背面卡牌：${escapeHtml(backLinkCard.name || backLinkCard.real_name)} (#${escapeHtml(backLinkCard.code)})
         </button>`
      : "";

    const cardTitle = card.name || card.real_name || card.code;
    const hasBackArt = Boolean(card.img_b);
    const activeSide = hasBackArt ? state.modalSide : "front";

    const artControlsHtml = hasBackArt
      ? `<div class="modal-art-controls" role="group" aria-label="正反面切换">
           <button type="button" class="seg-btn${activeSide === "front" ? " is-active" : ""}" data-modal-side="front">正面 Front</button>
           <button type="button" class="seg-btn${activeSide === "back" ? " is-active" : ""}" data-modal-side="back">背面 Back</button>
           <button type="button" class="seg-btn${activeSide === "both" ? " is-active" : ""}" data-modal-side="both">并排对比</button>
         </div>`
      : "";

    let artStageHtml = "";
    if (activeSide === "both" && hasBackArt) {
      artStageHtml = `
        <div class="modal-art-pair">
          <figure class="modal-art-figure">
            <img class="modal-art-img" src="${escapeAttr(assetUrl(card.img))}"${artRelAttr(card.img)} alt="${escapeAttr(cardTitle + " 正面")}" data-lightbox-src="${escapeAttr(card.img)}" data-lightbox-alt="${escapeAttr(cardTitle + " (#" + card.code + ") · 正面")}">
            <figcaption>正面 Front</figcaption>
          </figure>
          <figure class="modal-art-figure">
            <img class="modal-art-img" src="${escapeAttr(assetUrl(card.img_b))}"${artRelAttr(card.img_b)} alt="${escapeAttr(cardTitle + " 背面")}" data-lightbox-src="${escapeAttr(card.img_b)}" data-lightbox-alt="${escapeAttr(cardTitle + " (#" + card.code + ") · 背面")}">
            <figcaption>${escapeHtml(card.back_name ? `背面 · ${card.back_name}` : "背面 Back")}</figcaption>
          </figure>
        </div>
      `;
    } else {
      const showImg = activeSide === "back" && hasBackArt ? card.img_b : card.img;
      const sideLabel = activeSide === "back" && hasBackArt ? "背面" : "正面";
      artStageHtml = showImg
        ? `<img class="modal-art-img" src="${escapeAttr(assetUrl(showImg))}"${artRelAttr(showImg)} alt="${escapeAttr(cardTitle + " " + sideLabel)}" data-lightbox-src="${escapeAttr(showImg)}" data-lightbox-alt="${escapeAttr(cardTitle + " (#" + card.code + ") · " + sideLabel)}">`
        : `<div class="art-fallback-box modal-art-fallback"><span>暂无卡图</span></div>`;
    }

    const artColHtml = `
      <div class="modal-art-col">
        ${artControlsHtml}
        <div class="modal-art-stage${card.img_land ? " is-landscape" : ""}">
          ${artStageHtml}
        </div>
        <div class="modal-art-hint">点击卡图放大原图${hasBackArt ? " · 按 F 键快速翻面" : ""}</div>
      </div>
    `;

    const body = document.getElementById("card-modal-body");
    const isPlayerNonInv = !card.is_encounter && card.type_code !== "investigator";
    const usage = isPlayerNonInv ? getCardUsage(card.code, null) : null;
    const usageSection = isPlayerNonInv
      ? usage
        ? `<div class="modal-usage-box">
             <div class="ah-card-meta-row" style="justify-content:space-between;">
               <strong>本地卡组使用率（去重 ${usage.global.totalLineages} 条构筑路线）</strong>
               <span class="badge badge-usage">${(usage.rate * 100).toFixed(1)}% (${usage.usedCount}/${usage.denomCount} 可用牌组)</span>
             </div>
             <div class="muted-meta" style="margin-top:4px;">
               全局占比：${(usage.global.globalRate * 100).toFixed(1)}% · 平均带入：${usage.avgCopies > 0 ? usage.avgCopies.toFixed(2) : "0"} 张/副
               ${
                 usage.global.topInvestigators.length
                   ? ` · 常用调查员：${usage.global.topInvestigators
                       .slice(0, 4)
                       .map((t) => {
                         const ic = store.cardByCode.get(t.invCode);
                         return `${escapeHtml(ic ? ic.name : t.invCode)} (${t.count}/${t.invLineages})`;
                       })
                       .join("、")}`
                   : ""
               }
             </div>
           </div>`
        : `<div class="modal-usage-box muted-meta">尚无本地牌组记录，可在「牌组工坊」新建或导入牌组后查看此卡使用率。</div>`
      : "";

    const extModalSection =
      window.ArkhamLibraryExtensions?.strengthEnabled && window.ArkhamLibraryExtensions.renderModalSection
        ? window.ArkhamLibraryExtensions.renderModalSection(card)
        : "";

    const relUpgrades = getRelatedUpgradeCards(card);
    const relatedUpgradesSection = relUpgrades.items.length > 1
      ? `<div class="modal-upgrades-box">
           <div class="modal-upgrades-head">
             <strong>${relUpgrades.hasXpUpgrades ? "同名升级 / 等级版本" : "同名不同版本"}</strong>
             <span class="modal-upgrades-count">共 ${relUpgrades.items.length} 个版本</span>
           </div>
           <div class="modal-upgrades-list">
             ${relUpgrades.items
               .map((rc) => {
                 const isCurrent = rc.code === card.code;
                 const xpLabel = typeof rc.xp === "number"
                   ? `${rc.xp} XP`
                   : (rc.cycle_code === "parallel" || String(rc.code).startsWith("90") ? "平行/进阶" : "原版");
                 const dupKey = `${typeof rc.xp === "number" ? rc.xp : "none"}||${rc.subname || ""}`;
                 const needPack = (relUpgrades.slotCounts.get(dupKey) || 0) > 1;
                 const rcPack = needPack ? store.packByCode.get(rc.pack_code) : null;
                 const packShort = rcPack ? (rcPack.name || rcPack.real_name || rc.pack_code) : "";
                 const tip = `${rc.name || rc.real_name}${rc.subname ? ` · ${rc.subname}` : ""} (#${rc.code})`;
                 return `<button type="button" class="modal-upgrade-pill${isCurrent ? " is-active" : ""}" data-code="${escapeAttr(rc.code)}"${isCurrent ? ' aria-current="true"' : ""} title="${escapeAttr(tip)}">
                   <span class="modal-upgrade-xp">${escapeHtml(xpLabel)}</span>
                   ${rc.subname ? `<span class="modal-upgrade-sub">${escapeHtml(rc.subname)}</span>` : ""}
                   ${packShort ? `<span class="modal-upgrade-pack">${escapeHtml(packShort)}</span>` : ""}
                   <span class="modal-upgrade-code">#${escapeHtml(rc.code)}</span>
                 </button>`;
               })
               .join("")}
           </div>
         </div>`
      : "";

    body.innerHTML = `
      <div class="modal-split${activeSide === "both" ? " is-both" : ""}${card.img_land ? " is-landscape-art" : ""}">
        ${artColHtml}
        <div class="modal-info-col">
          <div class="modal-card-header ${getFactionClass(card)}">
            <div class="ah-card-meta-row" style="margin-bottom:6px;">
              <span class="card-code">#${escapeHtml(card.code)}</span>
              <span class="badge badge-faction">${escapeHtml(getFactionLabel(card))}</span>
              <span class="badge">${escapeHtml(TYPE_META[card.type_code] || card.type_code)}</span>
              ${typeof effXp === "number" ? `<span class="badge badge-xp">${effXp} XP</span>` : ""}
              ${card.is_encounter ? '<span class="badge badge-spoiler">遭遇/剧本卡</span>' : ""}
              ${card.text_is_fallback_en ? '<span class="badge">暂无官中 · 英文</span>' : ""}
              ${card.permanent ? '<span class="badge">永久</span>' : ""}
              ${card.exceptional ? '<span class="badge">卓越</span>' : ""}
              ${card.myriad ? '<span class="badge">多重</span>' : ""}
              ${card.exile ? '<span class="badge">放逐</span>' : ""}
            </div>
            <h2 id="modal-card-title">${card.is_unique ? '<span class="unique-star">✦</span>' : ""}${escapeHtml(cardTitle)}</h2>
            <div class="ah-card-sub">
              ${escapeHtml(card.real_name || "")}${card.subname ? ` · ${escapeHtml(card.subname)}` : ""}${card.real_subname ? ` (${escapeHtml(card.real_subname)})` : ""}
            </div>
            <div class="muted-meta" style="margin-top:4px;">
              循环：${escapeHtml(cycle ? (cycle.name || cycle.real_name) : card.cycle_code || "-")} ·
              扩充包：${escapeHtml(pack ? (pack.name || pack.real_name) : card.pack_code || "-")}
              ${encSet ? ` · 遭遇组：${escapeHtml(encSet.name || encSet.real_name)}` : ""}
            </div>
          </div>

          ${card.traits ? `<div class="ah-card-traits">特性：${escapeHtml(card.traits)}${card.real_traits ? ` (${escapeHtml(card.real_traits)})` : ""}</div>` : ""}

          <div class="ah-card-stats">${renderCardStatsSummary(card, activeTaboo)}</div>

          ${relatedUpgradesSection}
          ${usageSection}
          ${extModalSection}
          ${tabooSection}

          ${renderDualBlock("正面规则文本 · Front Text", frontZh, frontEn)}
          ${renderDualBlock(card.back_name ? `背面 · ${card.back_name}` : "背面文本 · Back Text", backZh, backEn)}
          ${renderDualBlock("定制选项 · Customization Options", custZh, custEn)}
          ${backLinkHtml}
          ${kwChipsHtml}
        </div>
      </div>
    `;
  }

  // ========================================================================
  // Right-Side Keyword Quick-Reference Drawer
  // ========================================================================

  function openKeywordDrawer(slugOrName) {
    const kw =
      store.kwBySlug.get(slugOrName) ||
      store.kwByName.get(String(slugOrName || "").toLowerCase());
    if (!kw) return;

    state.drawerSlug = kw.slug;
    const catName =
      store.kwCategories.find((c) => c.id === kw.category)?.name_zh || kw.category;

    document.getElementById("drawer-kw-cat").textContent = catName;
    document.getElementById("drawer-kw-title").textContent = kw.name_zh;
    document.getElementById("drawer-kw-en").textContent =
      `${kw.name_en}${kw.introduced_in ? ` · ${kw.introduced_in}` : ""}`;

    const aliasesHtml = (kw.aliases_zh || []).length
      ? `<div class="drawer-section">
           <h4>简繁与历代译名</h4>
           <div class="kw-aliases">${kw.aliases_zh.map((a) => `<span class="alias-chip">${escapeHtml(a)}</span>`).join("")}</div>
         </div>`
      : "";

    const bodyEl = document.getElementById("drawer-kw-body");
    bodyEl.innerHTML = `
      ${aliasesHtml}
      ${kw.summary_zh ? `<div class="rule-summary-box">${escapeHtml(kw.summary_zh)}</div>` : ""}
      <div class="drawer-section">
        <h4>官方规则正文</h4>
        <div class="rule-body-md">${renderRichMarkdown(kw.rules_zh)}</div>
      </div>
      ${
        kw.season2_notes
          ? `<div class="kw-callout is-s2"><strong>第二季 / FAQ 说明：</strong>${renderRichMarkdown(kw.season2_notes)}</div>`
          : ""
      }
      ${
        kw.pitfalls_zh
          ? `<div class="kw-callout is-pitfall"><strong>常见误区与提示：</strong>${renderRichMarkdown(kw.pitfalls_zh)}</div>`
          : ""
      }
      ${
        (kw.related_keywords || []).length
          ? `<div class="drawer-section">
               <h4>相关关键词</h4>
               <div class="ah-card-meta-row">
                 ${kw.related_keywords
                   .map((rk) => {
                     const rkw = store.kwBySlug.get(rk);
                     return rkw
                       ? `<button type="button" class="kw-pill" data-kw="${escapeAttr(rk)}">${escapeHtml(rkw.name_zh)}</button>`
                       : "";
                   })
                   .join("")}
               </div>
             </div>`
          : ""
      }
      ${
        (kw.related_rules || []).length
          ? `<div class="drawer-section">
               <h4>关联规则参考</h4>
               <div class="ah-card-meta-row">
                 ${kw.related_rules
                   .map((rr) => {
                     const rule = store.ruleById.get(rr);
                     return `<button type="button" class="rule-link" data-rule="${escapeAttr(rr)}">${escapeHtml(rule ? rule.title_zh : rr)}</button>`;
                   })
                   .join("")}
               </div>
             </div>`
          : ""
      }
    `;

    const matchCount = (store.kwCardsMap.get(kw.slug) || []).length;
    document.getElementById("drawer-filter-cards").textContent =
      `在图鉴中筛选此关键词卡牌 (${matchCount})`;

    const drawer = document.getElementById("kw-drawer");
    drawer.hidden = false;
    drawer.setAttribute("aria-hidden", "false");
  }

  function closeKeywordDrawer() {
    const drawer = document.getElementById("kw-drawer");
    drawer.hidden = true;
    drawer.setAttribute("aria-hidden", "true");
    state.drawerSlug = "";
  }

  function filterCardsByKeyword(slug) {
    closeKeywordDrawer();
    closeCardModal();
    state.cardKeyword = slug;
    state.cardPage = 1;
    document.getElementById("filter-keyword").value = slug;
    switchTab("cards");
  }

  // ========================================================================
  // Event Binding
  // ========================================================================

  function bindEvents() {
    // Top navigation tabs
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Global spoiler toggle
    document.getElementById("spoiler-toggle-btn").addEventListener("click", () => {
      setSpoilers(!state.spoilers);
    });

    // Cards search & filters
    const cardSearchInput = document.getElementById("card-search");
    const cardClearBtn = document.getElementById("card-search-clear");
    const debouncedCardRender = debounce(() => {
      state.cardPage = 1;
      renderCardsView();
    }, 110);

    cardSearchInput.addEventListener("input", (e) => {
      state.cardSearch = e.target.value;
      cardClearBtn.hidden = !state.cardSearch;
      debouncedCardRender();
    });
    cardClearBtn.addEventListener("click", () => {
      state.cardSearch = "";
      cardSearchInput.value = "";
      cardClearBtn.hidden = true;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("card-faction-pills").addEventListener("click", (e) => {
      const btn = e.target.closest(".faction-pill");
      if (!btn) return;
      state.cardFaction = btn.dataset.faction;
      state.cardPage = 1;
      document.querySelectorAll("#card-faction-pills .faction-pill").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderCardsView();
    });

    document.getElementById("filter-cycle").addEventListener("change", (e) => {
      state.cardCycle = e.target.value;
      state.cardPage = 1;
      populatePackSelect(state.cardCycle);
      renderCardsView();
    });

    document.getElementById("filter-pack").addEventListener("change", (e) => {
      state.cardPack = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-type").addEventListener("change", (e) => {
      state.cardType = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-xp").addEventListener("change", (e) => {
      state.cardXp = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-keyword").addEventListener("change", (e) => {
      state.cardKeyword = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-taboo").addEventListener("change", (e) => {
      state.cardTaboo = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-slot")?.addEventListener("change", (e) => {
      state.cardSlot = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-cost")?.addEventListener("change", (e) => {
      state.cardCost = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    const addCardTrait = () => {
      const inp = document.getElementById("cards-trait-input");
      const raw = inp ? inp.value : "";
      const token = window.ArkhamFilters ? window.ArkhamFilters.normalizeTraitToken(raw) : raw.trim();
      if (!token) return;
      if (!state.cardTraitsInclude.includes(token) && !state.cardTraitsExclude.includes(token)) {
        state.cardTraitsInclude.push(token);
      }
      if (inp) inp.value = "";
      state.cardPage = 1;
      renderCardsTraitPills();
      renderCardsView();
    };
    document.getElementById("cards-trait-add-btn")?.addEventListener("click", addCardTrait);
    document.getElementById("cards-trait-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addCardTrait();
      }
    });
    document.getElementById("cards-trait-mode-btn")?.addEventListener("click", (e) => {
      state.cardTraitsMode = state.cardTraitsMode === "AND" ? "OR" : "AND";
      e.currentTarget.dataset.mode = state.cardTraitsMode;
      e.currentTarget.textContent = state.cardTraitsMode === "OR" ? "逻辑: OR (任一)" : "逻辑: AND (全满足)";
      state.cardPage = 1;
      renderCardsView();
    });
    document.getElementById("cards-trait-pills")?.addEventListener("click", (e) => {
      const tog = e.target.closest("[data-card-trait-toggle]");
      if (tog) {
        const t = tog.dataset.cardTraitToggle;
        if (state.cardTraitsInclude.includes(t)) {
          state.cardTraitsInclude = state.cardTraitsInclude.filter((x) => x !== t);
          state.cardTraitsExclude.push(t);
        } else {
          state.cardTraitsExclude = state.cardTraitsExclude.filter((x) => x !== t);
          state.cardTraitsInclude.push(t);
        }
        state.cardPage = 1;
        renderCardsTraitPills();
        renderCardsView();
        return;
      }
      const rem = e.target.closest("[data-card-trait-remove]");
      if (rem) {
        const t = rem.dataset.cardTraitRemove;
        state.cardTraitsInclude = state.cardTraitsInclude.filter((x) => x !== t);
        state.cardTraitsExclude = state.cardTraitsExclude.filter((x) => x !== t);
        state.cardPage = 1;
        renderCardsTraitPills();
        renderCardsView();
      }
    });
    document.querySelectorAll("#cards-advanced-filters [data-icon-key]").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        state.cardIcons[e.target.dataset.iconKey] = Number(e.target.value) || 0;
        state.cardPage = 1;
        renderCardsView();
      });
    });
    document.getElementById("cards-wild-counts-skill")?.addEventListener("change", (e) => {
      state.cardIcons.wildCountsAsSkill = e.target.checked;
      state.cardPage = 1;
      renderCardsView();
    });
    document.getElementById("cards-hide-return")?.addEventListener("change", (e) => {
      state.cardHideReturn = e.target.checked;
      populatePackSelect(state.cardCycle);
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("filter-sort").addEventListener("change", (e) => {
      state.cardSort = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("reset-filters-btn").addEventListener("click", () => {
      state.cardSearch = "";
      state.cardFaction = "";
      state.cardCycle = "";
      state.cardPack = "";
      state.cardHideReturn = false;
      state.cardType = "";
      state.cardXp = "";
      state.cardSlot = "";
      state.cardCost = "";
      state.cardKeyword = "";
      state.cardTraitsInclude = [];
      state.cardTraitsExclude = [];
      state.cardTraitsMode = "AND";
      state.cardIcons = {
        willpower: 0,
        intellect: 0,
        combat: 0,
        agility: 0,
        wild: 0,
        total: 0,
        wildCountsAsSkill: false
      };
      state.cardTaboo = "off";
      state.cardSort = "code_asc";
      state.cardPage = 1;
      cardSearchInput.value = "";
      cardClearBtn.hidden = true;
      document.getElementById("filter-cycle").value = "";
      populatePackSelect("");
      document.getElementById("filter-type").value = "";
      document.getElementById("filter-xp").value = "";
      if (document.getElementById("filter-slot")) document.getElementById("filter-slot").value = "";
      if (document.getElementById("filter-cost")) document.getElementById("filter-cost").value = "";
      document.getElementById("filter-keyword").value = "";
      document.getElementById("filter-taboo").value = "off";
      document.getElementById("filter-sort").value = "code_asc";
      if (document.getElementById("cards-trait-input")) document.getElementById("cards-trait-input").value = "";
      const modeBtn = document.getElementById("cards-trait-mode-btn");
      if (modeBtn) {
        modeBtn.dataset.mode = "AND";
        modeBtn.textContent = "逻辑: AND (全满足)";
      }
      document.querySelectorAll("#cards-advanced-filters [data-icon-key]").forEach((sel) => {
        sel.value = "0";
      });
      const wildChk = document.getElementById("cards-wild-counts-skill");
      if (wildChk) wildChk.checked = false;
      const hideReturnChk = document.getElementById("cards-hide-return");
      if (hideReturnChk) hideReturnChk.checked = false;
      renderCardsTraitPills();
      document.querySelectorAll("#card-faction-pills .faction-pill").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.faction === "");
      });
      renderCardsView();
    });

    document.querySelectorAll(".view-switch .btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cardViewMode = btn.dataset.mode;
        document.querySelectorAll(".view-switch .btn").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderCardsView();
      });
    });

    // Pagination clicks
    for (const id of ["pagination-top", "pagination-bottom"]) {
      document.getElementById(id).addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-page]");
        if (!btn || btn.disabled) return;
        state.cardPage = Number(btn.dataset.page);
        renderCardsView();
        document.getElementById("cards-container").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    // Investigators controls
    document.querySelectorAll(".segmented-control .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.invScope = btn.dataset.scope;
        document.querySelectorAll(".segmented-control .seg-btn").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderInvestigatorsView();
      });
    });

    document.getElementById("inv-faction-pills").addEventListener("click", (e) => {
      const btn = e.target.closest(".faction-pill");
      if (!btn) return;
      state.invFaction = btn.dataset.faction;
      document.querySelectorAll("#inv-faction-pills .faction-pill").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderInvestigatorsView();
    });

    document.getElementById("inv-search").addEventListener(
      "input",
      debounce((e) => {
        state.invSearch = e.target.value;
        renderInvestigatorsView();
      }, 100)
    );

    // Keywords controls
    document.getElementById("kw-category-pills").addEventListener("click", (e) => {
      const btn = e.target.closest(".cat-pill");
      if (!btn) return;
      state.kwCategory = btn.dataset.cat;
      state.kwHighlightSlug = "";
      document.querySelectorAll("#kw-category-pills .cat-pill").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderKeywordsView();
    });

    document.getElementById("kw-search").addEventListener(
      "input",
      debounce((e) => {
        state.kwSearch = e.target.value;
        state.kwHighlightSlug = "";
        renderKeywordsView();
      }, 100)
    );

    // Rules controls
    const rulesSearchInput = document.getElementById("rules-search");
    const rulesClearBtn = document.getElementById("rules-search-clear");
    rulesSearchInput.addEventListener(
      "input",
      debounce((e) => {
        state.rulesSearch = e.target.value;
        rulesClearBtn.hidden = !state.rulesSearch;
        renderRulesView();
      }, 110)
    );
    rulesClearBtn.addEventListener("click", () => {
      state.rulesSearch = "";
      rulesSearchInput.value = "";
      rulesClearBtn.hidden = true;
      renderRulesView();
    });

    document.getElementById("rule-history-back").addEventListener("click", () => {
      if (!state.ruleHistory.length) return;
      const prev = state.ruleHistory.pop();
      openRuleById(prev, false);
    });

    document.getElementById("rules-alpha-bar").addEventListener("click", (e) => {
      const btn = e.target.closest(".alpha-btn");
      if (!btn) return;
      const alpha = btn.dataset.alpha;
      let target = null;
      if (alpha === "导论") target = store.rules.find((r) => r.section === "intro");
      else if (alpha === "附录") target = store.rules.find((r) => r.section === "appendix");
      else target = store.rules.find((r) => r.section === "glossary" && r.letter === alpha);
      if (target) openRuleById(target.slug || target.id);
    });

    document.getElementById("rules-toc").addEventListener("click", (e) => {
      const btn = e.target.closest(".toc-item");
      if (!btn) return;
      openRuleById(btn.dataset.ruleSlug || btn.dataset.ruleId);
    });

    document.getElementById("rules-toc-toggle").addEventListener("click", (e) => {
      const sidebar = document.querySelector(".rules-sidebar");
      sidebar.classList.toggle("is-collapsed");
      e.target.textContent = sidebar.classList.contains("is-collapsed") ? "展开" : "折叠";
    });

    // Taboo controls
    document.getElementById("taboo-version-bar").addEventListener("click", (e) => {
      const btn = e.target.closest(".taboo-ver-btn");
      if (!btn) return;
      state.tabooVersion = btn.dataset.ver;
      renderTabooView();
    });
    document.getElementById("taboo-kind-filter").addEventListener("change", (e) => {
      state.tabooKind = e.target.value;
      renderTabooView();
    });
    document.getElementById("taboo-faction-filter").addEventListener("change", (e) => {
      state.tabooFaction = e.target.value;
      renderTabooView();
    });
    document.getElementById("taboo-search").addEventListener(
      "input",
      debounce((e) => {
        state.tabooSearch = e.target.value;
        renderTabooView();
      }, 100)
    );

    // Modal controls
    document.getElementById("modal-prev-btn").addEventListener("click", () => {
      const idx = state.modalListCodes.indexOf(state.modalCode);
      if (idx > 0) openCardModal(state.modalListCodes[idx - 1], { listCodes: state.modalListCodes });
    });
    document.getElementById("modal-next-btn").addEventListener("click", () => {
      const idx = state.modalListCodes.indexOf(state.modalCode);
      if (idx >= 0 && idx < state.modalListCodes.length - 1) {
        openCardModal(state.modalListCodes[idx + 1], { listCodes: state.modalListCodes });
      }
    });
    document.querySelectorAll("[data-modal-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.modalLang = btn.dataset.modalLang;
        renderCardModal();
      });
    });

    // Drawer footer CTAs
    document.getElementById("drawer-filter-cards").addEventListener("click", () => {
      if (state.drawerSlug) filterCardsByKeyword(state.drawerSlug);
    });
    document.getElementById("drawer-open-encyclopedia").addEventListener("click", () => {
      const slug = state.drawerSlug;
      closeKeywordDrawer();
      closeCardModal();
      state.kwCategory = "";
      state.kwSearch = "";
      state.kwHighlightSlug = slug;
      document.getElementById("kw-search").value = "";
      document.querySelectorAll("#kw-category-pills .cat-pill").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.cat === "");
      });
      switchTab("keywords");
    });

    // Graceful image load tracking & dual-source fallback
    document.addEventListener(
      "load",
      (e) => {
        const img = e.target;
        if (img && img.tagName === "IMG" && window.ArkhamArt) {
          window.ArkhamArt.handleImgLoad(img);
        }
      },
      true
    );

    document.addEventListener(
      "error",
      (e) => {
        const img = e.target;
        if (img && img.tagName === "IMG") {
          if (window.ArkhamArt && window.ArkhamArt.handleImgError(img)) {
            e.stopPropagation();
            return;
          }
          img.classList.add("is-art-broken");
          const wrap = img.closest(
            ".ah-card-thumb-wrap, .gallery-card-frame, .table-thumb-wrap, .inv-art-banner, .taboo-thumb-wrap, .modal-art-stage"
          );
          if (wrap) wrap.classList.add("has-art-error");
        }
      },
      true
    );

    const artSourceBtn = document.getElementById("art-source-btn");
    if (artSourceBtn) {
      artSourceBtn.addEventListener("click", openArtSourceModal);
    }
    const artSourceModal = document.getElementById("art-source-modal");
    if (artSourceModal) {
      artSourceModal.addEventListener("click", (e) => {
        if (e.target.closest("[data-close-art-modal]")) {
          closeArtSourceModal();
          return;
        }
        if (e.target.id === "art-source-reset-btn") {
          if (window.ArkhamArt) window.ArkhamArt.resetPrefs();
          artSourceModal.querySelectorAll('input[name="art-source-mode"]').forEach((inp) => {
            inp.checked = inp.value === "auto";
          });
          const baseInp = document.getElementById("art-remote-base-input");
          if (baseInp) baseInp.value = "";
          const status = document.getElementById("art-source-modal-status");
          if (status) {
            const eff = window.ArkhamArt ? window.ArkhamArt.getEffectiveRemoteBase() : "";
            status.textContent = eff ? `已恢复默认配置（默认图床：${eff}）` : "已恢复默认配置";
          }
          updateArtSourceUI();
          refreshVisibleArtImages();
          return;
        }
        if (e.target.id === "art-source-save-btn") {
          const checked = artSourceModal.querySelector('input[name="art-source-mode"]:checked');
          const baseInp = document.getElementById("art-remote-base-input");
          const status = document.getElementById("art-source-modal-status");
          const rawBase = baseInp ? baseInp.value.trim() : "";
          if (rawBase && !/^https?:\/\/\S+$/i.test(rawBase)) {
            if (status) status.textContent = "图床地址须以 http:// 或 https:// 开头";
            return;
          }
          if (window.ArkhamArt) {
            window.ArkhamArt.setPrefs({
              mode: checked ? checked.value : "auto",
              remoteBase: rawBase
            });
          }
          updateArtSourceUI();
          refreshVisibleArtImages();
          closeArtSourceModal();
        }
      });
    }

    // Global delegated clicks (keyword pills, rule links, cards, modals, drawers)
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-close-lightbox]")) {
        closeLightbox();
        return;
      }

      const flipBtn = e.target.closest(".gallery-flip-btn[data-flip-code]");
      if (flipBtn) {
        e.stopPropagation();
        const code = flipBtn.dataset.flipCode;
        const card = store.cardByCode.get(code);
        if (!card || !card.img_b) return;
        const nowFlipped = !state.flippedGallery.has(code);
        if (nowFlipped) state.flippedGallery.add(code);
        else state.flippedGallery.delete(code);

        const gCard = flipBtn.closest(".gallery-card");
        const imgEl = gCard?.querySelector("img.gallery-img");
        if (imgEl) {
          const nextPath = nowFlipped ? card.img_b : card.img;
          if (window.ArkhamArt && nextPath) {
            imgEl.dataset.artRel = window.ArkhamArt.normalizeRelPath(nextPath);
          } else {
            delete imgEl.dataset.artRel;
          }
          delete imgEl.dataset.artTriedRemote;
          imgEl.classList.remove("is-art-broken");
          imgEl.closest(".gallery-card-frame")?.classList.remove("has-art-error");
          imgEl.src = assetUrl(nextPath);
          imgEl.alt = `${card.name || card.real_name || card.code}${nowFlipped ? " (背面)" : ""}`;
        }
        flipBtn.classList.toggle("is-back", nowFlipped);
        flipBtn.textContent = nowFlipped ? "↻ 正面" : "↻ 背面";
        const frame = gCard?.querySelector(".gallery-card-frame");
        const existingPill = frame?.querySelector(".gallery-side-pill");
        if (nowFlipped && frame && !existingPill) {
          frame.insertAdjacentHTML("beforeend", '<span class="gallery-side-pill">背面 Back</span>');
        } else if (!nowFlipped && existingPill) {
          existingPill.remove();
        }
        return;
      }

      const modalSideBtn = e.target.closest("[data-modal-side]");
      if (modalSideBtn) {
        e.stopPropagation();
        state.modalSide = modalSideBtn.dataset.modalSide;
        renderCardModal();
        return;
      }

      const lbTarget = e.target.closest("[data-lightbox-src]");
      if (lbTarget) {
        e.stopPropagation();
        openLightbox(lbTarget.dataset.lightboxSrc, lbTarget.dataset.lightboxAlt);
        return;
      }

      const kwBtn = e.target.closest(".kw-pill[data-kw]");
      if (kwBtn) {
        e.stopPropagation();
        openKeywordDrawer(kwBtn.dataset.kw);
        return;
      }

      const ruleBtn = e.target.closest(".rule-link[data-rule]");
      if (ruleBtn) {
        e.stopPropagation();
        closeKeywordDrawer();
        closeCardModal();
        openRuleById(ruleBtn.dataset.rule);
        return;
      }

      const jumpRule = e.target.closest("[data-jump-rule]");
      if (jumpRule) {
        openRuleById(jumpRule.dataset.jumpRule);
        return;
      }

      const filterKwBtn = e.target.closest("[data-filter-by-kw]");
      if (filterKwBtn) {
        filterCardsByKeyword(filterKwBtn.dataset.filterByKw);
        return;
      }

      if (e.target.id === "inline-enable-spoilers" || e.target.id === "kw-enable-spoilers") {
        setSpoilers(true);
        return;
      }

      if (e.target.closest("[data-close-drawer]")) {
        closeKeywordDrawer();
        return;
      }
      if (e.target.closest("[data-close-modal]")) {
        closeCardModal();
        return;
      }

      const buildInvBtn = e.target.closest("[data-build-inv]");
      if (buildInvBtn && window.ArkhamDeckBuilder) {
        e.stopPropagation();
        window.ArkhamDeckBuilder.openWithInvestigator(buildInvBtn.dataset.buildInv);
        return;
      }

      const codeTarget = e.target.closest("[data-open-card], .card-chip[data-code], .modal-body button[data-code]");
      if (codeTarget) {
        e.stopPropagation();
        const code = codeTarget.dataset.openCard || codeTarget.dataset.code;
        if (codeTarget.closest(".modal-upgrades-box")) {
          if (code === state.modalCode) return;
          openCardModal(code, {
            tabooVersion: state.modalTabooVersion !== "off" ? state.modalTabooVersion : undefined,
            listCodes: state.modalListCodes
          });
          const mb = document.getElementById("card-modal-body");
          if (mb) mb.scrollTop = 0;
          return;
        }
        openCardModal(code);
        return;
      }

      const tabooCard = e.target.closest(".taboo-card[data-taboo-code]");
      if (tabooCard) {
        openCardModal(tabooCard.dataset.tabooCode, {
          tabooVersion: tabooCard.dataset.tabooVer,
          listCodes: Array.from(document.querySelectorAll(".taboo-card[data-taboo-code]")).map(
            (el) => el.dataset.tabooCode
          )
        });
        return;
      }

      const cardEl = e.target.closest(".ah-card[data-code], .gallery-card[data-code], .card-table tbody tr[data-code]");
      if (cardEl) {
        openCardModal(cardEl.dataset.code);
      }
    });

    // Modal taboo selector change
    document.getElementById("card-modal-body").addEventListener("change", (e) => {
      if (e.target.id === "modal-taboo-select") {
        state.modalTabooVersion = e.target.value;
        renderCardModal();
      }
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const lb = document.getElementById("art-lightbox");
        const asm = document.getElementById("art-source-modal");
        const dim = document.getElementById("deck-import-modal");
        if (lb && !lb.hidden) {
          closeLightbox();
        } else if (asm && !asm.hidden) {
          closeArtSourceModal();
        } else if (dim && !dim.hidden) {
          if (document.activeElement && dim.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
            document.activeElement.blur();
          }
          dim.hidden = true;
          dim.setAttribute("aria-hidden", "true");
        } else if (!document.getElementById("kw-drawer").hidden) {
          closeKeywordDrawer();
        } else if (!document.getElementById("card-modal").hidden) {
          closeCardModal();
        } else if (window.ArkhamDeckBuilder && window.ArkhamDeckBuilder.closeHeroPicker && window.ArkhamDeckBuilder.closeHeroPicker()) {
          return;
        }
        return;
      }
      const tag = document.activeElement?.tagName;
      if (!document.getElementById("card-modal").hidden && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        if (e.key === "ArrowLeft") {
          document.getElementById("modal-prev-btn").click();
        } else if (e.key === "ArrowRight") {
          document.getElementById("modal-next-btn").click();
        } else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const card = store.cardByCode.get(state.modalCode);
          if (card && card.img_b) {
            state.modalSide = state.modalSide === "back" ? "front" : "back";
            renderCardModal();
          }
        }
      }
    });
  }

  // Future Milestone L hook (Strength Table defaults to OFF in web UI)
  window.ArkhamLibraryExtensions = window.ArkhamLibraryExtensions || {
    strengthEnabled: false,
    renderCardBadges: null,
    renderModalSection: null,
    onStrengthToggle: null
  };

  async function setDecksAndSave(nextDecks) {
    state.decks = Array.isArray(nextDecks) ? nextDecks : [];
    if (window.ArkhamDeckStore) {
      state.usageStats = window.ArkhamDeckStore.computeCardUsageStats(state.decks, store);
      try {
        await window.ArkhamDeckStore.saveDecks(state.storageEnv.mode, state.decks);
      } catch (err) {
        console.warn("Failed to persist decks:", err);
      }
    }
    if (state.activeTab === "cards") renderCardsView();
  }

  function updateArtSourceUI() {
    const btn = document.getElementById("art-source-btn");
    const label = document.getElementById("art-source-btn-label");
    if (!btn || !label) return;
    const mode = window.ArkhamArt ? window.ArkhamArt.getPrefs().mode : "auto";
    btn.classList.toggle("is-remote", mode === "remote");
    btn.classList.toggle("is-local", mode === "local");
    label.textContent = `图源：${window.ArkhamArt ? window.ArkhamArt.getModeLabel(mode) : "自动 (本地优先)"}`;
  }

  function refreshVisibleArtImages() {
    document.querySelectorAll("img[data-art-rel]").forEach((img) => {
      const rel = img.dataset.artRel;
      if (!rel) return;
      delete img.dataset.artTriedRemote;
      img.classList.remove("is-art-broken");
      const wrap = img.closest(
        ".ah-card-thumb-wrap, .gallery-card-frame, .table-thumb-wrap, .inv-art-banner, .taboo-thumb-wrap, .modal-art-stage"
      );
      if (wrap) wrap.classList.remove("has-art-error");
      img.src = assetUrl(rel);
    });
    if (state.activeTab === "cards") renderCardsView();
    else if (state.activeTab === "investigators") renderInvestigatorsView();
    else if (state.activeTab === "taboo") renderTabooView();
    else if (state.activeTab === "decks" && window.ArkhamDeckBuilder) window.ArkhamDeckBuilder.render();
    if (!document.getElementById("card-modal")?.hidden && state.modalCode) renderCardModal();
  }

  function openArtSourceModal() {
    const modal = document.getElementById("art-source-modal");
    if (!modal) return;
    const prefs = window.ArkhamArt ? window.ArkhamArt.getPrefs() : { mode: "auto", remoteBase: "" };
    const defBase = window.ArkhamArt ? window.ArkhamArt.getDefaultRemoteBase() : "";
    modal.querySelectorAll('input[name="art-source-mode"]').forEach((inp) => {
      inp.checked = inp.value === prefs.mode;
    });
    const baseInput = document.getElementById("art-remote-base-input");
    if (baseInput) {
      baseInput.value = prefs.remoteBase || "";
      baseInput.placeholder = defBase || "https://pub-....r2.dev";
    }
    const status = document.getElementById("art-source-modal-status");
    if (status) {
      const eff = window.ArkhamArt ? window.ArkhamArt.getEffectiveRemoteBase() : "";
      status.textContent = eff ? `当前生效图床地址：${eff}` : "尚未设置图床地址";
    }
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function closeArtSourceModal() {
    const modal = document.getElementById("art-source-modal");
    if (!modal || modal.hidden) return;
    if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function registerHostBridge() {
    window.ArkhamLibraryHost = {
      store,
      escapeHtml,
      escapeAttr,
      assetUrl,
      renderRichMarkdown,
      renderCardArtImg,
      getFactionClass,
      getFactionLabel,
      getTabooForCard,
      openCardModal,
      openKeywordDrawer,
      switchTab,
      getCardUsage,
      getUsageStats: () => state.usageStats,
      getDecks: () => state.decks,
      getStorageEnv: () => state.storageEnv,
      setDecksAndSave
    };
  }

  async function initDecksSubsystem() {
    if (!window.ArkhamDeckStore) return;
    state.storageEnv = await window.ArkhamDeckStore.detectServerEnvironment();
    state.decks = await window.ArkhamDeckStore.loadDecks(state.storageEnv.mode, store);
    state.usageStats = window.ArkhamDeckStore.computeCardUsageStats(state.decks, store);
    if (state.activeTab === "cards") renderCardsView();
    else if (state.activeTab === "decks" && window.ArkhamDeckBuilder) window.ArkhamDeckBuilder.render();
  }

  function init() {
    if (!window.ARKHAM_DATA || !Array.isArray(window.ARKHAM_DATA.cards)) {
      const banner = document.getElementById("missing-bundle-banner");
      if (banner) banner.hidden = false;
      const summaryEl = document.getElementById("cards-result-summary");
      if (summaryEl) summaryEl.textContent = "等待生成 data-bundle.js...";
      bindEvents();
      return;
    }

    buildDataIndex();
    populateFilterControls();
    updateArtSourceUI();
    updateSpoilerUI();
    registerHostBridge();
    bindEvents();
    if (window.ArkhamDeckBuilder) window.ArkhamDeckBuilder.render();
    initDecksSubsystem();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

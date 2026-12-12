/* ==========================================================================
   阿卡姆图书馆 (Arkham Library) — Offline Zero-Dependency Web App
   Compatible with both file:// double-click and tools/serve.py
   ========================================================================== */

(function () {
  "use strict";

  // Middle dots, spaces and dashes that Chinese names put between given and family names.
  const NAME_SEPARATORS_RE = /[\s·・•‧．.\-—]+/g;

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

    // Cards tab state (multi-select arrays)
    cardSearch: "",
    cardFactions: [],
    cardCycles: [],
    cardPacks: [],
    cardEncounters: [],
    cardHideReturn: false,
    cardOnlyLatest: false,
    cardHideCurse: false,
    cardHideExclusive: false,
    cardTypes: [],
    cardXps: [],
    cardSlots: [],
    cardCosts: [],
    cardKeywords: [],
    openMsKey: "",
    msSearchByKey: {},
    cardsAdvOpen: false,
    cardsFiltersOpen: false,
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
    modalSpoilerOkCode: "",
    modalOrigInvCode: "",
    modalLang: "zh",
    modalSide: "front",
    modalTabooVersion: "off",
    modalListCodes: [],
    flippedGallery: new Set(),
    drawerSlug: "",

    // Global Quick Search Command Palette state
    globalSearchOpen: false,
    globalSearchQuery: "",
    globalSearchActiveIdx: 0,
    globalSearchItems: [],
    suppressHashSync: false,
    pendingHashCard: "",
    encounterLoading: false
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
    invSignatures: new Map(),
    exclusiveCardCodes: new Set()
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

  const MD_CACHE_MAX = 1600;
  const mdRenderCache = new Map();

  /**
   * Render card/rule Markdown text safely into HTML with interactive
   * {{KW:slug|display}} pills, {{RULE:id|label}} links, and [icon] badges.
   */
  function renderRichMarkdown(rawText, options = {}) {
    if (!rawText) return "";
    const strText = String(rawText);
    const cacheKey = `${options.isEnglish ? 1 : 0}:${options.timingChart ? 1 : 0}:${strText}`;
    const cached = mdRenderCache.get(cacheKey);
    if (cached !== undefined) return cached;
    let text = strText.replace(/\r\n/g, "\n");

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

    // 1.5 {{CARD:code|label}} (card FAQ cross-references) -> opens that card
    text = text.replace(/\{\{CARD:([0-9a-z]+)\|([^}]+)\}\}/g, (_, code, label) => {
      const known = store.cardByCode.has(code);
      return pushToken(
        known
          ? `<button type="button" class="faq-card-link" data-open-card="${escapeAttr(code)}" title="查看 #${escapeAttr(code)}">${escapeHtml(label)}</button>`
          : escapeHtml(label)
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
    if (mdRenderCache.size >= MD_CACHE_MAX) {
      const oldestKey = mdRenderCache.keys().next().value;
      if (oldestKey !== undefined) mdRenderCache.delete(oldestKey);
    }
    mdRenderCache.set(cacheKey, finalHtml);
    return finalHtml;
  }

  function formatInlineMarkdown(escapedLine) {
    let out = escapedLine;
    // Inline code
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Strikethrough (errata quotes in card FAQ)
    out = out.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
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
    // Runs again when the deferred encounter cards arrive (see loadDeferredEncounterCards),
    // so every index starts empty.
    for (const key of Object.keys(store)) {
      if (store[key] instanceof Map || store[key] instanceof Set) store[key].clear();
    }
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

    store.rules.sort((a, b) => (a.sort_key ?? a.order ?? 0) - (b.sort_key ?? b.order ?? 0));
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
      // Names also go in without separators and spaces, so 「罗兰班克斯」 finds 「罗兰·班克斯」.
      const compactName = String(card.name || "").replace(NAME_SEPARATORS_RE, "");
      card._search = [
        card.code,
        card.name,
        compactName !== card.name ? compactName : "",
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

    store.exclusiveCardCodes = window.ArkhamFilters
      ? window.ArkhamFilters.buildExclusiveCodeSet(store.cards)
      : new Set();

    // Default active taboo version to latest (2.5) if present
    if (store.tabooVersions.length) {
      state.tabooVersion = store.tabooVersions[0].name;
    }
  }

  // ========================================================================
  // Filter Dropdown Population & Global Controls
  // ========================================================================

  const XP_MULTI_OPTIONS = [
    { value: "0", label: "0 XP (基础)", shortLabel: "0 XP" },
    { value: "1", label: "1 XP", shortLabel: "1 XP" },
    { value: "2", label: "2 XP", shortLabel: "2 XP" },
    { value: "3", label: "3 XP", shortLabel: "3 XP" },
    { value: "4", label: "4 XP", shortLabel: "4 XP" },
    { value: "5", label: "5 XP", shortLabel: "5 XP" },
    { value: "1-5", label: "1-5 XP (升级卡)", shortLabel: "1-5 XP" },
    { value: "none", label: "无经验值标记", shortLabel: "无XP" }
  ];

  function getAvailablePacksForCycles(cycleCodes) {
    const hasCycles = Array.isArray(cycleCodes) && cycleCodes.length > 0;
    return store.packs
      .filter((p) => !hasCycles || cycleCodes.includes(p.cycle_code))
      .filter((p) => !(state.cardHideReturn && p._isReturn))
      .sort((a, b) => (a.date_release || "").localeCompare(b.date_release || ""));
  }

  function getAvailableEncountersForSelection(cycleCodes, packCodes) {
    const hasCycles = Array.isArray(cycleCodes) && cycleCodes.length > 0;
    const hasPacks = Array.isArray(packCodes) && packCodes.length > 0;
    let allowedCodes = null;
    if (hasCycles || hasPacks || state.cardHideReturn) {
      allowedCodes = new Set();
      for (const c of store.cards) {
        if (!c.encounter_code) continue;
        if (state.cardHideReturn && c._isReturn) continue;
        if (hasCycles && !cycleCodes.includes(c.cycle_code)) continue;
        if (hasPacks && !packCodes.includes(c.pack_code)) continue;
        allowedCodes.add(c.encounter_code);
      }
    }
    return store.encSets
      .filter((es) => !allowedCodes || allowedCodes.has(es.code))
      .sort((a, b) =>
        String(a.name || a.real_name || a.code).localeCompare(String(b.name || b.real_name || b.code), "zh-CN")
      );
  }

  const MS_DROPDOWN_SPECS = {
    cycle: {
      elId: "ms-cycle",
      stateProp: "cardCycles",
      placeholder: "全部循环",
      ariaLabel: "循环筛选",
      searchable: true,
      getOptions: () =>
        [...store.cycles]
          .sort((a, b) => (a.position || 999) - (b.position || 999))
          .map((cyc) => {
            const zh = cyc.name || cyc.real_name || cyc.code;
            return {
              value: cyc.code,
              label: `${zh} (${cyc.real_name || cyc.code})`,
              shortLabel: zh
            };
          })
    },
    pack: {
      elId: "ms-pack",
      stateProp: "cardPacks",
      placeholder: "全部扩充包",
      ariaLabel: "扩充包筛选",
      searchable: true,
      getOptions: () =>
        getAvailablePacksForCycles(state.cardCycles).map((p) => {
          const zh = p.name || p.real_name || p.code;
          return {
            value: p.code,
            label: `${zh} (${p.code})`,
            shortLabel: zh
          };
        })
    },
    encounter: {
      elId: "ms-encounter",
      stateProp: "cardEncounters",
      placeholder: "全部遭遇组",
      ariaLabel: "遭遇组筛选",
      searchable: true,
      getOptions: () =>
        getAvailableEncountersForSelection(state.cardCycles, state.cardPacks).map((es) => {
          const zh = es.name || es.real_name || es.code;
          const en = es.real_name && es.real_name !== zh ? ` · ${es.real_name}` : "";
          return {
            value: es.code,
            label: zh + en,
            shortLabel: zh
          };
        })
    },
    type: {
      elId: "ms-type",
      stateProp: "cardTypes",
      placeholder: "全部类型",
      ariaLabel: "类型筛选",
      searchable: false,
      getOptions: () =>
        Object.entries(TYPE_META).map(([code, label]) => ({
          value: code,
          label,
          shortLabel: label.split(" ")[0] || label
        }))
    },
    xp: {
      elId: "ms-xp",
      stateProp: "cardXps",
      placeholder: "全部等级",
      ariaLabel: "经验筛选",
      searchable: false,
      getOptions: () => XP_MULTI_OPTIONS
    },
    keyword: {
      elId: "ms-keyword",
      stateProp: "cardKeywords",
      placeholder: "全部关键词",
      ariaLabel: "关键词与标识筛选",
      searchable: true,
      getOptions: () => {
        const list = [];
        for (const cat of store.kwCategories) {
          const matching = store.keywords.filter((k) => k.category === cat.id);
          if (!matching.length) continue;
          const groupTitle = `${cat.name_zh} (${cat.name_en})`;
          for (const kw of matching) {
            list.push({
              value: kw.slug,
              label: `${kw.name_zh} · ${kw.name_en}`,
              shortLabel: kw.name_zh,
              group: groupTitle
            });
          }
        }
        return list;
      }
    },
    slot: {
      elId: "ms-slot",
      stateProp: "cardSlots",
      placeholder: "全部槽位",
      ariaLabel: "槽位筛选",
      searchable: false,
      getOptions: () =>
        (window.ArkhamFilters ? window.ArkhamFilters.SLOT_OPTIONS : [])
          .filter((o) => Boolean(o.value))
          .map((o) => ({
            value: o.value,
            label: o.label,
            shortLabel: o.label.split(" ")[0] || o.label
          }))
    },
    cost: {
      elId: "ms-cost",
      stateProp: "cardCosts",
      placeholder: "全部费用",
      ariaLabel: "费用筛选",
      searchable: false,
      getOptions: () =>
        (window.ArkhamFilters ? window.ArkhamFilters.COST_OPTIONS : [])
          .filter((o) => Boolean(o.value))
          .map((o) => ({
            value: o.value,
            label: o.label,
            shortLabel: o.label.split(" ")[0] || o.label
          }))
    }
  };

  function formatMsSummary(spec, options, selected) {
    if (!selected.length) return spec.placeholder;
    const byVal = new Map(options.map((o) => [o.value, o.shortLabel || o.label]));
    const names = selected.map((v) => byVal.get(v) || v);
    if (names.length <= 2) return names.join("、");
    return `${names.slice(0, 2).join("、")} 等 ${names.length} 项`;
  }

  function renderMsOptionsListHtml(msKey) {
    const spec = MS_DROPDOWN_SPECS[msKey];
    if (!spec) return "";
    const options = spec.getOptions();
    const selectedSet = new Set(state[spec.stateProp] || []);
    const q = String(state.msSearchByKey[msKey] || "").trim().toLowerCase();
    const visible = q
      ? options.filter((o) => o.label.toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q))
      : options;
    if (!visible.length) {
      return '<div class="ms-empty">无匹配选项</div>';
    }
    let html = "";
    let lastGroup = "";
    for (const opt of visible) {
      if (opt.group && opt.group !== lastGroup) {
        lastGroup = opt.group;
        html += `<div class="ms-group-title">${escapeHtml(opt.group)}</div>`;
      }
      const checked = selectedSet.has(opt.value);
      html += `
        <label class="ms-option${checked ? " is-checked" : ""}">
          <input type="checkbox" class="ms-checkbox" data-ms-opt="${escapeAttr(msKey)}" value="${escapeAttr(opt.value)}"${checked ? " checked" : ""}>
          <span class="ms-opt-text">${escapeHtml(opt.label)}</span>
        </label>
      `;
    }
    return html;
  }

  function renderMultiSelectDropdown(msKey) {
    const spec = MS_DROPDOWN_SPECS[msKey];
    if (!spec) return;
    const rootEl = document.getElementById(spec.elId);
    if (!rootEl) return;
    const options = spec.getOptions();
    const validSet = new Set(options.map((o) => o.value));
    const curSelected = (state[spec.stateProp] || []).filter((v) => validSet.has(v));
    state[spec.stateProp] = curSelected;

    const isOpen = state.openMsKey === msKey;
    const summaryText = formatMsSummary(spec, options, curSelected);
    const searchVal = state.msSearchByKey[msKey] || "";

    let alignRight = false;
    if (isOpen && typeof rootEl.getBoundingClientRect === "function") {
      const rect = rootEl.getBoundingClientRect();
      const gridEl = rootEl.closest(".filters-grid");
      const rightBound = gridEl ? gridEl.getBoundingClientRect().right : window.innerWidth - 20;
      alignRight = rect.width > 0 && rect.left + Math.max(rect.width, 290) > rightBound + 4;
    }

    rootEl.classList.toggle("is-open", isOpen);
    rootEl.classList.toggle("is-align-right", alignRight);
    rootEl.innerHTML = `
      <button
        type="button"
        class="ms-trigger${curSelected.length ? " has-selection" : ""}${isOpen ? " is-open" : ""}"
        data-ms-toggle="${escapeAttr(msKey)}"
        aria-haspopup="true"
        aria-expanded="${isOpen ? "true" : "false"}"
        aria-label="${escapeAttr(`${spec.ariaLabel}：${summaryText}`)}"
      >
        <span class="ms-trigger-text">${escapeHtml(summaryText)}</span>
        ${curSelected.length ? `<span class="ms-count-badge">${curSelected.length}</span>` : ""}
        <span class="ms-chevron" aria-hidden="true">▾</span>
      </button>
      <div class="ms-panel" ${isOpen ? "" : "hidden"}>
        <div class="ms-panel-head">
          <span class="ms-panel-status">${curSelected.length ? `已选 ${curSelected.length} 项` : "可多选"}</span>
          <button type="button" class="ms-clear-btn" data-ms-clear="${escapeAttr(msKey)}" ${curSelected.length ? "" : "disabled"}>清空</button>
        </div>
        ${
          spec.searchable
            ? `<div class="ms-search-wrap">
                 <input type="search" class="ms-search-input" data-ms-search="${escapeAttr(msKey)}" value="${escapeAttr(searchVal)}" placeholder="搜索选项…" aria-label="筛选${escapeAttr(spec.ariaLabel)}选项" autocomplete="off">
               </div>`
            : ""
        }
        <div class="ms-list" role="group" aria-label="${escapeAttr(spec.ariaLabel)}">
          ${renderMsOptionsListHtml(msKey)}
        </div>
      </div>
    `;
  }

  function renderAllMultiSelectDropdowns() {
    for (const msKey of Object.keys(MS_DROPDOWN_SPECS)) {
      renderMultiSelectDropdown(msKey);
    }
  }

  function updateMsTriggerInPlace(msKey) {
    const spec = MS_DROPDOWN_SPECS[msKey];
    const rootEl = spec ? document.getElementById(spec.elId) : null;
    if (!spec || !rootEl) return;
    const options = spec.getOptions();
    const curSelected = state[spec.stateProp] || [];
    const summaryText = formatMsSummary(spec, options, curSelected);
    const triggerBtn = rootEl.querySelector(".ms-trigger");
    if (triggerBtn) {
      triggerBtn.classList.toggle("has-selection", curSelected.length > 0);
      triggerBtn.setAttribute("aria-label", `${spec.ariaLabel}：${summaryText}`);
      const txtEl = triggerBtn.querySelector(".ms-trigger-text");
      if (txtEl) txtEl.textContent = summaryText;
      let badgeEl = triggerBtn.querySelector(".ms-count-badge");
      if (curSelected.length > 0) {
        if (!badgeEl) {
          badgeEl = document.createElement("span");
          badgeEl.className = "ms-count-badge";
          triggerBtn.insertBefore(badgeEl, triggerBtn.querySelector(".ms-chevron"));
        }
        badgeEl.textContent = String(curSelected.length);
      } else if (badgeEl) {
        badgeEl.remove();
      }
    }
    const statusEl = rootEl.querySelector(".ms-panel-status");
    if (statusEl) {
      statusEl.textContent = curSelected.length ? `已选 ${curSelected.length} 项` : "可多选";
    }
    const clearBtn = rootEl.querySelector(".ms-clear-btn");
    if (clearBtn) {
      clearBtn.disabled = curSelected.length === 0;
    }
  }

  function closeOpenMultiSelect() {
    if (!state.openMsKey) return false;
    const prevKey = state.openMsKey;
    state.openMsKey = "";
    renderMultiSelectDropdown(prevKey);
    return true;
  }

  function syncFactionPillsUI() {
    const active = state.cardFactions;
    document.querySelectorAll("#card-faction-pills .faction-pill").forEach((b) => {
      const f = b.dataset.faction || "";
      const isOn = f === "" ? active.length === 0 : active.includes(f);
      b.classList.toggle("is-active", isOn);
      b.setAttribute("aria-pressed", isOn ? "true" : "false");
    });
  }

  function countCardsAdvancedFilters() {
    let cnt = state.cardTraitsInclude.length + state.cardTraitsExclude.length;
    for (const k of ["willpower", "intellect", "combat", "agility", "wild", "total"]) {
      if ((Number(state.cardIcons[k]) || 0) > 0) cnt += 1;
    }
    if (state.cardIcons.wildCountsAsSkill) cnt += 1;
    if (state.cardHideReturn) cnt += 1;
    return cnt;
  }

  // Phone layout only (see .filters-collapse-btn in styles.css): the dropdown grid is
  // folded away until asked for, and the button says how many of its filters are set.
  function syncCardsFilterToggleUI() {
    const btn = document.getElementById("cards-filters-toggle-btn");
    const panel = btn ? btn.closest(".filter-panel") : null;
    if (!btn || !panel) return;
    const cnt =
      state.cardCycles.length +
      state.cardPacks.length +
      state.cardEncounters.length +
      state.cardTypes.length +
      state.cardXps.length +
      state.cardSlots.length +
      state.cardCosts.length +
      state.cardKeywords.length +
      (state.cardTaboo && state.cardTaboo !== "off" ? 1 : 0);
    panel.classList.toggle("is-filters-open", Boolean(state.cardsFiltersOpen));
    btn.setAttribute("aria-expanded", state.cardsFiltersOpen ? "true" : "false");
    btn.classList.toggle("is-active", Boolean(state.cardsFiltersOpen) || cnt > 0);
    btn.textContent = `${cnt > 0 ? `筛选条件 (${cnt})` : "筛选条件"} ${state.cardsFiltersOpen ? "▴" : "▾"}`;
  }

  function syncCardsAdvToggleUI() {
    const box = document.getElementById("cards-advanced-filters");
    const btn = document.getElementById("cards-adv-toggle-btn");
    const cnt = countCardsAdvancedFilters();
    if (box) box.hidden = !state.cardsAdvOpen;
    if (btn) {
      btn.setAttribute("aria-expanded", state.cardsAdvOpen ? "true" : "false");
      btn.classList.toggle("is-active", state.cardsAdvOpen || cnt > 0);
      btn.textContent = cnt > 0 ? `高级筛选 (${cnt})` : "高级筛选";
    }
  }

  // Controls whose contents come from the card list; refreshed when deferred cards arrive.
  function refreshCardDerivedControls() {
    // Trait autocomplete in Cards view
    if (window.ArkhamFilters) {
      const traitDatalist = document.getElementById("cards-trait-datalist");
      if (traitDatalist) {
        const traitIdx = window.ArkhamFilters.buildTraitIndex(store.cards);
        traitDatalist.innerHTML = traitIdx
          .map((t) => `<option value="${escapeAttr(t.trait)}">${escapeHtml(t.trait)} (${t.count})</option>`)
          .join("");
      }
    }

    // Investigator scope labels
    const invCore = document.getElementById("inv-scope-core");
    if (invCore) invCore.textContent = `核心调查员 (${store.coreInvestigators.length})`;
    const invAll = document.getElementById("inv-scope-all");
    if (invAll) invAll.textContent = `全部调查员卡 (${store.allInvestigators.length} · 含平行/异画/剧情)`;
  }

  function populateFilterControls() {
    renderAllMultiSelectDropdowns();

    // Taboo dropdown in Cards view
    const tabooSelect = document.getElementById("filter-taboo");
    for (const ver of store.tabooVersions) {
      const opt = document.createElement("option");
      opt.value = ver.name;
      const dateStr = ver.date ? String(ver.date).slice(0, 10) : "";
      opt.textContent = `v${ver.name}${dateStr ? ` (${dateStr})` : ""}`;
      tabooSelect.appendChild(opt);
    }

    refreshCardDerivedControls();
    renderCardsTraitPills();
    syncFactionPillsUI();
    syncCardsAdvToggleUI();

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

    syncUrlHash();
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
    const effXp = getEffectiveXp(card, tabooEntry);
    if (window.ArkhamFilters && window.ArkhamFilters.matchesXp) {
      return window.ArkhamFilters.matchesXp(card, xpFilter, effXp);
    }
    if (!xpFilter || (Array.isArray(xpFilter) && !xpFilter.length)) return true;
    const list = Array.isArray(xpFilter) ? xpFilter : [xpFilter];
    return list.some((tok) => {
      if (tok === "none") return effXp === undefined || effXp === null;
      if (tok === "1-5") return typeof effXp === "number" && effXp >= 1 && effXp <= 5;
      return effXp === Number(tok);
    });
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

    let results = store.cards.filter((card) => {
      if (!state.spoilers && card.is_encounter) return false;
      if (state.cardHideReturn && card._isReturn) return false;
      if (filters) {
        if (state.cardHideCurse && filters.isCurseOrWeaknessCard(card)) return false;
        if (state.cardHideExclusive && filters.isExclusiveCard(card, store.exclusiveCardCodes)) return false;
        if (!filters.matchesCodeList(card.cycle_code, state.cardCycles)) return false;
        if (!filters.matchesCodeList(card.pack_code, state.cardPacks)) return false;
        if (!filters.matchesCodeList(card.encounter_code, state.cardEncounters)) return false;
        if (!filters.matchesCodeList(card.type_code, state.cardTypes)) return false;
        if (!filters.matchesKeywords(card, state.cardKeywords)) return false;
        if (!filters.matchesFactions(card, state.cardFactions)) return false;
      } else {
        if (state.cardCycles.length && !state.cardCycles.includes(card.cycle_code)) return false;
        if (state.cardPacks.length && !state.cardPacks.includes(card.pack_code)) return false;
        if (state.cardEncounters.length && !state.cardEncounters.includes(card.encounter_code)) return false;
        if (state.cardTypes.length && !state.cardTypes.includes(card.type_code)) return false;
        if (state.cardKeywords.length && !state.cardKeywords.some((k) => (card._allKw || []).includes(k))) return false;
      }

      const tabooEntry = getTabooForCard(card.code, activeTaboo);
      if (!matchesXpFilter(card, state.cardXps, tabooEntry)) return false;

      if (filters) {
        if (!filters.matchesSlot(card, state.cardSlots)) return false;
        if (!filters.matchesCost(card, state.cardCosts)) return false;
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
      if (state.cardOnlyLatest) {
        results = filters.deduplicateLatestCards(results, {
          packByCode: store.packByCode,
          getEffectiveXp: (c) => getEffectiveXp(c, getTabooForCard(c.code, activeTaboo))
        });
      }
    } else {
      results.sort((a, b) => String(a.code).localeCompare(String(b.code)));
    }

    state.filteredCards = results;
    return results;
  }

  const SKILL_ICON_META = {
    willpower: { img: "assets/icons/skill_willpower.svg", label: "意志" },
    intellect: { img: "assets/icons/skill_intellect.svg", label: "智力" },
    combat:    { img: "assets/icons/skill_combat.svg",    label: "战力" },
    agility:   { img: "assets/icons/skill_agility.svg",   label: "敏捷" },
    wild:      { img: "assets/icons/skill_wild.svg",      label: "狂野" }
  };

  function renderSkillIconImg(skillKey, extraClass = "is-inline") {
    const meta = SKILL_ICON_META[skillKey];
    if (!meta) return "";
    return `<img class="ah-skill-ico${extraClass ? " " + extraClass : ""}" src="${escapeAttr(assetUrl(meta.img))}" alt="${escapeAttr(meta.label)}" title="${escapeAttr(meta.label)}">`;
  }

  function renderCardStatsSummary(card, tabooEntry) {
    const chips = [];
    if (typeof card.cost === "number") {
      chips.push(`<span class="stat-chip">费用 ${card.cost === -2 ? "X" : card.cost}</span>`);
    }
    if (card.slot) {
      chips.push(`<span class="stat-chip">${escapeHtml(card.slot)}</span>`);
    }
    if (card.type_code === "investigator") {
      const invSkillsHtml = [
        ["willpower", card.skill_willpower],
        ["intellect", card.skill_intellect],
        ["combat", card.skill_combat],
        ["agility", card.skill_agility]
      ]
        .map(([k, v]) => `<span class="stat-ico-pair">${renderSkillIconImg(k)}${escapeHtml(v ?? "-")}</span>`)
        .join("");
      chips.push(`<span class="stat-chip stat-chip-icons">${invSkillsHtml}</span>`);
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
    const iconPairsHtml = [
      ["willpower", card.skill_willpower],
      ["intellect", card.skill_intellect],
      ["combat", card.skill_combat],
      ["agility", card.skill_agility],
      ["wild", card.skill_wild]
    ]
      .filter(([, v]) => card.type_code !== "investigator" && v > 0)
      .map(([k, v]) => `<span class="stat-ico-pair">${renderSkillIconImg(k)}×${escapeHtml(v)}</span>`)
      .join("");
    if (iconPairsHtml) {
      chips.push(`<span class="stat-chip stat-chip-icons">${iconPairsHtml}</span>`);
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
      ? `<span class="badge badge-usage" title="在你自己的、可用该卡的牌组中出现的比例（按升级路线去重），不是全体玩家的统计">我的采用率 ${(usage.rate * 100).toFixed(1)}% (${usage.usedCount}/${usage.denomCount})</span>`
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
              <th>我的采用率</th>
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
    syncCardsFilterToggleUI();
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
      noticeEl.textContent = `已隐藏遭遇卡 (${hiddenEncCount.toLocaleString()})`;
    } else {
      noticeEl.hidden = false;
      noticeEl.className = "spoiler-badge-inline is-warning";
      noticeEl.textContent = "已开启遭遇剧透";
    }

    const container = document.getElementById("cards-container");
    if (!pageItems.length) {
      const onlyMythosFaction = state.cardFactions.length === 1 && state.cardFactions[0] === "mythos";
      const mythosBlocked = !state.spoilers && (onlyMythosFaction || state.cardEncounters.length > 0);
      const selEnc = state.cardEncounters.length === 1 ? store.encSetByCode.get(state.cardEncounters[0]) : null;
      container.innerHTML = mythosBlocked
        ? `
          <div class="empty-state">
            <p><strong>${selEnc ? `遭遇组「${escapeHtml(selEnc.name || selEnc.real_name)}」` : "神话遭遇卡牌"}已受剧透保护隐藏</strong></p>
            <button type="button" class="btn btn-gold" id="inline-enable-spoilers">开启遭遇剧透并查看</button>
          </div>
        `
        : `<div class="empty-state"><p>未找到匹配卡牌</p></div>`;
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
          <div class="inv-title-block">
            <div class="inv-title-line">
              <h3 class="ah-card-title">
                ${inv.is_unique ? '<span class="unique-star">✦</span>' : ""}${escapeHtml(inv.name || inv.real_name)}
              </h3>
              <span class="card-code">#${escapeHtml(inv.code)}</span>
            </div>
            <div class="ah-card-sub">${escapeHtml(inv.real_name || "")}${inv.subname ? ` · ${escapeHtml(inv.subname)}` : ""}</div>
          </div>
          <div class="inv-head-actions">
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
          <div class="inv-stat-box is-skill is-will"><span class="lbl"><img class="inv-stat-ico" src="${escapeAttr(assetUrl("assets/icons/skill_willpower.svg"))}" alt="">意志</span><span class="val">${inv.skill_willpower ?? "-"}</span></div>
          <div class="inv-stat-box is-skill is-int"><span class="lbl"><img class="inv-stat-ico" src="${escapeAttr(assetUrl("assets/icons/skill_intellect.svg"))}" alt="">智力</span><span class="val">${inv.skill_intellect ?? "-"}</span></div>
          <div class="inv-stat-box is-skill is-com"><span class="lbl"><img class="inv-stat-ico" src="${escapeAttr(assetUrl("assets/icons/skill_combat.svg"))}" alt="">战力</span><span class="val">${inv.skill_combat ?? "-"}</span></div>
          <div class="inv-stat-box is-skill is-agi"><span class="lbl"><img class="inv-stat-ico" src="${escapeAttr(assetUrl("assets/icons/skill_agility.svg"))}" alt="">敏捷</span><span class="val">${inv.skill_agility ?? "-"}</span></div>
          <div class="inv-stat-box is-vital is-health"><span class="lbl">♥ 生命</span><span class="val">${inv.health ?? "-"}</span></div>
          <div class="inv-stat-box is-vital is-sanity"><span class="lbl">◈ 神志</span><span class="val">${inv.sanity ?? "-"}</span></div>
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

        <div class="inv-section-box is-sig-box">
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

        const isHighlighted = state.kwHighlightSlug === kw.slug;
        const hasNotes = Boolean(kw.season2_notes || kw.pitfalls_zh);
        const notesHitQuery =
          Boolean(q) &&
          [kw.season2_notes, kw.pitfalls_zh].filter(Boolean).join(" ").toLowerCase().includes(q);
        const notesSummaryTitle =
          kw.season2_notes && kw.pitfalls_zh
            ? "FAQ 说明与常见误区"
            : kw.season2_notes
              ? "补充说明"
              : "结算提示与常见误区";
        const notesCount = (kw.season2_notes ? 1 : 0) + (kw.pitfalls_zh ? 1 : 0);

        const notesFoldHtml = hasNotes
          ? `<details class="kw-fold"${notesHitQuery || isHighlighted ? " open" : ""}>
               <summary class="kw-fold-summary">
                 <span class="kw-fold-title">${notesSummaryTitle}</span>
                 <span class="kw-fold-meta">${notesCount} 项补充</span>
               </summary>
               <div class="kw-fold-body">
                 ${kw.season2_notes ? `<div class="kw-callout is-s2"><strong>补充说明：</strong>${renderRichMarkdown(kw.season2_notes)}</div>` : ""}
                 ${kw.pitfalls_zh ? `<div class="kw-callout is-pitfall"><strong>结算提示与常见误区：</strong>${renderRichMarkdown(kw.pitfalls_zh)}</div>` : ""}
               </div>
             </details>`
          : "";

        return `
          <article class="kw-entry-card${isHighlighted ? " is-highlighted" : ""}" id="kw-entry-${escapeAttr(kw.slug)}">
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

            <div class="kw-folds-stack">
              ${notesFoldHtml}
              <details class="kw-fold"${isHighlighted ? " open" : ""}>
                <summary class="kw-fold-summary">
                  <span class="kw-fold-title">关联卡牌</span>
                  <span class="kw-fold-meta">玩家 ${playerCards.length} · 遭遇 ${encCards.length}</span>
                </summary>
                <div class="kw-fold-body">
                  ${playerChips ? `<div class="sig-chips" style="margin-bottom:6px;">${playerChips}</div>` : '<div class="muted-meta">暂无玩家卡牌</div>'}
                  ${encSection}
                  ${cards.length ? `<div style="margin-top:8px;"><button type="button" class="btn btn-xs" data-filter-by-kw="${escapeAttr(kw.slug)}">在卡牌图鉴中筛选全部 (${cards.length})</button></div>` : ""}
                </div>
              </details>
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
      renderGroup("附录 · Appendices I–V", appendix);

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
      syncUrlHash();
    }
    document.getElementById("rules-content").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function highlightQueryHtml(rawStr, queryLower) {
    const text = String(rawStr ?? "");
    if (!queryLower) return escapeHtml(text);
    const escapedQuery = queryLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(${escapedQuery})`, "ig");
    return text
      .split(re)
      .map((part, idx) => (idx % 2 === 1 ? `<mark class="search-hl">${escapeHtml(part)}</mark>` : escapeHtml(part)))
      .join("");
  }

  // Arkham Grimoire source line under a rule body.
  function renderRuleGrimoireSource(r) {
    const refs = Array.isArray(r.grimoire) ? r.grimoire : [];
    if (!refs.length) return "";
    const bits = refs.map((g) => {
      let s = `“${escapeHtml(g.title_en || "")}”`;
      if (g.page) s += ` 第 ${escapeHtml(String(g.page))} 页`;
      if (g.added && g.added !== "1.0") s += `（v${escapeHtml(g.added)} 新增）`;
      return s;
    });
    const note =
      r.grimoire_status === "new"
        ? "本条为魔典新增内容。"
        : r.legacy_rr_md
          ? "正文按魔典改写。"
          : "";
    return `<div class="rule-grimoire-src">出处：《阿卡姆魔典》v1.1 ${bits.join("、")}${note ? ` · ${note}` : ""}</div>`;
  }

  // Older wording that the Grimoire replaced: collapsed by default (<details> without "open").
  function renderRuleLegacy(r) {
    const blocks = [];
    if (r.legacy_rr_md) {
      blocks.push(`<div class="rule-legacy-item"><strong class="rule-legacy-label">旧版：</strong><div class="rule-body-md">${renderRichMarkdown(r.legacy_rr_md)}</div></div>`);
    }
    if (r.legacy_faq_md) {
      blocks.push(`<div class="rule-legacy-item"><strong class="rule-legacy-label">FAQ：</strong><div class="rule-body-md">${renderRichMarkdown(r.legacy_faq_md)}</div></div>`);
    }
    if (!blocks.length) return "";
    return `<details class="rule-legacy">
      <summary>规则勘误（旧版 / FAQ）</summary>
      <p class="muted-meta">规则冲突时以《阿卡姆魔典》最新版为准。以下为第一季《规则参考》原文（旧版）和 FAQ v2.5 的说法，供对照旧卡和旧资料。</p>
      ${blocks.join("")}
    </details>`;
  }

  function renderRulesView() {
    const backBtn = document.getElementById("rule-history-back");
    backBtn.disabled = state.ruleHistory.length === 0;

    // Highlight active TOC item and gently keep it visible inside the TOC scroll container
    let activeTocBtn = null;
    document.querySelectorAll(".toc-item").forEach((btn) => {
      const active = btn.dataset.ruleSlug === state.activeRuleId || btn.dataset.ruleId === state.activeRuleId;
      btn.classList.toggle("is-active", active);
      if (active) activeTocBtn = btn;
    });
    const tocEl = document.getElementById("rules-toc");
    if (activeTocBtn && tocEl) {
      const btnTop = activeTocBtn.offsetTop - tocEl.offsetTop;
      const viewTop = tocEl.scrollTop;
      const viewBottom = viewTop + tocEl.clientHeight;
      if (btnTop < viewTop + 24 || btnTop + activeTocBtn.offsetHeight > viewBottom - 24) {
        tocEl.scrollTop = Math.max(0, btnTop - tocEl.clientHeight / 2 + activeTocBtn.offsetHeight / 2);
      }
    }

    const contentEl = document.getElementById("rules-content");
    const q = state.rulesSearch.trim().toLowerCase();

    if (q) {
      const hits = store.rules.filter((r) => {
        const hay = [r.title_zh, r.title_en, r.summary_zh, r.body_md_zh, r.season2_notes, r.legacy_rr_md, r.legacy_faq_md, r.id]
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
              const rawBody = (r.summary_zh || r.body_md_zh || "").replace(/\{\{[^}]+\}\}/g, "").replace(/\s+/g, " ").trim();
              const hitPos = rawBody.toLowerCase().indexOf(q);
              const snippetStart = hitPos > 48 ? hitPos - 36 : 0;
              const snippet = (snippetStart > 0 ? "…" : "") + rawBody.slice(snippetStart, snippetStart + 145) + (rawBody.length > snippetStart + 145 ? "…" : "");
              return `
                <div class="rule-hit-card" data-jump-rule="${escapeAttr(key)}">
                  <div class="ah-card-meta-row" style="margin-bottom:4px;">
                    <span class="badge">${escapeHtml(r.section || "")}</span>
                    ${r.letter ? `<span class="badge">${escapeHtml(r.letter)}</span>` : ""}
                    <span class="muted-meta">${highlightQueryHtml(r.title_en || "", q)}</span>
                  </div>
                  <strong>${highlightQueryHtml(r.title_zh || r.title_en, q)}</strong>
                  <div class="muted-meta" style="margin-top:4px;">${highlightQueryHtml(snippet, q)}</div>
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
                   ${renderRuleGrimoireSource(ch)}
                   ${ch.season2_notes ? `<div class="kw-callout is-s2" style="margin-top:8px;"><strong>补充说明：</strong>${renderRichMarkdown(ch.season2_notes)}</div>` : ""}
                   ${renderRuleLegacy(ch)}
                 </section>
               `
             )
             .join("")}
         </div>`
      : "";

    contentEl.classList.toggle("is-wide-entry", Boolean(isTimingEntry));
    contentEl.innerHTML = `
      <div class="rule-article-head">
        <div class="rule-breadcrumb">
          ${escapeHtml(active.section === "intro" ? "导论" : active.section === "appendix" ? "附录" : `术语表 · ${active.letter || ""}`)}
          ${active.parent_section ? ` › ${escapeHtml(active.parent_section)}` : ""}
        </div>
        <h2>${escapeHtml(active.title_zh || active.title_en)}</h2>
        <div class="rule-en-row">
          <p class="rule-en-title">${escapeHtml(active.title_en || "")}</p>
          <button type="button" class="rule-copy-link-btn" data-copy-rule-link="${escapeAttr(activeKey)}" title="复制此规则条目的直达链接">复制链接</button>
        </div>
      </div>

      ${active.summary_zh ? `<div class="rule-summary-box">${escapeHtml(active.summary_zh)}</div>` : ""}

      <div class="rule-body-md">${renderRichMarkdown(active.body_md_tpl || active.body_md_zh, { timingChart: isTimingEntry })}</div>

      ${renderRuleGrimoireSource(active)}

      ${
        active.season2_notes
          ? `<div class="kw-callout is-s2" style="margin-top:14px;"><strong>补充说明：</strong>${renderRichMarkdown(active.season2_notes)}</div>`
          : ""
      }

      ${renderRuleLegacy(active)}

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

    const allGroups =
      window.ArkhamFilters && window.ArkhamFilters.groupTabooEntries
        ? window.ArkhamFilters.groupTabooEntries(entries, store.cardByCode)
        : entries.map((e) => ({ entry: e, entries: [e], codes: [e.code] }));

    const filtered = allGroups.filter((grp) => {
      const entry = grp.entry;
      const base = store.cardByCode.get(entry.code) || entry;
      const kind = classifyTabooEntry(entry);
      if (kindFilter && kind !== kindFilter) return false;
      if (factionFilter && (base.faction_code || entry.faction_code) !== factionFilter) return false;
      if (q) {
        const hay = [
          ...grp.codes,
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

    const reprintNote =
      entries.length > allGroups.length ? `（含重印编号共 ${entries.length} 项）` : "";
    document.getElementById("taboo-summary").textContent =
      `v${ver} 共收录 ${allGroups.length} 张卡牌${reprintNote} · 当前显示 ${filtered.length} 张`;

    const container = document.getElementById("taboo-container");
    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state"><p>当前版本下没有符合筛选条件的禁限卡牌。</p></div>';
      return;
    }

    container.innerHTML = filtered
      .map((grp) => {
        const entry = grp.entry;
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

        const codesHtml =
          grp.codes.length > 1
            ? `<span class="taboo-codes-wrap">${grp.codes
                .map(
                  (c) =>
                    `<button type="button" class="card-code taboo-code-btn" data-taboo-open-code="${escapeAttr(c)}" data-taboo-open-ver="${escapeAttr(ver)}" title="查看 #${escapeAttr(c)} 印刷版详情">#${escapeHtml(c)}</button>`
                )
                .join("")}</span>`
            : `<span class="card-code">#${escapeHtml(entry.code)}</span>`;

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
                    ${codesHtml}
                    ${deltaPill}
                  </div>
                </div>

                <div class="ah-card-meta-row">
                  <span class="badge badge-faction">${escapeHtml(getFactionLabel(base))}</span>
                  <span class="badge">${escapeHtml(TYPE_META[base.type_code]?.split(" ")[0] || base.type_code || "")}</span>
                  ${grp.codes.length > 1 ? `<span class="muted-meta">合并 ${grp.codes.length} 个重印编号</span>` : ""}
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

  function getInvestigatorParallelPair(card) {
    if (!card || card.type_code !== "investigator") return null;
    const isPar = card.cycle_code === "parallel" && Boolean(card.alternate_of_code);
    const baseCode = isPar ? card.alternate_of_code : (card.duplicate_of_code || card.code);
    const parallelCard = store.allInvestigators.find(
      (c) => c.cycle_code === "parallel" && c.alternate_of_code === baseCode
    );
    if (!parallelCard) return null;
    let origCard = !isPar ? card : null;
    if (!origCard && state.modalOrigInvCode) {
      const hinted = store.cardByCode.get(state.modalOrigInvCode);
      if (hinted && (hinted.code === baseCode || hinted.duplicate_of_code === baseCode)) {
        origCard = hinted;
      }
    }
    if (!origCard) {
      origCard = store.cardByCode.get(baseCode) || card;
    }
    return {
      baseCode,
      origCard,
      parallelCard,
      isParallelCurrent: card.code === parallelCard.code
    };
  }

  function openCardModal(code, opts = {}) {
    const card = store.cardByCode.get(code);
    if (!card) return;

    state.modalCode = code;
    if (card.type_code === "investigator" && !(card.cycle_code === "parallel" && card.alternate_of_code)) {
      state.modalOrigInvCode = card.code;
    } else if (card.type_code !== "investigator") {
      state.modalOrigInvCode = "";
    }
    state.modalSide = opts.preserveSide ? state.modalSide : "front";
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
    syncUrlHash();
  }

  // ------------------------------------------------------------------------
  // Card FAQ: entries live in card-faq.js, loaded the first time a card that
  // has FAQ is opened; data-bundle.js only carries the code index.
  // ------------------------------------------------------------------------
  const cardFaqState = { status: window.ARKHAM_CARD_FAQ ? "ready" : "idle" };

  function getCardFaqCode(card) {
    const idx = store.data && store.data.card_faq_index;
    return (card && idx && idx[card.code]) || "";
  }

  function ensureCardFaqLoaded() {
    if (window.ARKHAM_CARD_FAQ) {
      cardFaqState.status = "ready";
      return;
    }
    if (cardFaqState.status !== "idle") return;
    cardFaqState.status = "loading";
    const rerender = () => {
      if (state.modalCode && !document.getElementById("card-modal")?.hidden) renderCardModal();
    };
    const script = document.createElement("script");
    script.src = "./card-faq.js";
    script.async = true;
    script.onload = () => {
      cardFaqState.status = window.ARKHAM_CARD_FAQ ? "ready" : "error";
      rerender();
    };
    script.onerror = () => {
      cardFaqState.status = "error";
      rerender();
    };
    document.head.appendChild(script);
  }

  const FAQ_KIND_LABEL = {
    grimoire: { label: "阿卡姆魔典", cls: "is-grimoire" },
    official: { label: "官方 FAQ", cls: "is-official" },
    ruling: { label: "官方裁定", cls: "is-ruling" },
    arkhamdb: { label: "社区整理 · ArkhamDB", cls: "is-arkhamdb" }
  };

  function describeFaqSources(entry) {
    const kind = FAQ_KIND_LABEL[entry.k] || FAQ_KIND_LABEL.arkhamdb;
    const refs = [];
    (entry.s || []).forEach((src) => {
      if (src.kind === "faq" && src.ref) refs.push(`FAQ v${src.ref}`);
      else if (src.kind === "expansion_faq" && src.ref) refs.push(`${src.ref} FAQ`);
      else if (src.kind === "ruling" && src.ref) refs.push(`裁定 ${src.ref}`);
      else if (src.kind === "grimoire") {
        refs.push(`v${src.ref}${src.section === "Card Errata" ? " 卡牌勘误" : " 常见问题"}`);
        if (src.added && src.added !== src.ref && src.added !== "1.0") refs.push(`v${src.added} 新增`);
        else if (src.added === src.ref) refs.push(`v${src.added} 新增`);
      }
    });
    const tip =
      entry.k === "grimoire"
        ? "出自 FFG 官方《阿卡姆魔典》（Arkham Grimoire），规则冲突时以魔典最新版为准"
        : entry.k === "official"
        ? "出自 FFG 官方 FAQ 文档"
        : entry.k === "ruling"
          ? "FFG 规则设计师对玩家提问的答复，由 ArkhamDB 收录"
          : "社区整理：ArkhamDB 维护者收录的 FAQ 与裁定，原帖未注明官方出处，不等同于官方 FAQ 文档";
    return { kind, refs: [...new Set(refs)], tip };
  }

  function renderCardFaqSection(card, lang) {
    const faqCode = getCardFaqCode(card);
    if (!faqCode) return "";
    ensureCardFaqLoaded();
    const head = (countText) =>
      `<summary class="modal-faq-summary"><h4>FAQ 与裁定</h4><span class="modal-faq-count">${countText}</span></summary>`;
    if (cardFaqState.status !== "ready") {
      const msg = cardFaqState.status === "error" ? "FAQ 数据加载失败，请检查网络后重新打开本卡。" : "正在加载 FAQ……";
      return `<details class="modal-faq-box" open>${head("")}<p class="muted-meta">${msg}</p></details>`;
    }
    const data = window.ARKHAM_CARD_FAQ;
    const entries = (data.byCode && data.byCode[faqCode]) || [];
    if (!entries.length) return "";
    const renderItem = (entry) => {
        const { kind, refs, tip } = describeFaqSources(entry);
        const enHtml = renderRichMarkdown(entry.en, { isEnglish: true });
        let bodyHtml;
        if (lang === "en") bodyHtml = enHtml;
        else if (!entry.zh) bodyHtml = `<p class="modal-faq-untranslated">暂无中文翻译，以下为英文原文。</p>${enHtml}`;
        else if (lang === "zh") bodyHtml = renderRichMarkdown(entry.zh);
        else bodyHtml = `<div>${renderRichMarkdown(entry.zh)}</div><hr><div>${enHtml}</div>`;
        return `<article class="modal-faq-item">
            <div class="modal-faq-meta">
              <span class="modal-faq-src ${kind.cls}" title="${escapeAttr(tip)}">${escapeHtml(kind.label)}</span>
              ${refs.map((r) => `<span class="modal-faq-ref">${escapeHtml(r)}</span>`).join("")}
              ${entry.u ? `<span class="modal-faq-date">更新于 ${escapeHtml(entry.u)}</span>` : ""}
            </div>
            <div class="modal-faq-body">${bodyHtml}</div>
          </article>`;
    };
    const current = entries.filter((e) => !e.x);
    const replaced = entries.filter((e) => e.x);
    const items =
      current.map(renderItem).join("") +
      (replaced.length
        ? `<details class="rule-legacy modal-faq-legacy"><summary>规则勘误（FAQ）</summary>
             <p class="muted-meta">以下 FAQ 说法已被《阿卡姆魔典》取代，仅供对照。</p>
             <div class="rule-legacy-item"><strong class="rule-legacy-label">FAQ：</strong>${replaced.map(renderItem).join("")}</div>
           </details>`
        : "");
    const hasGrimoire = entries.some((e) => e.k === "grimoire");
    const hasAdb = entries.some((e) => e.k !== "grimoire");
    const reprintNote =
      faqCode !== card.code ? `<p class="muted-meta">本卡是 #${escapeHtml(faqCode)} 的重印版，沿用原卡的 FAQ。</p>` : "";
    const synced = data.meta && data.meta.synced_at ? `，同步于 ${escapeHtml(data.meta.synced_at)}` : "";
    return `<details class="modal-faq-box" open>
        ${head(`${entries.reduce((n, e) => n + Math.max(1, (String(e.en || "").match(/^- /gm) || []).length), 0)} 条`)}
        ${reprintNote}
        ${items}
        <p class="modal-faq-note">来源：${[hasGrimoire ? `《阿卡姆魔典》v${escapeHtml((data.meta && data.meta.grimoire_version) || "1.1")}（规则冲突时以魔典为准）` : "", hasAdb ? `ArkhamDB 卡牌 FAQ${synced}` : ""].filter(Boolean).join("；")}。中文为本站翻译，非官方译文；如有出入，以英文原文为准。</p>
      </details>`;
  }

  function closeCardModal() {
    const modal = document.getElementById("card-modal");
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    state.modalCode = "";
    state.modalSpoilerOkCode = "";
    syncUrlHash();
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

    // Spoiler guard: with spoilers hidden, an encounter or scenario card reached by a shared
    // link or an exact code search asks once before showing its text and art.
    if (card.is_encounter && !state.spoilers && state.modalSpoilerOkCode !== card.code) {
      const pk = store.packByCode.get(card.pack_code);
      document.getElementById("card-modal-body").innerHTML = `
        <div class="modal-spoiler-veil">
          <p class="modal-spoiler-title">这是一张剧本 / 遭遇卡（#${escapeHtml(card.code)}${pk ? ` · ${escapeHtml(pk.name || pk.real_name || "")}` : ""}）</p>
          <p class="muted-meta">遭遇剧透目前是隐藏的。查看它可能会提前知道剧情或遭遇内容。</p>
          <button type="button" class="btn btn-gold" id="modal-spoiler-reveal">仍然查看这张卡</button>
        </div>
      `;
      return;
    }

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

    const parallelPair = getInvestigatorParallelPair(card);
    const parallelSwitchHtml = parallelPair
      ? `<div class="modal-parallel-switch" role="group" aria-label="切换原版或平行版调查员">
           <button type="button" class="seg-btn btn-xs${!parallelPair.isParallelCurrent ? " is-active" : ""}" data-modal-inv-variant="${escapeAttr(parallelPair.origCard.code)}"${!parallelPair.isParallelCurrent ? ' aria-pressed="true"' : ' aria-pressed="false"'}>原版</button>
           <button type="button" class="seg-btn btn-xs${parallelPair.isParallelCurrent ? " is-active" : ""}" data-modal-inv-variant="${escapeAttr(parallelPair.parallelCard.code)}"${parallelPair.isParallelCurrent ? ' aria-pressed="true"' : ' aria-pressed="false"'}>平行版</button>
         </div>`
      : "";

    const renderDualBlock = (title, zhStr, enStr, headerExtraHtml = "") => {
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
      const headHtml = headerExtraHtml
        ? `<div class="modal-text-head"><h4>${escapeHtml(title)}</h4>${headerExtraHtml}</div>`
        : `<h4>${escapeHtml(title)}</h4>`;
      return `<div class="modal-text-block">${headHtml}${inner}</div>`;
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
               : ""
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

    const artTipText = `点击卡图查看高清原图${hasBackArt ? " · 按 F 键快速正反翻面" : ""}`;
    const artColHtml = `
      <div class="modal-art-col">
        <div class="modal-art-head-bar">
          ${artControlsHtml}
          <span class="ah-tip-icon is-bottom" tabindex="0" role="note" data-tip="${escapeAttr(artTipText)}" aria-label="${escapeAttr(artTipText)}">!</span>
        </div>
        <div class="modal-art-stage${card.img_land ? " is-landscape" : ""}">
          ${artStageHtml}
        </div>
      </div>
    `;

    const body = document.getElementById("card-modal-body");
    const isPlayerNonInv = !card.is_encounter && card.type_code !== "investigator";
    const usage = isPlayerNonInv ? getCardUsage(card.code, null) : null;
    let inlineUsageHtml = "";
    if (isPlayerNonInv) {
      if (usage) {
        const topInvStr = usage.global.topInvestigators.length
          ? ` · 常用调查员：${usage.global.topInvestigators
              .slice(0, 4)
              .map((t) => {
                const ic = store.cardByCode.get(t.invCode);
                return `${ic ? ic.name : t.invCode} (${t.count}/${t.invLineages})`;
              })
              .join("、")}`
          : "";
        const usageDetailTip = `去重 ${usage.global.totalLineages} 条构筑路线 · 全局占比 ${(usage.global.globalRate * 100).toFixed(1)}% · 平均带入 ${usage.avgCopies > 0 ? usage.avgCopies.toFixed(2) : "0"} 张/副${topInvStr}`;
        inlineUsageHtml = `
          <div class="modal-usage-inline">
            <span class="modal-usage-lbl">我的牌组采用率</span>
            <span class="badge badge-usage">${(usage.rate * 100).toFixed(1)}% (${usage.usedCount}/${usage.denomCount})</span>
            <span class="ah-tip-icon is-left" tabindex="0" role="note" data-tip="${escapeAttr(usageDetailTip)}" aria-label="${escapeAttr(usageDetailTip)}">!</span>
          </div>
        `;
      } else {
        const emptyUsageTip = "尚无本地套牌记录；在卡组工坊新建或导入套牌后自动统计使用率";
        inlineUsageHtml = `
          <div class="modal-usage-inline is-empty">
            <span class="modal-usage-lbl">我的牌组采用率</span>
            <span class="modal-usage-empty-val">—</span>
            <span class="ah-tip-icon is-left" tabindex="0" role="note" data-tip="${escapeAttr(emptyUsageTip)}" aria-label="${escapeAttr(emptyUsageTip)}">!</span>
          </div>
        `;
      }
    }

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
            <div class="modal-title-row">
              <h2 id="modal-card-title">${card.is_unique ? '<span class="unique-star">✦</span>' : ""}${escapeHtml(cardTitle)}</h2>
              ${inlineUsageHtml}
            </div>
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
          ${extModalSection}
          ${tabooSection}

          ${renderDualBlock("正面规则文本 · Front Text", frontZh, frontEn, parallelSwitchHtml)}
          ${renderDualBlock(card.back_name ? `背面 · ${card.back_name}` : "背面文本 · Back Text", backZh, backEn)}
          ${renderDualBlock("定制选项 · Customization Options", custZh, custEn)}
          ${backLinkHtml}
          ${kwChipsHtml}
          ${renderCardFaqSection(card, lang)}
        </div>
      </div>`;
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
          ? `<div class="kw-callout is-s2"><strong>补充说明：</strong>${renderRichMarkdown(kw.season2_notes)}</div>`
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
    closeGlobalSearch();
    closeOpenMultiSelect();
    state.cardKeywords = slug ? [slug] : [];
    state.cardPage = 1;
    renderMultiSelectDropdown("keyword");
    switchTab("cards");
  }

  // ========================================================================
  // URL Hash Deep-Linking & Global Quick Search (Ctrl+K / ⌘K)
  // ========================================================================

  const VALID_TABS = new Set(["decks", "cards", "investigators", "keywords", "rules", "taboo"]);

  function syncUrlHash() {
    if (state.suppressHashSync) return;
    const params = new URLSearchParams();
    if (state.activeTab && state.activeTab !== "decks") {
      params.set("tab", state.activeTab);
    }
    if (state.activeTab === "rules" && state.activeRuleId) {
      params.set("rule", state.activeRuleId);
    }
    if (state.modalCode && !document.getElementById("card-modal")?.hidden) {
      params.set("card", state.modalCode);
    }
    const nextHash = params.toString() ? `#${params.toString()}` : "";
    if (window.location.hash === nextHash) return;
    try {
      const base = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", base + nextHash);
    } catch {
      // Ignore security errors under restricted file:// environments
    }
  }

  function applyUrlHashState() {
    const raw = (window.location.hash || "").replace(/^#/, "").trim();
    if (!raw) return false;
    const params = new URLSearchParams(raw);
    const tabParam = params.get("tab");
    const ruleParam = params.get("rule");
    const cardParam = params.get("card");
    const kwParam = params.get("kw");
    const deckParam = params.get("deck");

    state.suppressHashSync = true;
    try {
      if (ruleParam) {
        const entry = resolveRuleEntry(ruleParam);
        if (entry) {
          state.activeRuleId = entry.slug || entry.id;
        }
      }
      if (tabParam && VALID_TABS.has(tabParam)) {
        switchTab(tabParam);
      } else if (ruleParam) {
        switchTab("rules");
      }
      if (cardParam && store.cardByCode.has(cardParam)) {
        openCardModal(cardParam);
      } else if (cardParam && store.data?.meta?.encounter_deferred) {
        // An encounter card whose data is still on its way: open it when it arrives.
        state.pendingHashCard = cardParam;
      }
      if (kwParam) {
        openKeywordDrawer(kwParam);
      }
      if (deckParam && window.ArkhamDeckBuilder && window.ArkhamDeckBuilder.openImportWithText) {
        // A shared link (#deck=AL1:...): show the import box filled in; nothing is saved until confirmed.
        switchTab("decks");
        window.ArkhamDeckBuilder.openImportWithText(deckParam);
      }
    } finally {
      state.suppressHashSync = false;
    }
    syncUrlHash();
    return Boolean((tabParam && VALID_TABS.has(tabParam)) || ruleParam || deckParam);
  }

  function openGlobalSearch(initialQuery) {
    const modal = document.getElementById("global-search-modal");
    const input = document.getElementById("global-search-input");
    const clearBtn = document.getElementById("global-search-clear");
    if (!modal || !input) return;

    if (typeof initialQuery === "string") {
      state.globalSearchQuery = initialQuery;
      input.value = initialQuery;
    } else {
      input.value = state.globalSearchQuery || "";
    }
    if (clearBtn) clearBtn.hidden = !input.value;

    state.globalSearchOpen = true;
    state.globalSearchActiveIdx = 0;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    renderGlobalSearchResults();
    setTimeout(() => {
      input.focus();
      input.select();
    }, 10);
  }

  function closeGlobalSearch() {
    const modal = document.getElementById("global-search-modal");
    if (!modal || modal.hidden) return;
    if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    state.globalSearchOpen = false;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function buildGlobalSearchMatches(rawQuery) {
    const q = String(rawQuery || "").trim().toLowerCase();
    const cleanCodeQuery = q.replace(/^#/, "");
    const groups = [];

    if (!q) {
      // Curated quick-access palette when empty
      const quickRules = [
        "Skill_Test_Timing",
        "Phase_Sequence_Timing",
        "Attack_of_Opportunity",
        "Action"
      ]
        .map((id) => resolveRuleEntry(id))
        .filter(Boolean);

      const quickKws = ["fast", "hunter", "aloof", "retaliate", "myriad", "customizable"]
        .map((slug) => store.kwBySlug.get(slug))
        .filter(Boolean);

      const quickInvs = store.coreInvestigators.slice(0, 4);

      if (quickRules.length) {
        groups.push({
          title: "高频规则 · Quick Rules",
          items: quickRules.map((r) => ({
            kind: "rule",
            id: r.slug || r.id,
            title: r.title_zh || r.title_en,
            sub: r.title_en || "",
            badge: "规则参考",
            hint: "跳转条文"
          }))
        });
      }
      if (quickKws.length) {
        groups.push({
          title: "常用关键词 · Keywords",
          items: quickKws.map((kw) => ({
            kind: "keyword",
            id: kw.slug,
            title: kw.name_zh,
            sub: `${kw.name_en}${kw.summary_zh ? ` · ${kw.summary_zh.slice(0, 44)}` : ""}`,
            badge: "关键词",
            hint: "侧边抽屉"
          }))
        });
      }
      if (quickInvs.length) {
        groups.push({
          title: "调查员 · Investigators",
          items: quickInvs.map((inv) => ({
            kind: "investigator",
            id: inv.code,
            title: inv.name || inv.real_name,
            sub: `${getFactionLabel(inv)} · #${inv.code}${inv.subname ? ` · ${inv.subname}` : ""}`,
            badge: getFactionLabel(inv),
            factionClass: getFactionClass(inv),
            canBuild: !inv.is_encounter && !inv.encounter_code,
            hint: "查看卡图"
          }))
        });
      }
      return groups;
    }

    const SYNONYM_MAP = {
      "闪避": ["闪避", "躲避"],
      "躲避": ["躲避", "闪避"],
      "理智": ["理智", "神志", "恐惧"],
      "神智": ["神智", "神志", "恐惧"],
      "血量": ["血量", "生命", "伤害"],
      "大败": ["大败", "自动失败"],
      "触手": ["触手", "自动失败"],
      "行动窗口": ["行动窗口", "玩家窗口"]
    };
    const terms = q.split(/\s+/).filter(Boolean);
    const matchesAllTerms = (hay) =>
      terms.every((t) => {
        const alts = SYNONYM_MAP[t];
        return alts ? alts.some((a) => hay.includes(a)) : hay.includes(t);
      });

    // 1. Keywords (fast table reference via drawer)
    const kwHits = [];
    for (const kw of store.keywords) {
      const zh = String(kw.name_zh || "").toLowerCase();
      const en = String(kw.name_en || "").toLowerCase();
      const aliases = (kw.aliases_zh || []).map((a) => String(a).toLowerCase());
      const hay = [zh, en, ...aliases, kw.slug, kw.summary_zh, kw.rules_zh].filter(Boolean).join(" ").toLowerCase();
      if (!matchesAllTerms(hay)) continue;
      let score = 10;
      if (zh === q || en === q || aliases.includes(q)) score = 100;
      else if (zh.startsWith(q) || en.startsWith(q)) score = 80;
      else if (zh.includes(q) || en.includes(q)) score = 60;
      kwHits.push({ kw, score });
    }
    kwHits.sort((a, b) => b.score - a.score);
    if (kwHits.length) {
      groups.push({
        title: `关键词 (${kwHits.length})`,
        items: kwHits.slice(0, 5).map(({ kw }) => ({
          kind: "keyword",
          id: kw.slug,
          title: kw.name_zh,
          sub: `${kw.name_en}${kw.summary_zh ? ` · ${kw.summary_zh.slice(0, 56)}` : ""}`,
          badge: "关键词",
          hint: "侧边抽屉"
        }))
      });
    }

    // 2. Investigators
    const invHits = [];
    for (const inv of store.allInvestigators) {
      if (!state.spoilers && inv.is_encounter && inv.code !== cleanCodeQuery) continue;
      if (!matchesAllTerms(inv._search)) continue;
      const zh = String(inv.name || "").toLowerCase();
      const en = String(inv.real_name || "").toLowerCase();
      let score = inv.is_core_investigator ? 20 : 12;
      if (String(inv.code).toLowerCase() === cleanCodeQuery) score += 100;
      else if (zh === q || en === q) score += 90;
      else if (zh.startsWith(q) || en.startsWith(q)) score += 70;
      else if (zh.includes(q) || en.includes(q)) score += 50;
      invHits.push({ inv, score });
    }
    invHits.sort((a, b) => b.score - a.score);
    if (invHits.length) {
      groups.push({
        title: `调查员 (${invHits.length})`,
        items: invHits.slice(0, 4).map(({ inv }) => ({
          kind: "investigator",
          id: inv.code,
          title: inv.name || inv.real_name,
          sub: `${inv.real_name || ""}${inv.subname ? ` · ${inv.subname}` : ""} · 意${inv.skill_willpower ?? "-"} 智${inv.skill_intellect ?? "-"} 战${inv.skill_combat ?? "-"} 敏${inv.skill_agility ?? "-"}`,
          badge: `${getFactionLabel(inv)} #${inv.code}`,
          factionClass: getFactionClass(inv),
          canBuild: !inv.is_encounter && !inv.encounter_code,
          hint: "查看档案"
        }))
      });
    }

    // 3. Cards (non-investigator, spoiler-safe unless exact code match)
    const cardHits = [];
    for (const c of store.cards) {
      if (c.type_code === "investigator") continue;
      const isExactCode = String(c.code).toLowerCase() === cleanCodeQuery;
      if (!state.spoilers && c.is_encounter && !isExactCode) continue;
      if (!isExactCode && !matchesAllTerms(c._search)) continue;
      const zh = String(c.name || "").toLowerCase();
      const en = String(c.real_name || "").toLowerCase();
      let score = 10;
      if (isExactCode) score = 120;
      else if (zh === q || en === q) score = 95;
      else if (zh.startsWith(q) || en.startsWith(q)) score = 75;
      else if (zh.includes(q) || en.includes(q)) score = 55;
      else if (String(c.traits || "").toLowerCase().includes(q)) score = 35;
      cardHits.push({ card: c, score });
    }
    cardHits.sort((a, b) => b.score - a.score || String(a.card.code).localeCompare(String(b.card.code)));
    if (cardHits.length) {
      groups.push({
        title: `卡牌图鉴 (${cardHits.length}${!state.spoilers ? (cardHits.some((h) => h.card && h.card.is_encounter) ? " · 含按编号精确匹配的剧本卡" : " · 仅玩家卡") : ""})`,
        items: cardHits.slice(0, 8).map(({ card }) => {
          const typeShort = TYPE_META[card.type_code]?.split(" ")[0] || card.type_code;
          const xpStr = typeof card.xp === "number" && card.xp > 0 ? ` (${card.xp} XP)` : "";
          return {
            kind: "card",
            id: card.code,
            title: `${card.name || card.real_name}${xpStr}`,
            sub: `${card.real_name || ""} · ${getFactionLabel(card)} · ${typeShort}${card.traits ? ` · ${card.traits}` : ""}`,
            badge: `#${card.code}`,
            factionClass: getFactionClass(card),
            hint: "卡牌详情"
          };
        })
      });
    }

    // 4. Rules Reference
    const ruleHits = [];
    for (const r of store.rules) {
      const zh = String(r.title_zh || "").toLowerCase();
      const en = String(r.title_en || "").toLowerCase();
      const hay = [zh, en, r.summary_zh, r.body_md_zh, r.season2_notes, r.id].filter(Boolean).join(" ").toLowerCase();
      if (!matchesAllTerms(hay)) continue;
      let score = 10;
      if (zh === q || en === q) score = 95;
      else if (zh.startsWith(q) || en.startsWith(q)) score = 75;
      else if (zh.includes(q) || en.includes(q)) score = 55;
      ruleHits.push({ rule: r, score });
    }
    ruleHits.sort((a, b) => b.score - a.score);
    if (ruleHits.length) {
      groups.push({
        title: `官方规则参考 (${ruleHits.length})`,
        items: ruleHits.slice(0, 6).map(({ rule }) => ({
          kind: "rule",
          id: rule.slug || rule.id,
          title: rule.title_zh || rule.title_en,
          sub: `${rule.title_en || ""}${rule.summary_zh ? ` · ${rule.summary_zh.slice(0, 52)}` : ""}`,
          badge: rule.section === "appendix" ? "附录" : rule.section === "intro" ? "导论" : `规则 ${rule.letter || ""}`.trim(),
          hint: "跳转规则"
        }))
      });
    }

    return groups;
  }

  function renderGlobalSearchResults() {
    const container = document.getElementById("global-search-results");
    const countEl = document.getElementById("global-search-count");
    if (!container) return;

    const q = state.globalSearchQuery.trim();
    const qLower = q.toLowerCase();
    const groups = buildGlobalSearchMatches(q);
    const flatItems = [];
    for (const g of groups) {
      for (const item of g.items) flatItems.push(item);
    }
    state.globalSearchItems = flatItems;

    if (state.globalSearchActiveIdx >= flatItems.length) {
      state.globalSearchActiveIdx = Math.max(0, flatItems.length - 1);
    }

    if (countEl) {
      countEl.textContent = q ? `展示前 ${flatItems.length} 项高相关结果` : "快捷入口";
    }

    if (!flatItems.length) {
      container.innerHTML = `
        <div class="gsearch-empty">
          <p>未找到与 “<strong>${escapeHtml(q)}</strong>” 匹配的卡牌、关键词或规则。</p>
          ${!state.spoilers ? '<p class="muted-meta">若在查找剧本或遭遇卡牌，可在顶栏开启「遭遇剧透开关」后再试。</p>' : ""}
        </div>
      `;
      return;
    }

    let flatIdx = 0;
    container.innerHTML = groups
      .map((grp) => {
        const rowsHtml = grp.items
          .map((item) => {
            const idx = flatIdx++;
            const isActive = idx === state.globalSearchActiveIdx;
            return `
              <div
                class="gsearch-item ${item.factionClass || ""}${isActive ? " is-active" : ""}"
                role="option"
                aria-selected="${isActive ? "true" : "false"}"
                data-gsearch-idx="${idx}"
              >
                <div class="gsearch-item-main">
                  <div class="gsearch-item-title-row">
                    <span class="badge gsearch-badge">${escapeHtml(item.badge)}</span>
                    <strong class="gsearch-item-title">${highlightQueryHtml(item.title, qLower)}</strong>
                  </div>
                  ${item.sub ? `<div class="gsearch-item-sub">${highlightQueryHtml(item.sub, qLower)}</div>` : ""}
                </div>
                <div class="gsearch-item-actions">
                  ${
                    item.canBuild
                      ? `<button type="button" class="btn btn-xs btn-gold" data-gsearch-build="${escapeAttr(item.id)}" title="用此调查员新建卡组">组牌</button>`
                      : ""
                  }
                  <span class="gsearch-item-hint">${escapeHtml(item.hint)} ↵</span>
                </div>
              </div>
            `;
          })
          .join("");
        return `
          <div class="gsearch-group">
            <div class="gsearch-group-title">${escapeHtml(grp.title)}</div>
            ${rowsHtml}
          </div>
        `;
      })
      .join("");
  }

  function activateGlobalSearchItem(idx) {
    const item = state.globalSearchItems[idx];
    if (!item) return;
    closeGlobalSearch();
    if (item.kind === "keyword") {
      openKeywordDrawer(item.id);
    } else if (item.kind === "rule") {
      closeKeywordDrawer();
      closeCardModal();
      openRuleById(item.id);
    } else if (item.kind === "card" || item.kind === "investigator") {
      openCardModal(item.id);
    }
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
      const f = btn.dataset.faction || "";
      if (!f) {
        state.cardFactions = [];
      } else if (state.cardFactions.includes(f)) {
        state.cardFactions = state.cardFactions.filter((x) => x !== f);
      } else {
        state.cardFactions = [...state.cardFactions, f];
      }
      state.cardPage = 1;
      syncFactionPillsUI();
      renderCardsView();
    });

    const filtersGridEl = document.getElementById("cards-filters-grid");
    if (filtersGridEl) {
      filtersGridEl.addEventListener("click", (e) => {
        const toggleBtn = e.target.closest("[data-ms-toggle]");
        if (toggleBtn) {
          e.stopPropagation();
          const msKey = toggleBtn.dataset.msToggle;
          const prevKey = state.openMsKey;
          state.openMsKey = prevKey === msKey ? "" : msKey;
          if (prevKey && prevKey !== msKey) {
            renderMultiSelectDropdown(prevKey);
          }
          renderMultiSelectDropdown(msKey);
          if (state.openMsKey === msKey) {
            const searchInp = document.querySelector(`#${MS_DROPDOWN_SPECS[msKey].elId} .ms-search-input`);
            if (searchInp) searchInp.focus();
          }
          return;
        }
        const clearBtn = e.target.closest("[data-ms-clear]");
        if (clearBtn) {
          e.stopPropagation();
          const msKey = clearBtn.dataset.msClear;
          const spec = MS_DROPDOWN_SPECS[msKey];
          if (!spec) return;
          state[spec.stateProp] = [];
          state.msSearchByKey[msKey] = "";
          renderMultiSelectDropdown(msKey);
          if (msKey === "cycle") {
            renderMultiSelectDropdown("pack");
            renderMultiSelectDropdown("encounter");
          } else if (msKey === "pack") {
            renderMultiSelectDropdown("encounter");
          }
          state.cardPage = 1;
          renderCardsView();
        }
      });

      filtersGridEl.addEventListener("change", (e) => {
        const chk = e.target.closest("input.ms-checkbox[data-ms-opt]");
        if (!chk) return;
        const msKey = chk.dataset.msOpt;
        const spec = MS_DROPDOWN_SPECS[msKey];
        if (!spec) return;
        const val = chk.value;
        const cur = state[spec.stateProp] || [];
        if (chk.checked) {
          if (!cur.includes(val)) state[spec.stateProp] = [...cur, val];
        } else {
          state[spec.stateProp] = cur.filter((x) => x !== val);
        }
        chk.closest(".ms-option")?.classList.toggle("is-checked", chk.checked);
        updateMsTriggerInPlace(msKey);

        if (msKey === "cycle") {
          renderMultiSelectDropdown("pack");
          renderMultiSelectDropdown("encounter");
        } else if (msKey === "pack") {
          renderMultiSelectDropdown("encounter");
        }
        state.cardPage = 1;
        renderCardsView();
      });

      filtersGridEl.addEventListener("input", (e) => {
        const searchInp = e.target.closest("input.ms-search-input[data-ms-search]");
        if (!searchInp) return;
        const msKey = searchInp.dataset.msSearch;
        state.msSearchByKey[msKey] = searchInp.value;
        const listEl = searchInp.closest(".ms-panel")?.querySelector(".ms-list");
        if (listEl) {
          listEl.innerHTML = renderMsOptionsListHtml(msKey);
        }
      });
    }

    document.getElementById("filter-taboo").addEventListener("change", (e) => {
      state.cardTaboo = e.target.value;
      state.cardPage = 1;
      renderCardsView();
    });

    document.getElementById("cards-filters-toggle-btn")?.addEventListener("click", () => {
      state.cardsFiltersOpen = !state.cardsFiltersOpen;
      syncCardsFilterToggleUI();
    });

    document.getElementById("cards-adv-toggle-btn")?.addEventListener("click", () => {
      state.cardsAdvOpen = !state.cardsAdvOpen;
      syncCardsAdvToggleUI();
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
      syncCardsAdvToggleUI();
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
        syncCardsAdvToggleUI();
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
        syncCardsAdvToggleUI();
        renderCardsView();
      }
    });
    document.querySelectorAll("#cards-advanced-filters [data-icon-key]").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        state.cardIcons[e.target.dataset.iconKey] = Number(e.target.value) || 0;
        state.cardPage = 1;
        syncCardsAdvToggleUI();
        renderCardsView();
      });
    });
    document.getElementById("cards-wild-counts-skill")?.addEventListener("change", (e) => {
      state.cardIcons.wildCountsAsSkill = e.target.checked;
      state.cardPage = 1;
      syncCardsAdvToggleUI();
      renderCardsView();
    });
    document.getElementById("cards-hide-return")?.addEventListener("change", (e) => {
      state.cardHideReturn = e.target.checked;
      renderMultiSelectDropdown("pack");
      renderMultiSelectDropdown("encounter");
      state.cardPage = 1;
      syncCardsAdvToggleUI();
      renderCardsView();
    });
    document.getElementById("cards-only-latest")?.addEventListener("change", (e) => {
      state.cardOnlyLatest = e.target.checked;
      state.cardPage = 1;
      renderCardsView();
    });
    document.getElementById("cards-hide-curse")?.addEventListener("change", (e) => {
      state.cardHideCurse = e.target.checked;
      state.cardPage = 1;
      renderCardsView();
    });
    document.getElementById("cards-hide-exclusive")?.addEventListener("change", (e) => {
      state.cardHideExclusive = e.target.checked;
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
      state.cardFactions = [];
      state.cardCycles = [];
      state.cardPacks = [];
      state.cardEncounters = [];
      state.cardHideReturn = false;
      state.cardOnlyLatest = false;
      state.cardHideCurse = false;
      state.cardHideExclusive = false;
      state.cardTypes = [];
      state.cardXps = [];
      state.cardSlots = [];
      state.cardCosts = [];
      state.cardKeywords = [];
      state.openMsKey = "";
      state.msSearchByKey = {};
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
      renderAllMultiSelectDropdowns();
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
      const onlyLatestChk = document.getElementById("cards-only-latest");
      if (onlyLatestChk) onlyLatestChk.checked = false;
      const hideCurseChk = document.getElementById("cards-hide-curse");
      if (hideCurseChk) hideCurseChk.checked = false;
      const hideExclusiveChk = document.getElementById("cards-hide-exclusive");
      if (hideExclusiveChk) hideExclusiveChk.checked = false;
      renderCardsTraitPills();
      syncFactionPillsUI();
      syncCardsAdvToggleUI();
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
        const toolbarEl = document.querySelector("#view-cards .results-toolbar") || document.getElementById("cards-container");
        toolbarEl.scrollIntoView({ behavior: "smooth", block: "start" });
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

    document.addEventListener("click", (e) => {
      if (e.target.closest("#modal-spoiler-reveal") && state.modalCode) {
        state.modalSpoilerOkCode = state.modalCode;
        renderCardModal();
      }
    });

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

    // Global Quick Search (Ctrl+K / ⌘K) & Back-to-Top button
    const globalSearchBtn = document.getElementById("global-search-btn");
    if (globalSearchBtn) {
      globalSearchBtn.addEventListener("click", () => openGlobalSearch());
    }
    const gsearchModal = document.getElementById("global-search-modal");
    const gsearchInput = document.getElementById("global-search-input");
    const gsearchClear = document.getElementById("global-search-clear");
    if (gsearchInput) {
      gsearchInput.addEventListener(
        "input",
        debounce((e) => {
          state.globalSearchQuery = e.target.value;
          state.globalSearchActiveIdx = 0;
          if (gsearchClear) gsearchClear.hidden = !state.globalSearchQuery;
          renderGlobalSearchResults();
        }, 60)
      );
      gsearchInput.addEventListener("keydown", (e) => {
        const len = state.globalSearchItems.length;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (len > 0) {
            state.globalSearchActiveIdx = (state.globalSearchActiveIdx + 1) % len;
            renderGlobalSearchResults();
            document.querySelector(".gsearch-item.is-active")?.scrollIntoView({ block: "nearest" });
          }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (len > 0) {
            state.globalSearchActiveIdx = (state.globalSearchActiveIdx - 1 + len) % len;
            renderGlobalSearchResults();
            document.querySelector(".gsearch-item.is-active")?.scrollIntoView({ block: "nearest" });
          }
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (len > 0) activateGlobalSearchItem(state.globalSearchActiveIdx);
        }
      });
    }
    if (gsearchClear && gsearchInput) {
      gsearchClear.addEventListener("click", () => {
        state.globalSearchQuery = "";
        gsearchInput.value = "";
        gsearchClear.hidden = true;
        state.globalSearchActiveIdx = 0;
        renderGlobalSearchResults();
        gsearchInput.focus();
      });
    }
    if (gsearchModal) {
      gsearchModal.addEventListener("click", (e) => {
        if (e.target.closest("[data-close-gsearch]")) {
          closeGlobalSearch();
          return;
        }
        const buildBtn = e.target.closest("[data-gsearch-build]");
        if (buildBtn && window.ArkhamDeckBuilder) {
          e.stopPropagation();
          const invCode = buildBtn.dataset.gsearchBuild;
          closeGlobalSearch();
          window.ArkhamDeckBuilder.openWithInvestigator(invCode);
          return;
        }
        const row = e.target.closest("[data-gsearch-idx]");
        if (row) {
          activateGlobalSearchItem(Number(row.dataset.gsearchIdx));
        }
      });
    }

    const backToTopBtn = document.getElementById("back-to-top-btn");
    if (backToTopBtn) {
      window.addEventListener(
        "scroll",
        () => {
          backToTopBtn.hidden = window.scrollY < 420;
        },
        { passive: true }
      );
      backToTopBtn.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    // Phones: the header slides out of view while scrolling down and returns on any
    // scroll up, so it does not keep a band of the small screen covered.
    const siteHeader = document.querySelector(".site-header");
    if (siteHeader && window.matchMedia) {
      const phoneMq = window.matchMedia("(max-width: 760px)");
      let lastScrollY = window.scrollY;
      let headerTick = false;
      const updateHeader = () => {
        headerTick = false;
        const y = window.scrollY;
        if (!phoneMq.matches || y <= siteHeader.offsetHeight) {
          siteHeader.classList.remove("is-scrolled-away");
          lastScrollY = y;
          return;
        }
        if (y > lastScrollY + 8) {
          siteHeader.classList.add("is-scrolled-away");
          lastScrollY = y;
        } else if (y < lastScrollY - 8) {
          siteHeader.classList.remove("is-scrolled-away");
          lastScrollY = y;
        }
      };
      window.addEventListener(
        "scroll",
        () => {
          if (!headerTick) {
            headerTick = true;
            requestAnimationFrame(updateHeader);
          }
        },
        { passive: true }
      );
    }

    window.addEventListener("hashchange", () => {
      applyUrlHashState();
    });

    // Global delegated clicks (keyword pills, rule links, cards, modals, drawers)
    document.addEventListener("click", (e) => {
      if (state.openMsKey && !e.target.closest(".ms-dropdown")) {
        closeOpenMultiSelect();
      }
      if (e.target.closest(".ah-tip-icon")) {
        e.stopPropagation();
        return;
      }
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

      const invVariantBtn = e.target.closest("[data-modal-inv-variant]");
      if (invVariantBtn) {
        e.stopPropagation();
        const targetCode = invVariantBtn.dataset.modalInvVariant;
        if (!targetCode || targetCode === state.modalCode || !store.cardByCode.has(targetCode)) return;
        const curIdx = state.modalListCodes.indexOf(state.modalCode);
        if (curIdx >= 0 && !state.modalListCodes.includes(targetCode)) {
          const nextList = state.modalListCodes.slice();
          nextList[curIdx] = targetCode;
          state.modalListCodes = nextList;
        }
        state.modalCode = targetCode;
        const nextCard = store.cardByCode.get(targetCode);
        if (nextCard && nextCard.type_code === "investigator" && !(nextCard.cycle_code === "parallel" && nextCard.alternate_of_code)) {
          state.modalOrigInvCode = nextCard.code;
        }
        renderCardModal();
        syncUrlHash();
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

      const copyRuleBtn = e.target.closest("[data-copy-rule-link]");
      if (copyRuleBtn) {
        e.stopPropagation();
        const ruleKey = copyRuleBtn.dataset.copyRuleLink || "";
        const baseOrigin =
          window.location.origin && window.location.origin !== "null" ? window.location.origin : "";
        const shareUrl = `${baseOrigin}${window.location.pathname}#tab=rules&rule=${encodeURIComponent(ruleKey)}`;
        const showCopied = () => {
          copyRuleBtn.textContent = "已复制 ✓";
          copyRuleBtn.classList.add("is-copied");
          setTimeout(() => {
            copyRuleBtn.textContent = "复制链接";
            copyRuleBtn.classList.remove("is-copied");
          }, 1500);
        };
        if (window.ArkhamAndroidBridge && typeof window.ArkhamAndroidBridge.copyToClipboard === "function") {
          window.ArkhamAndroidBridge.copyToClipboard(shareUrl);
          showCopied();
        } else if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(shareUrl).then(showCopied).catch(showCopied);
        } else {
          showCopied();
        }
        return;
      }

      const tabooCodeBtn = e.target.closest("[data-taboo-open-code]");
      if (tabooCodeBtn) {
        e.stopPropagation();
        openCardModal(tabooCodeBtn.dataset.tabooOpenCode, {
          tabooVersion: tabooCodeBtn.dataset.tabooOpenVer,
          listCodes: Array.from(document.querySelectorAll(".taboo-card[data-taboo-code]")).map(
            (el) => el.dataset.tabooCode
          )
        });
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
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        const gsm = document.getElementById("global-search-modal");
        if (gsm && !gsm.hidden) {
          closeGlobalSearch();
        } else {
          openGlobalSearch();
        }
        return;
      }
      if (e.key === "Escape") {
        dismissTopOverlay();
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

  function dismissTopOverlay() {
    if (state.openMsKey) {
      closeOpenMultiSelect();
      return true;
    }
    const lb = document.getElementById("art-lightbox");
    const gsm = document.getElementById("global-search-modal");
    const asm = document.getElementById("art-source-modal");
    const dim = document.getElementById("deck-import-modal");
    const kwDrawer = document.getElementById("kw-drawer");
    const cardModal = document.getElementById("card-modal");
    if (lb && !lb.hidden) {
      closeLightbox();
      return true;
    }
    if (gsm && !gsm.hidden) {
      closeGlobalSearch();
      return true;
    }
    if (asm && !asm.hidden) {
      closeArtSourceModal();
      return true;
    }
    if (dim && !dim.hidden) {
      if (document.activeElement && dim.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      dim.hidden = true;
      dim.setAttribute("aria-hidden", "true");
      return true;
    }
    if (kwDrawer && !kwDrawer.hidden) {
      closeKeywordDrawer();
      return true;
    }
    if (cardModal && !cardModal.hidden) {
      closeCardModal();
      return true;
    }
    if (window.ArkhamDeckBuilder && window.ArkhamDeckBuilder.closeHeroPicker && window.ArkhamDeckBuilder.closeHeroPicker()) {
      return true;
    }
    return false;
  }

  function updateApkDownloadLinkVisibility() {
    const link = document.getElementById("apk-download-link");
    if (!link) return;
    // Offer the download only where it can work: not inside the app itself, not from
    // file://, and only once the server reports that an APK has actually been built.
    link.hidden = true;
    if (window.ArkhamAndroidBridge || window.location.protocol === "file:" || typeof fetch !== "function") {
      return;
    }
    fetch("/api/health", { cache: "no-store" })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data) => {
        link.hidden = !(data && data.apk_available === true);
      })
      .catch(() => {
        link.hidden = true;
      });
  }

  function registerHostBridge() {
    window.__arkhamHandleAndroidBack = dismissTopOverlay;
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

  // ========================================================================
  // Deferred encounter cards (public website only)
  // ========================================================================
  // tools/build_static_site.py moves the encounter cards (about half the data) out of
  // data-bundle.js into data-encounter.js, so the page can start on a slow connection
  // before they arrive. They are hidden behind the spoiler switch by default anyway.

  function rerenderActiveView() {
    const tab = state.activeTab;
    if (tab === "cards") renderCardsView();
    else if (tab === "investigators") renderInvestigatorsView();
    else if (tab === "keywords") renderKeywordsView();
    else if (tab === "rules") renderRulesView();
    else if (tab === "taboo") renderTabooView();
    // The deck builder never lists encounter cards, so it is left alone (and keeps focus).
  }

  function mergeDeferredEncounterCards() {
    const d = window.ARKHAM_DATA;
    const extra = window.ARKHAM_ENCOUNTER_CARDS;
    window.ARKHAM_ENCOUNTER_CARDS = null;
    if (!d || !Array.isArray(extra)) return false;
    // Each entry is [index in the full card list, card]; inserting in index order rebuilds it.
    const cards = d.cards.slice();
    extra.sort((a, b) => a[0] - b[0]);
    for (const [idx, card] of extra) cards.splice(idx, 0, card);
    d.cards = cards;
    if (d.meta) delete d.meta.encounter_deferred;

    const tabooVersion = state.tabooVersion;
    buildDataIndex();
    state.tabooVersion = tabooVersion;
    refreshCardDerivedControls();
    rerenderActiveView();
    if (state.globalSearchOpen) renderGlobalSearchResults();
    const pending = state.pendingHashCard;
    state.pendingHashCard = "";
    if (pending && store.cardByCode.has(pending) && !state.modalCode) openCardModal(pending);
    return true;
  }

  function setEncounterBanner(mode, retry) {
    let el = document.getElementById("encounter-load-banner");
    if (mode === "hide") {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "encounter-load-banner";
      el.className = "encounter-load-banner";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.innerHTML = `剧本卡数据没有载入成功（网络较慢或中断）。玩家卡不受影响。<button type="button" class="btn btn-xs btn-gold">重试</button>`;
    el.querySelector("button").addEventListener("click", () => {
      setEncounterBanner("hide");
      retry();
    });
  }

  function loadDeferredEncounterCards() {
    const info = window.ARKHAM_DATA?.meta?.encounter_deferred;
    if (!info || !info.src) return Promise.resolve();
    state.encounterLoading = true;
    return new Promise((resolve) => {
      const attempt = () => {
        const script = document.createElement("script");
        script.src = info.src;
        script.async = true;
        script.onload = () => {
          state.encounterLoading = false;
          if (!mergeDeferredEncounterCards()) setEncounterBanner("show", attempt);
          resolve();
        };
        script.onerror = () => {
          script.remove();
          setEncounterBanner("show", attempt);
        };
        document.head.appendChild(script);
      };
      attempt();
    });
  }

  function init() {
    // On the website, data-bundle.js is fetched with a progress bar (see index.html) and
    // window.ARKHAM_DATA_READY settles once it has run.
    const ready = window.ARKHAM_DATA_READY;
    if (!window.ARKHAM_DATA && ready && typeof ready.then === "function") {
      ready.then(startApp, () => {});
      return;
    }
    startApp();
  }

  function startApp() {
    if (window.ArkhamBoot && typeof window.ArkhamBoot.done === "function") window.ArkhamBoot.done();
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
    updateApkDownloadLinkVisibility();
    registerHostBridge();
    bindEvents();
    const handledByHash = applyUrlHashState();
    if (!handledByHash && window.ArkhamDeckBuilder) {
      window.ArkhamDeckBuilder.render();
    }
    initDecksSubsystem();
    const encounterCards = loadDeferredEncounterCards();

    // One line that the native shells' launch tests wait for (see .github/workflows/ci.yml).
    // "storage" says whether on-device storage (where decks and settings live) works, and
    // "launches" counts starts on this device, so a test can see that data survives a restart.
    // On the website it waits for the deferred encounter cards, so the count is complete.
    encounterCards.then(() => setTimeout(() => {
      const tiles = document.querySelectorAll("#view-decks .hs-book-card").length;
      let storage = "ok";
      let launches = 0;
      try {
        const key = "arkham_library_launch_count";
        launches = (Number(window.localStorage.getItem(key)) || 0) + 1;
        window.localStorage.setItem(key, String(launches));
        if (window.localStorage.getItem(key) !== String(launches)) storage = "fail";
      } catch {
        storage = "fail";
      }
      console.info(
        `[ArkhamLibrary] ready cards=${window.ARKHAM_DATA.cards.length} tiles=${tiles} storage=${storage} launches=${launches}`
      );
    }, 1500));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

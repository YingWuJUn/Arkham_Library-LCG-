/* ==========================================================================
   Arkham Library — Hearthstone-Style Collection & Deck Builder (#view-decks)
   Supports: Deck Shelf + Cycle/Parallel Hero Picker + Top Multi-Select Cycle
   Filter Dock + Mana/XP/Taboo Controls + Two-Page Book / Compact Scroll Grid
   + Vertical Card Tile Tray + Live Mini Curve + Dynamic Investigator Options
   + Pack Pools + Side Deck + Customizable Cards + Local & Client-Engine
   Validation + Diagnostics & Mulligan Simulator + Upgrade Lineage Diff
   + Two-Way Client JSON Import/Export + Offline Dual-Perspective Usage Rate.
   ========================================================================== */
(function (root) {
  "use strict";

  const PICKER_PAGE_SIZE = 8; // Hearthstone 2-page spread: 4 cards/page x 2 pages
  const COMPACT_STEP = 60;    // Progressive batch size in vertical compact mode

  const ENGINE_ERROR_LABELS = {
    TOO_FEW_CARDS: "卡牌总张数不足",
    TOO_MANY_CARDS: "卡牌总张数超出上限",
    INVALID_CARD_COUNT: "单卡携带张数超出上限",
    DECK_REQUIREMENTS_NOT_MET: "未满足调查员构筑必需牌要求",
    FORBIDDEN: "包含不符合调查员权限或被禁止的卡牌",
    NON_LEGAL_CARD: "包含非合法卡牌",
    TOO_FEW_EXPERIENCE: "经验值不足",
    INVALID_INVESTIGATOR: "无效的调查员代码"
  };

  const FACTION_BOOKMARKS = [
    ["", "全部", "all"],
    ["guardian", "守护者", "guardian"],
    ["seeker", "探求者", "seeker"],
    ["rogue", "流浪者", "rogue"],
    ["mystic", "潜修者", "mystic"],
    ["survivor", "求生者", "survivor"],
    ["neutral", "中立", "neutral"],
    ["__dual__", "多职阶", "dual"]
  ];

  const MANA_CRYSTALS = [
    ["", "全", "全部费用"],
    ["0", "0", "0 费"],
    ["1", "1", "1 费"],
    ["2", "2", "2 费"],
    ["3", "3", "3 费"],
    ["4+", "4+", "4 费及以上"],
    ["X", "X", "X 费"],
    ["none", "无", "无费用（技能等）"]
  ];

  const XP_CRYSTALS = [
    ["", "全XP", "全部经验等级"],
    ["0", "0XP", "0 XP 基础卡"],
    ["1-5", "1-5XP", "1-5 XP 升级卡"]
  ];

  const ui = {
    activeDeckId: null,
    trayMode: "list",       // "list" (我的套牌) | "edit"
    shelfSelectedByLineage: {},
    heroPickerOpen: false,
    heroPickerFaction: "",
    heroPickerCycles: [],   // multi-select cycle codes in Hero Picker
    heroPickerSearch: "",
    heroPickerSelected: "01001",
    heroPickerFront: "01001",
    heroPickerBack: "01001",
    heroPickerTaboo: "off",

    bookTab: "collection",  // "collection" | "diagnostics" | "upgrades"
    previewMode: "book",    // "book" (2-page spread) | "compact" (dense vertical scroll)
    compactLimit: COMPACT_STEP,
    deckSortMode: "cost",   // "cost" | "type"
    showDeckSettings: false,
    showAdvancedFilters: false,
    cyclesOpen: false,      // the cycle chips stay hidden until the 循环筛选 button opens them
    mobilePane: "tome",     // phones show one column at a time: "tome" (pick cards) | "tray" (the deck)

    activeZone: "slots",    // "slots" | "sideSlots"
    showPackCustom: false,
    expandedCust: new Set(),

    // Collection Book / Grid filters
    onlyLegal: true,
    enforcePool: true,
    onlyLatest: false,
    hideCurse: false,
    hideExclusive: false,
    browseTaboo: "off",
    search: "",
    faction: "",
    cycles: [],             // multi-select cycle codes
    hideReturn: false,
    pack: "",
    type: "",
    xp: "",
    slot: "",
    cost: "",
    keyword: "",
    traitsInclude: [],
    traitsExclude: [],
    traitsMode: "AND",
    icons: {
      willpower: 0,
      intellect: 0,
      combat: 0,
      agility: 0,
      wild: 0,
      total: 0,
      wildCountsAsSkill: false
    },
    sort: "code_asc",
    page: 1,

    // Transient tactile feedback
    lastAddedCode: "",
    shakeCode: "",
    animTimer: null,

    // Engine validation / upgrade cache
    engineCheck: null,
    engineBusy: false,
    engineUpgradeCheck: null,

    // Mulligan & probability state
    simState: null,
    simMarked: new Set(),
    probMode: "trait",
    probValue: "武器",
    diagRefRounds: 12,

    // Upgrade baseline comparison
    compareDeckId: null,

    // Modal, IME & toast
    isComposing: false,
    modalMode: "import",
    exportKind: "json",
    exportFilename: "arkham-deck.json",
    toastMsg: "",
    toastTimer: null,
    bound: false
  };

  function host() {
    return root.ArkhamLibraryHost;
  }

  function esc(s) {
    return host().escapeHtml(s);
  }

  function escAttr(s) {
    return host().escapeAttr(s);
  }

  const SKILL_ICON_LIST = [
    ["willpower", "skill_willpower", "assets/icons/skill_willpower.svg", "意志"],
    ["intellect", "skill_intellect", "assets/icons/skill_intellect.svg", "智力"],
    ["combat",    "skill_combat",    "assets/icons/skill_combat.svg",    "战力"],
    ["agility",   "skill_agility",   "assets/icons/skill_agility.svg",   "敏捷"],
    ["wild",      "skill_wild",      "assets/icons/skill_wild.svg",      "狂野"]
  ];

  const INSPECT_ICON_SVG =
    '<svg class="hs-inspect-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.2"/><line x1="15.2" y1="15.2" x2="20.2" y2="20.2"/></svg>';

  function renderTipIcon(tipText, extraCls) {
    return `<span class="ah-tip-icon${extraCls ? ` ${extraCls}` : ""}" tabindex="0" role="note" data-tip="${escAttr(tipText)}" aria-label="${escAttr(tipText)}">!</span>`;
  }

  function renderSkillIcoImg(relPath, label) {
    const h = host();
    return `<img class="ah-skill-ico is-inline" src="${escAttr(h.assetUrl(relPath))}" alt="${escAttr(label)}" title="${escAttr(label)}">`;
  }

  function renderInlineInvStatsHtml(invCard) {
    if (!invCard) return "";
    const skillsHtml = SKILL_ICON_LIST.slice(0, 4)
      .map(([, field, path, label]) => `<span class="hs-ico-pair">${renderSkillIcoImg(path, label)}${esc(invCard[field] ?? "-")}</span>`)
      .join("");
    return `<span class="hs-inline-stats">${skillsHtml}<span class="hs-inline-dot">·</span><span>血${esc(invCard.health ?? "-")}/脑${esc(invCard.sanity ?? "-")}</span></span>`;
  }

  function renderCardCommitIconsHtml(card) {
    if (!card || card.type_code === "investigator") return "";
    return SKILL_ICON_LIST
      .filter(([, field]) => Number(card[field]) > 0)
      .map(([, field, path, label]) => `<span class="hs-ico-pair">${renderSkillIcoImg(path, label)}${esc(card[field])}</span>`)
      .join("");
  }

  function getActiveDeck() {
    const decks = host().getDecks() || [];
    if (!decks.length) return null;
    let found = decks.find((d) => d.id === ui.activeDeckId);
    if (!found) {
      found = decks[0];
      ui.activeDeckId = found.id;
    }
    return found;
  }

  function showToast(msg) {
    ui.toastMsg = msg;
    if (ui.toastTimer) clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => {
      ui.toastMsg = "";
      const el = document.getElementById("db-toast");
      if (el) el.hidden = true;
    }, 3200);
    const el = document.getElementById("db-toast");
    if (el) {
      el.textContent = msg;
      el.hidden = false;
    }
  }

  function triggerAnimFlag(flagName, code) {
    ui.lastAddedCode = flagName === "add" ? code : "";
    ui.shakeCode = flagName === "shake" ? code : "";
    if (ui.animTimer) clearTimeout(ui.animTimer);
    ui.animTimer = setTimeout(() => {
      ui.lastAddedCode = "";
      ui.shakeCode = "";
    }, 520);
  }

  function formatPct(rate) {
    return `${(Math.max(0, Math.min(1, Number(rate) || 0)) * 100).toFixed(1)}%`;
  }

  function getPoolPresetId(metaObj) {
    const raw = String(metaObj?.card_pool || "").trim();
    if (!raw) return "all";
    const norm = raw.split(",").map((s) => s.trim()).filter(Boolean).sort().join(",");
    const p1 = root.ArkhamDeckRules.PACK_PRESETS.phase1.packs.slice().sort().join(",");
    const cOnly = root.ArkhamDeckRules.PACK_PRESETS.core_only.packs.slice().sort().join(",");
    if (norm === p1) return "phase1";
    if (norm === cOnly) return "core_only";
    return "custom";
  }

  function countAdvancedFilters() {
    let n = 0;
    if (ui.pack) n += 1;
    if (ui.type) n += 1;
    if (ui.slot) n += 1;
    if (ui.keyword) n += 1;
    n += ui.traitsInclude.length + ui.traitsExclude.length;
    if (ui.icons.willpower > 0) n += 1;
    if (ui.icons.intellect > 0) n += 1;
    if (ui.icons.combat > 0) n += 1;
    if (ui.icons.agility > 0) n += 1;
    if (ui.icons.wild > 0) n += 1;
    if (ui.icons.total > 0) n += 1;
    if (ui.icons.wildCountsAsSkill) n += 1;
    return n;
  }

  function resetPagination() {
    ui.page = 1;
    ui.compactLimit = COMPACT_STEP;
  }

  async function mutateActiveDeck(mutator, opts) {
    const decks = host().getDecks().slice();
    const idx = decks.findIndex((d) => d.id === ui.activeDeckId);
    if (idx < 0) return;
    const updated = JSON.parse(JSON.stringify(decks[idx]));
    mutator(updated);
    updated.updated_at = new Date().toISOString();
    decks[idx] = updated;
    ui.engineCheck = null;
    ui.engineUpgradeCheck = null;
    if (opts && opts.resetSim) {
      ui.simState = null;
      ui.simMarked.clear();
    }
    await host().setDecksAndSave(decks);
    render();
  }

  async function addDeckAndSelect(newDeck, opts) {
    const decks = host().getDecks().slice();
    decks.unshift(newDeck);
    ui.activeDeckId = newDeck.id;
    ui.trayMode = "edit";
    ui.heroPickerOpen = false;
    ui.bookTab = (opts && opts.bookTab) || "collection";
    ui.activeZone = "slots";
    resetPagination();
    ui.engineCheck = null;
    ui.engineUpgradeCheck = null;
    ui.simState = null;
    ui.simMarked.clear();
    await host().setDecksAndSave(decks);
    render();
  }

  function openWithInvestigator(invCode) {
    const h = host();
    const invCard = h.store.cardByCode.get(invCode);
    if (!invCard) return;
    const decks = h.getDecks() || [];
    const existing = decks.find((d) => d.investigator_code === invCode);
    if (existing) {
      ui.activeDeckId = existing.id;
      ui.trayMode = "edit";
      ui.bookTab = "collection";
      ui.heroPickerOpen = false;
      resetPagination();
      h.switchTab("decks");
      return;
    }
    const fresh = root.ArkhamDeckStore.createNewDeck(invCard, h.store, {});
    addDeckAndSelect(fresh).then(() => {
      h.switchTab("decks");
      showToast(`已为 ${invCard.name} 新建套牌`);
    });
  }

  function openHeroPicker() {
    const h = host();
    ui.heroPickerOpen = true;
    ui.bookTab = "collection";
    ui.mobilePane = "tome";
    if (!ui.heroPickerSelected || !h.store.cardByCode.get(ui.heroPickerSelected)) {
      const defCode = h.store.coreInvestigators[0]?.code || "01001";
      ui.heroPickerSelected = defCode;
      ui.heroPickerFront = defCode;
      ui.heroPickerBack = defCode;
    }
    render();
  }

  function closeHeroPicker() {
    if (!ui.heroPickerOpen) return false;
    ui.heroPickerOpen = false;
    render();
    return true;
  }

  function translateEngineError(err) {
    if (!err || typeof err !== "object") return String(err);
    const label = ENGINE_ERROR_LABELS[err.type] || err.type;
    if (err.type === "TOO_FEW_CARDS" || err.type === "TOO_MANY_CARDS") {
      return `${label}（当前 ${err.details?.count ?? "?"} / 要求 ${err.details?.countRequired ?? "?"}）`;
    }
    if (err.type === "INVALID_CARD_COUNT" && Array.isArray(err.details)) {
      const items = err.details.map((x) => `#${x.code}: ${x.quantity}/${x.limit}`).join(", ");
      return `${label}（${items}）`;
    }
    if (err.type === "DECK_REQUIREMENTS_NOT_MET" && Array.isArray(err.details)) {
      const items = err.details.map((x) => `#${x.code} 缺 ${x.required}`).join(", ");
      return `${label}（${items}）`;
    }
    if (err.type === "FORBIDDEN" && Array.isArray(err.details)) {
      const items = err.details.map((x) => `${x.real_name || x.code} (#${x.code})`).join(", ");
      return `${label}：${items}`;
    }
    return `${label}: ${JSON.stringify(err.details || "")}`;
  }

  function filterPickerCards(deckOrNull) {
    const h = host();
    const filters = root.ArkhamFilters;
    const rules = root.ArkhamDeckRules;
    const invCard = deckOrNull ? (rules.getEffectiveInvestigatorBack(deckOrNull, h.store) || h.store.cardByCode.get(deckOrNull.investigator_code)) : null;
    const metaObj = deckOrNull ? rules.parseMeta(deckOrNull.meta) : {};
    const poolSet = deckOrNull ? rules.getPoolSetFromMeta(metaObj) : null;
    const tabooVer = deckOrNull ? (deckOrNull.taboo_version || "off") : (ui.browseTaboo || "off");
    const tabooMap = tabooVer !== "off" ? h.store.tabooByVerCode.get(tabooVer) : null;
    const q = ui.search.trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const filterUsageInv = deckOrNull ? deckOrNull.investigator_code : null;

    const exclusiveSet =
      h.store.exclusiveCardCodes ||
      (filters.buildExclusiveCodeSet ? filters.buildExclusiveCodeSet(h.store.cards) : new Set());

    let list = h.store.cards.filter((card) => {
      if (card.is_encounter || card.type_code === "investigator") return false;
      const tabooEntry = tabooMap ? tabooMap.get(card.code) : null;

      if (deckOrNull && ui.onlyLegal && invCard) {
        const acc = rules.evaluateCardAccess(card, invCard, metaObj, tabooEntry);
        if (!acc.allowed) return false;
      }
      if (deckOrNull && ui.enforcePool && poolSet && !rules.isCardInPackPool(card, poolSet, invCard)) {
        return false;
      }
      if (ui.hideReturn && card._isReturn) return false;
      if (ui.hideCurse && filters.isCurseOrWeaknessCard && filters.isCurseOrWeaknessCard(card)) return false;
      if (ui.hideExclusive && filters.isExclusiveCard && filters.isExclusiveCard(card, exclusiveSet)) return false;
      if (ui.cycles.length > 0 && !ui.cycles.includes(card.cycle_code)) return false;
      if (ui.pack && card.pack_code !== ui.pack) return false;
      if (ui.type && card.type_code !== ui.type) return false;
      if (ui.keyword && !(card._allKw || []).includes(ui.keyword)) return false;

      if (ui.faction) {
        if (ui.faction === "__dual__") {
          if (!card.faction2_code) return false;
        } else {
          const mf = card.faction_code === ui.faction || card.faction2_code === ui.faction || card.faction3_code === ui.faction;
          if (!mf) return false;
        }
      }

      if (ui.xp) {
        const effXp = rules.getEffectiveCardXp(card, tabooEntry, metaObj);
        if (ui.xp === "none" && card.xp != null) return false;
        if (ui.xp === "1-5" && !(typeof card.xp === "number" && effXp >= 1 && effXp <= 5)) return false;
        if (!["none", "1-5"].includes(ui.xp) && effXp !== Number(ui.xp)) return false;
      }

      if (!filters.matchesSlot(card, ui.slot)) return false;
      if (!filters.matchesCost(card, ui.cost)) return false;
      if (!filters.matchesTraits(card, { include: ui.traitsInclude, exclude: ui.traitsExclude, mode: ui.traitsMode })) {
        return false;
      }
      if (!filters.matchesSkillIcons(card, ui.icons)) return false;

      if (terms.length) {
        for (const t of terms) {
          if (!card._search.includes(t)) return false;
        }
      }
      return true;
    });

    list.sort((a, b) =>
      filters.compareCards(a, b, ui.sort, {
        weaknessesLast: true,
        getEffectiveXp: (c) => rules.getEffectiveCardXp(c, tabooMap?.get(c.code), metaObj),
        getUsageRate: (c) => {
          const u = h.getCardUsage(c.code, filterUsageInv);
          return u ? u.rate : -1;
        }
      })
    );

    if (ui.onlyLatest && filters.deduplicateLatestCards) {
      list = filters.deduplicateLatestCards(list, {
        packByCode: h.store.packByCode,
        getEffectiveXp: (c) => rules.getEffectiveCardXp(c, tabooMap?.get(c.code), metaObj)
      });
    }

    return list;
  }

  /* ========================================================================
     1. Top Slim Utility Bar (with Prominent Exit Button in Edit Mode)
     ======================================================================== */
  function renderUtilityBar(decks, env) {
    const isAndroid = Boolean(env.isAndroidApp || (typeof window !== "undefined" && window.ArkhamAndroidBridge));
    const storageText =
      env.mode === "server" ? "本地文件保存" : isAndroid ? "本机离线存储" : "浏览器离线缓存";
    const storageTip =
      env.mode === "server"
        ? `自动保存至 ${env.decksFile || "data/user_decks.json"}`
        : isAndroid
          ? "牌组自动保存于本机应用内存储，可随时导出 JSON 文件备份"
          : "离线缓存于浏览器 localStorage，可随时导出 JSON 备份";

    const isEdit = ui.trayMode === "edit";
    const activeDeck = getActiveDeck();

    return `
      <div class="hs-utility-bar">
        <div class="db-topbar-left">
          <span class="db-storage-pill ${env.mode === "server" ? "is-server" : "is-local"}">
            <span>${esc(storageText)}</span>
            ${renderTipIcon(storageTip, "is-bottom")}
          </span>
          <div id="db-toast" class="db-toast" ${ui.toastMsg ? "" : "hidden"}>${esc(ui.toastMsg)}</div>
        </div>
        <div class="hs-utility-right">
          ${isEdit ? '<button type="button" class="btn btn-sm hs-exit-btn" id="db-exit-edit-btn" title="退出当前牌组构筑并返回我的套牌架">← 退出构筑</button>' : ""}
          <button type="button" class="btn btn-sm hs-brass-btn" id="db-import-btn" title="粘贴卡组代码、分享链接或牌组 JSON">导入</button>
          <button type="button" class="btn btn-sm hs-brass-btn" id="db-copy-code-btn" ${activeDeck ? "" : "disabled"} title="${activeDeck ? escAttr(`把「${activeDeck.name}」压成一串短代码，发给别人粘贴到「导入」即可`) : "暂无可分享的牌组"}">复制卡组代码</button>
          <button type="button" class="btn btn-sm hs-brass-btn" id="db-export-json-btn" ${activeDeck ? "" : "disabled"} title="${activeDeck ? escAttr(`查看、复制或下载「${activeDeck.name}」的客户端 JSON`) : "暂无可导出的牌组"}">导出 JSON</button>
          <button type="button" class="btn btn-sm" id="db-export-all-btn" ${decks.length ? "" : "disabled"}>导出整库 (${decks.length})</button>
        </div>
      </div>
    `;
  }

  /* ========================================================================
     2. Hero Picker (Cycle Multi-Filter + Parallel Front/Back + Taboo)
     ======================================================================== */
  function getFilteredHeroInvestigators() {
    const h = host();
    const invPool = h.store.coreInvestigators || [];
    const q = ui.heroPickerSearch.trim().toLowerCase();
    return invPool.filter((inv) => {
      if (ui.heroPickerFaction) {
        const matchF = inv.faction_code === ui.heroPickerFaction || inv.faction2_code === ui.heroPickerFaction;
        if (!matchF) return false;
      }
      if (ui.heroPickerCycles.length > 0 && !ui.heroPickerCycles.includes(inv.cycle_code)) {
        return false;
      }
      if (q) {
        const hay = `${inv.name || ""} ${String(inv.name || "").replace(/[\s·・•‧．.\-—]+/g, "")} ${inv.real_name || ""} ${inv.subname || ""} ${inv.code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderHeroResultsInner() {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const filteredInvs = getFilteredHeroInvestigators();

    let selected = h.store.cardByCode.get(ui.heroPickerSelected);
    if (!selected || !filteredInvs.some((c) => c.code === selected.code)) {
      selected = filteredInvs[0] || null;
      if (selected) {
        ui.heroPickerSelected = selected.code;
        ui.heroPickerFront = selected.code;
        ui.heroPickerBack = selected.code;
      }
    }

    const parallelCard = selected ? rules.getParallelVariantFor(selected.code, h.store) : null;
    if (selected) {
      const allowedSides = new Set([selected.code, ...(parallelCard ? [parallelCard.code] : [])]);
      if (!allowedSides.has(ui.heroPickerFront)) ui.heroPickerFront = selected.code;
      if (!allowedSides.has(ui.heroPickerBack)) ui.heroPickerBack = selected.code;
    }

    const frontCard = selected ? (h.store.cardByCode.get(ui.heroPickerFront) || selected) : null;
    const backCard = selected ? (h.store.cardByCode.get(ui.heroPickerBack) || selected) : null;
    const reqText = backCard?.deck_requirements ? `构筑要求：${rules.getRequiredDeckSize(backCard, {})} 张主牌` : "30 张标准主牌";

    const sideOptionsHtml = selected
      ? parallelCard
        ? `<div class="hs-hp-side-toggles">
            <div class="hs-hp-side-group">
              <span>正面</span>
              <div class="db-mini-seg">
                <button type="button" class="btn btn-xs${ui.heroPickerFront === selected.code ? " is-active" : ""}" data-hero-front="orig">原版</button>
                <button type="button" class="btn btn-xs${ui.heroPickerFront === parallelCard.code ? " is-active" : ""}" data-hero-front="parallel">平行</button>
              </div>
            </div>
            <div class="hs-hp-side-group">
              <span>背面</span>
              <div class="db-mini-seg">
                <button type="button" class="btn btn-xs${ui.heroPickerBack === selected.code ? " is-active" : ""}" data-hero-back="orig">原版</button>
                <button type="button" class="btn btn-xs${ui.heroPickerBack === parallelCard.code ? " is-active" : ""}" data-hero-back="parallel">平行</button>
              </div>
            </div>
          </div>`
        : ""
      : "";

    return `
      <div class="hs-hero-grid">
        ${
          filteredInvs.length
            ? filteredInvs
                .map((inv) => {
                  const isSel = selected && inv.code === selected.code;
                  const artPath = inv.img_p || inv.img;
                  const hasPar = Boolean(rules.getParallelVariantFor(inv.code, h.store));
                  return `
                    <button type="button" class="hs-hero-tile ${h.getFactionClass(inv)}${isSel ? " is-selected" : ""}" data-hero-pick="${escAttr(inv.code)}">
                      <div class="hs-hero-avatar">
                        ${artPath ? `<img src="${escAttr(h.assetUrl(artPath))}" data-art-rel="${escAttr(artPath)}" alt="${escAttr(inv.name || inv.code)}" loading="lazy">` : `<span>${esc(inv.code)}</span>`}
                      </div>
                      <div class="hs-hero-tile-info">
                        <span class="hs-hero-name">${esc(inv.name || inv.real_name)}</span>
                        <span class="hs-hero-meta">
                          ${esc(h.getFactionLabel(inv))} · #${esc(inv.code)}
                          ${hasPar ? '<span class="hs-hero-par-badge">含平行</span>' : ""}
                        </span>
                      </div>
                    </button>
                  `;
                })
                .join("")
            : '<div class="muted-meta" style="grid-column:1/-1;padding:24px;text-align:center;">当前筛选下无调查员</div>'
        }
      </div>

      <div class="hs-hp-footer">
        ${
          selected && frontCard
            ? `<div class="hs-hp-preview ${h.getFactionClass(frontCard)}">
                ${(frontCard.img_p || frontCard.img) ? `<img class="hs-hp-preview-img" src="${escAttr(h.assetUrl(frontCard.img_p || frontCard.img))}" data-art-rel="${escAttr(frontCard.img_p || frontCard.img)}" alt="" data-open-card="${escAttr(frontCard.code)}">` : ""}
                <div class="hs-hp-preview-text">
                  <strong>${esc(frontCard.name || frontCard.real_name)} ${frontCard.subname ? `<small>· ${esc(frontCard.subname)}</small>` : ""}</strong>
                  <span class="hs-hp-preview-meta">${renderInlineInvStatsHtml(frontCard)}<span class="hs-inline-dot">·</span><span>${esc(reqText)}</span></span>
                </div>
              </div>`
            : "<div></div>"
        }
        <div class="hs-hp-confirm-group">
          ${sideOptionsHtml}
          <label class="hs-hp-taboo-label">
            <span>禁卡表</span>
            <select id="db-hero-taboo-select">
              <option value="off"${ui.heroPickerTaboo === "off" ? " selected" : ""}>关闭 (原版)</option>
              ${h.store.tabooVersions
                .map((v) => `<option value="${escAttr(v.name)}"${ui.heroPickerTaboo === v.name ? " selected" : ""}>v${esc(v.name)}</option>`)
                .join("")}
            </select>
          </label>
          <button type="button" class="btn btn-ghost" data-close-hero-picker>取消</button>
          <button type="button" class="btn btn-gold hs-confirm-build-btn" id="db-hero-confirm-btn" ${selected ? "" : "disabled"}>开始构筑</button>
        </div>
      </div>
    `;
  }

  function updateHeroResults() {
    const el = document.getElementById("hs-hero-results");
    if (!el) {
      render();
      return;
    }
    el.innerHTML = renderHeroResultsInner();
  }

  function renderHeroPicker() {
    const h = host();
    const invPool = h.store.coreInvestigators || [];
    const invCycleCodes = new Set(invPool.map((c) => c.cycle_code).filter(Boolean));
    const sortedInvCycles = [...h.store.cycles]
      .filter((cyc) => invCycleCodes.has(cyc.code))
      .sort((a, b) => (a.position || 999) - (b.position || 999));

    return `
      <div class="hs-hero-picker" role="dialog" aria-label="选择调查员">
        <div class="hs-hp-header">
          <div class="hs-hp-title-wrap">
            <h3>选择调查员 ${renderTipIcon("可按职阶与循环筛选；含平行版本的调查员可在下方分别选择正反面", "is-bottom")}</h3>
          </div>
          <div class="hs-hp-controls">
            <input type="search" id="db-hero-search" class="hs-hp-search" value="${escAttr(ui.heroPickerSearch)}" placeholder="搜索调查员姓名 / 编号…" autocomplete="off">
            <button type="button" class="close-x hs-hp-close" data-close-hero-picker title="关闭并返回">×</button>
          </div>
        </div>

        <div class="faction-pills hs-hp-factions">
          ${[
            ["", "全部"],
            ["guardian", "守护者"],
            ["seeker", "探求者"],
            ["rogue", "流浪者"],
            ["mystic", "潜修者"],
            ["survivor", "求生者"],
            ["neutral", "中立"]
          ]
            .map(
              ([val, lbl]) =>
                `<button type="button" class="faction-pill ${val ? `faction-${val}` : ""}${ui.heroPickerFaction === val ? " is-active" : ""}" data-hero-faction="${escAttr(val)}">${esc(lbl)}</button>`
            )
            .join("")}
        </div>

        <div class="hs-hp-cycles" role="group" aria-label="调查员所属循环多选">
          <span class="hs-cycle-bar-lbl">循环：</span>
          <button type="button" class="hs-cycle-btn is-sm${ui.heroPickerCycles.length === 0 ? " is-active" : ""}" data-hero-cycle="">全部循环</button>
          ${sortedInvCycles
            .map(
              (cyc) =>
                `<button type="button" class="hs-cycle-btn is-sm${ui.heroPickerCycles.includes(cyc.code) ? " is-active" : ""}" data-hero-cycle="${escAttr(cyc.code)}">${esc(cyc.name || cyc.real_name)}</button>`
            )
            .join("")}
        </div>

        <div id="hs-hero-results" class="hs-hero-results">
          ${renderHeroResultsInner()}
        </div>
      </div>
    `;
  }

  /* ========================================================================
     3. Collection Tome Top Filter Dock + Cards Spread / Compact Grid
     ======================================================================== */
  function renderBookCard(card, deckOrNull, tabooMap, metaObj, isEdit, opts) {
    const h = host();
    const filters = root.ArkhamFilters;
    const rules = root.ArkhamDeckRules;
    const isCompact = Boolean(opts && opts.compact);
    const tabooVer = deckOrNull ? (deckOrNull.taboo_version || "off") : (ui.browseTaboo || "off");
    const tabooEntry = tabooMap ? tabooMap.get(card.code) : null;
    const effXp = rules.getEffectiveCardXp(card, tabooEntry, metaObj);
    const limit = rules.getCardDeckLimit(card, tabooEntry);
    const curQty = isEdit && deckOrNull ? Math.floor(Number((deckOrNull.slots || {})[card.code]) || 0) : 0;
    const sideQty = isEdit && deckOrNull ? Math.floor(Number((deckOrNull.sideSlots || {})[card.code]) || 0) : 0;
    const isMaxed = isEdit && curQty >= limit;
    const icons = filters.getCommitIcons(card);
    const usage = h.getCardUsage(card.code, isEdit && deckOrNull ? deckOrNull.investigator_code : null);

    let tabooOverlayHtml = "";
    let tabooTipExtra = "";
    if (tabooEntry && tabooVer !== "off") {
      const tags = [];
      if (tabooEntry.deck_limit === 0) tags.push("禁止");
      if (tabooEntry.exceptional) tags.push("卓越");
      if (typeof tabooEntry.taboo_xp === "number" && tabooEntry.taboo_xp !== 0) {
        tags.push(`${tabooEntry.taboo_xp > 0 ? "+" : ""}${tabooEntry.taboo_xp} XP`);
      }
      if (tabooEntry.kind === "mutated" || tabooEntry.taboo_text_change) tags.push("变异");
      if (!tags.length) tags.push("禁卡表调整");
      const tagSummary = tags.join(" · ");
      const hasTextRewrite = tabooEntry.kind === "mutated" || Boolean(tabooEntry.taboo_text_change);
      const bodyMd = tabooEntry.text_md_tpl || tabooEntry.taboo_text_change || tabooEntry.real_text || tabooEntry.real_taboo_text_change || "";
      tabooTipExtra = ` [禁卡表 v${tabooVer}: ${tagSummary}${bodyMd ? ` — ${bodyMd.replace(/\s+/g, " ").slice(0, 120)}` : ""}]`;
      if (isCompact) {
        tabooOverlayHtml = `<div class="hs-taboo-mini-bar">禁 · ${esc(tags.join(" "))}</div>`;
      } else if (hasTextRewrite && bodyMd) {
        tabooOverlayHtml = `
          <div class="hs-taboo-card-patch">
            <div class="hs-taboo-patch-head">
              <span>禁卡表 v${esc(tabooVer)}</span>
              <span class="hs-taboo-patch-tags">${esc(tagSummary)}</span>
            </div>
            <div class="hs-taboo-patch-body">${h.renderRichMarkdown(bodyMd)}</div>
          </div>
        `;
      } else {
        const noteText = `禁卡表 v${tabooVer}：${tagSummary}${typeof effXp === "number" ? `（现 ${effXp} XP）` : ""}`;
        tabooOverlayHtml = `<div class="hs-taboo-card-patch is-compact-note">${esc(noteText)}</div>`;
      }
    }

    const commitIconsHtml = renderCardCommitIconsHtml(card);

    const isAdded = ui.lastAddedCode === card.code;
    const isShaking = ui.shakeCode === card.code;

    const plateText = isEdit
      ? curQty > 0
        ? (isMaxed ? `已满 ×${curQty}` : `×${curQty} / ${limit}`)
        : `可加 (0/${limit})`
      : `#${card.code}${typeof effXp === "number" ? ` · ${effXp}XP` : ""}`;

    return `
      <div
        class="hs-book-card ${h.getFactionClass(card)}${isCompact ? " is-compact" : ""}${curQty > 0 ? " is-in-deck" : ""}${isMaxed ? " is-maxed" : ""}${isAdded ? " hs-just-added" : ""}${isShaking ? " hs-shake" : ""}"
        data-hs-card="${escAttr(card.code)}"
        tabindex="0"
        role="button"
        title="${escAttr((isEdit ? "左键加入牌组 · 右键查看卡牌详情" : "点击或右键查看卡牌详情") + tabooTipExtra)}"
      >
        <div class="hs-book-art-wrap">
          ${h.renderCardArtImg(card.img, card.name || card.code, "hs-book-card-img")}
          ${typeof effXp === "number" && effXp > 0 ? `<span class="hs-book-xp">${effXp} XP</span>` : ""}
          ${tabooEntry ? '<span class="hs-book-taboo-tag" title="受当前禁卡表影响">禁</span>' : ""}
          ${tabooOverlayHtml}
          <button type="button" class="hs-card-inspect-btn" data-open-card="${escAttr(card.code)}" title="查看详情与双语卡文" aria-label="查看 ${escAttr(card.name || card.code)} 详情">${INSPECT_ICON_SVG}</button>
          ${isEdit ? `<button type="button" class="hs-book-side-btn" data-db-add-side="${escAttr(card.code)}" title="加入备选副牌组">+备${sideQty ? `(${sideQty})` : ""}</button>` : ""}
          ${isMaxed ? `<span class="hs-maxed-stamp">已满</span>` : ""}
          <div class="hs-card-count-plate ${curQty > 0 ? "is-active" : ""}">
            <span>${esc(plateText)}</span>
          </div>
        </div>
        <div class="hs-book-card-caption">
          <div class="hs-book-card-name" title="${escAttr(card.name || card.real_name || card.code)}">
            ${card.is_unique ? "✦ " : ""}${esc(card.name || card.real_name || card.code)}
          </div>
          <div class="hs-book-card-sub">
            <span class="hs-sub-faction">${esc(h.getFactionLabel(card))}</span>
            ${commitIconsHtml ? `<span class="hs-sub-icons">${commitIconsHtml}</span>` : icons.total === 0 && typeof card.cost === "number" ? `<span class="hs-sub-cost">${card.cost === -2 ? "X费" : `${card.cost}费`}</span>` : ""}
            ${usage ? `<span class="badge badge-usage hs-book-usage" title="我的牌组采用率 ${usage.usedCount}/${usage.denomCount}（只统计你自己的牌组）">用 ${formatPct(usage.rate)}</span>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function renderAdvancedFilterDrawer() {
    const h = host();
    const filters = root.ArkhamFilters;
    const packs = h.store.packs
      .filter((p) => !ui.cycles.length || ui.cycles.includes(p.cycle_code))
      .filter((p) => !(ui.hideReturn && p._isReturn))
      .sort((a, b) => (a.date_release || "").localeCompare(b.date_release || ""));
    const traitIndex = filters.buildTraitIndex(h.store.cards.filter((c) => !c.is_encounter));

    const traitPillsHtml = [
      ...ui.traitsInclude.map((t) => ({ trait: t, kind: "include" })),
      ...ui.traitsExclude.map((t) => ({ trait: t, kind: "exclude" }))
    ]
      .map(
        (item) => `
          <span class="trait-pill ${item.kind === "exclude" ? "is-exclude" : "is-include"}">
            <button type="button" class="trait-pill-toggle" data-db-trait-toggle="${escAttr(item.trait)}" title="点击切换包含 / 排除 (NOT)">
              ${item.kind === "exclude" ? "排除 " : ""}${esc(item.trait)}
            </button>
            <button type="button" class="trait-pill-remove" data-db-trait-remove="${escAttr(item.trait)}">×</button>
          </span>
        `
      )
      .join("");

    const iconOpts = (val, max = 4) => {
      let s = `<option value="0"${val === 0 ? " selected" : ""}>不限</option>`;
      for (let i = 1; i <= max; i++) {
        s += `<option value="${i}"${val === i ? " selected" : ""}>≥ ${i}</option>`;
      }
      return s;
    };

    return `
      <div class="hs-adv-drawer" id="hs-adv-drawer">
        <div class="db-picker-grid-filters">
          <label class="filter-field">
            <span>扩充包 Pack</span>
            <select id="db-filter-pack">
              <option value="">全部扩充包</option>
              ${packs.map((p) => `<option value="${escAttr(p.code)}"${ui.pack === p.code ? " selected" : ""}>${esc(p.name || p.real_name)}</option>`).join("")}
            </select>
          </label>
          <label class="filter-field">
            <span>类型 Type</span>
            <select id="db-filter-type">
              <option value="">全部类型</option>
              <option value="asset"${ui.type === "asset" ? " selected" : ""}>支援 Asset</option>
              <option value="event"${ui.type === "event" ? " selected" : ""}>事件 Event</option>
              <option value="skill"${ui.type === "skill" ? " selected" : ""}>技能 Skill</option>
              <option value="treachery"${ui.type === "treachery" ? " selected" : ""}>弱点/诡计</option>
            </select>
          </label>
          <label class="filter-field">
            <span>经验 XP</span>
            <select id="db-filter-xp">
              <option value="">全部等级</option>
              <option value="0"${ui.xp === "0" ? " selected" : ""}>0 XP</option>
              <option value="1"${ui.xp === "1" ? " selected" : ""}>1 XP</option>
              <option value="2"${ui.xp === "2" ? " selected" : ""}>2 XP</option>
              <option value="3"${ui.xp === "3" ? " selected" : ""}>3 XP</option>
              <option value="4"${ui.xp === "4" ? " selected" : ""}>4 XP</option>
              <option value="5"${ui.xp === "5" ? " selected" : ""}>5 XP</option>
              <option value="1-5"${ui.xp === "1-5" ? " selected" : ""}>1-5 XP</option>
            </select>
          </label>
          <label class="filter-field">
            <span>槽位 Slot</span>
            <select id="db-filter-slot">
              ${filters.SLOT_OPTIONS.map((o) => `<option value="${escAttr(o.value)}"${ui.slot === o.value ? " selected" : ""}>${esc(o.label)}</option>`).join("")}
            </select>
          </label>
          <label class="filter-field">
            <span>费用 Cost</span>
            <select id="db-filter-cost">
              ${filters.COST_OPTIONS.map((o) => `<option value="${escAttr(o.value)}"${ui.cost === o.value ? " selected" : ""}>${esc(o.label)}</option>`).join("")}
            </select>
          </label>
          <label class="filter-field">
            <span>关键词 Keyword</span>
            <select id="db-filter-kw">
              <option value="">全部关键词</option>
              ${h.store.keywords.map((k) => `<option value="${escAttr(k.slug)}"${ui.keyword === k.slug ? " selected" : ""}>${esc(k.name_zh)}</option>`).join("")}
            </select>
          </label>
        </div>

        <div class="advanced-filters-box is-compact">
          <div class="adv-filter-row">
            <span class="adv-label">特性 Traits</span>
            <div class="trait-input-group">
              <input type="search" id="db-trait-input" list="db-trait-datalist" placeholder="输入或选择特性（如 武器、法术）…" autocomplete="off">
              <datalist id="db-trait-datalist">
                ${traitIndex.map((t) => `<option value="${escAttr(t.trait)}">${esc(t.trait)} (${t.count})</option>`).join("")}
              </datalist>
              <button type="button" id="db-trait-add-btn" class="btn btn-xs">+ 添加</button>
              <button type="button" id="db-trait-mode-btn" class="btn btn-xs">${ui.traitsMode === "OR" ? "逻辑: OR" : "逻辑: AND"}</button>
            </div>
            <div class="trait-pills-wrap">${traitPillsHtml}</div>
          </div>
          <div class="adv-filter-row">
            <span class="adv-label">投入图标 Icons</span>
            <div class="icon-filters-wrap">
              <label class="icon-filter-chip"><span class="ic-tag ic-will"><img class="ah-skill-ico" src="../assets/icons/skill_willpower.svg" alt="">意志</span><select data-db-icon="willpower">${iconOpts(ui.icons.willpower)}</select></label>
              <label class="icon-filter-chip"><span class="ic-tag ic-int"><img class="ah-skill-ico" src="../assets/icons/skill_intellect.svg" alt="">智力</span><select data-db-icon="intellect">${iconOpts(ui.icons.intellect)}</select></label>
              <label class="icon-filter-chip"><span class="ic-tag ic-com"><img class="ah-skill-ico" src="../assets/icons/skill_combat.svg" alt="">战力</span><select data-db-icon="combat">${iconOpts(ui.icons.combat)}</select></label>
              <label class="icon-filter-chip"><span class="ic-tag ic-agi"><img class="ah-skill-ico" src="../assets/icons/skill_agility.svg" alt="">敏捷</span><select data-db-icon="agility">${iconOpts(ui.icons.agility)}</select></label>
              <label class="icon-filter-chip"><span class="ic-tag ic-wild"><img class="ah-skill-ico" src="../assets/icons/skill_wild.svg" alt="">狂野</span><select data-db-icon="wild">${iconOpts(ui.icons.wild)}</select></label>
              <label class="icon-filter-chip"><span class="ic-tag ic-total">∑ 总</span><select data-db-icon="total">${iconOpts(ui.icons.total, 5)}</select></label>
              <label class="wild-check-label">
                <input type="checkbox" id="db-wild-counts-skill"${ui.icons.wildCountsAsSkill ? " checked" : ""}>
                <span>狂野计入单项</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderTopFilterDock(activeDeck, isEdit) {
    const h = host();
    const advCount = countAdvancedFilters();
    const activeTabooVer = isEdit && activeDeck ? (activeDeck.taboo_version || "off") : (ui.browseTaboo || "off");
    const tabooSelectId = isEdit ? "db-taboo-select" : "db-browse-taboo-select";

    const playerCycleCodes = new Set(
      h.store.cards.filter((c) => !c.is_encounter && c.type_code !== "investigator").map((c) => c.cycle_code).filter(Boolean)
    );
    const sortedCycles = [...h.store.cycles]
      .filter((c) => playerCycleCodes.has(c.code))
      .sort((a, b) => (a.position || 999) - (b.position || 999));

    return `
      <div class="hs-filter-dock">
        <div class="hs-filter-bar">
          <div class="hs-mana-bar" role="group" aria-label="费用筛选水晶">
            ${MANA_CRYSTALS.map(
              ([val, lbl, tip]) => `
                <button
                  type="button"
                  class="hs-mana-gem${ui.cost === val ? " is-active" : ""}"
                  data-hs-cost="${escAttr(val)}"
                  title="${escAttr(tip)}"
                ><span>${esc(lbl)}</span></button>
              `
            ).join("")}
          </div>

          <span class="hs-filter-sep" aria-hidden="true"></span>

          <div class="hs-xp-bar" role="group" aria-label="经验快速筛选">
            ${XP_CRYSTALS.map(
              ([val, lbl, tip]) => `
                <button
                  type="button"
                  class="hs-xp-gem${ui.xp === val ? " is-active" : ""}"
                  data-hs-xp="${escAttr(val)}"
                  title="${escAttr(tip)}"
                >${esc(lbl)}</button>
              `
            ).join("")}
          </div>

          <span class="hs-filter-sep" aria-hidden="true"></span>

          <label class="hs-taboo-picker" title="选择禁卡表 (Taboo List) 版本">
            <span>禁卡表</span>
            <select id="${escAttr(tabooSelectId)}" class="hs-taboo-select">
              <option value="off"${activeTabooVer === "off" ? " selected" : ""}>关闭 (原版)</option>
              ${h.store.tabooVersions
                .map((v) => `<option value="${escAttr(v.name)}"${activeTabooVer === v.name ? " selected" : ""}>v${esc(v.name)}</option>`)
                .join("")}
            </select>
          </label>

          <div class="hs-search-box">
            <span class="hs-search-glyph" aria-hidden="true">⌕</span>
            <input type="search" id="db-picker-search" value="${escAttr(ui.search)}" placeholder="搜索卡名、编号、特性、卡文…" autocomplete="off">
          </div>

          <select id="db-filter-sort" class="hs-sort-select" aria-label="卡牌排序">
            <option value="code_asc"${ui.sort === "code_asc" ? " selected" : ""}>编号升序</option>
            <option value="name_zh"${ui.sort === "name_zh" ? " selected" : ""}>牌名排序</option>
            <option value="xp_asc"${ui.sort === "xp_asc" ? " selected" : ""}>经验低→高</option>
            <option value="xp_desc"${ui.sort === "xp_desc" ? " selected" : ""}>经验高→低</option>
            <option value="cost_asc"${ui.sort === "cost_asc" ? " selected" : ""}>费用低→高</option>
            <option value="cost_desc"${ui.sort === "cost_desc" ? " selected" : ""}>费用高→低</option>
            <option value="icons_desc"${ui.sort === "icons_desc" ? " selected" : ""}>投入总点数</option>
            <option value="icon_willpower_desc"${ui.sort === "icon_willpower_desc" ? " selected" : ""}>意志点数</option>
            <option value="icon_intellect_desc"${ui.sort === "icon_intellect_desc" ? " selected" : ""}>智力点数</option>
            <option value="icon_combat_desc"${ui.sort === "icon_combat_desc" ? " selected" : ""}>战力点数</option>
            <option value="icon_agility_desc"${ui.sort === "icon_agility_desc" ? " selected" : ""}>敏捷点数</option>
            <option value="icon_wild_desc"${ui.sort === "icon_wild_desc" ? " selected" : ""}>狂野点数</option>
            <option value="usage_desc"${ui.sort === "usage_desc" ? " selected" : ""}>我的牌组采用率</option>
          </select>

          <button type="button" id="db-cycle-toggle" class="btn btn-xs${ui.cyclesOpen || ui.cycles.length > 0 ? " is-active" : ""}" aria-expanded="${ui.cyclesOpen ? "true" : "false"}" title="展开或收起循环筛选">
            循环筛选${ui.cycles.length > 0 ? ` (${ui.cycles.length})` : ""}
          </button>
          <button type="button" id="db-adv-filter-toggle" class="btn btn-xs${ui.showAdvancedFilters || advCount > 0 ? " is-active" : ""}">
            高级筛选${advCount > 0 ? ` (${advCount})` : ""}
          </button>
          <button type="button" id="db-picker-reset" class="btn btn-xs btn-ghost">重置</button>
        </div>

        ${ui.cyclesOpen ? `
        <div class="hs-cycle-bar" id="db-cycle-bar" role="group" aria-label="多选循环筛选">
          <div class="hs-cycle-bar-head">
            <span class="hs-cycle-bar-lbl">循环筛选 (可多选)</span>
            ${ui.cycles.length > 0 ? `<span class="hs-cycle-sel-badge">已选 ${ui.cycles.length}</span>` : ""}
            <label class="hs-hide-return-chk">
              <input type="checkbox" id="db-hide-return"${ui.hideReturn ? " checked" : ""}>
              <span>隐藏重返卡牌</span>
              ${renderTipIcon("隐藏重返狂热之夜、重返敦威治等重返扩展中的卡牌")}
            </label>
          </div>
          <div class="hs-cycle-btns">
            <button type="button" class="hs-cycle-btn${ui.cycles.length === 0 ? " is-active" : ""}" data-db-cycle="">全部循环</button>
            ${sortedCycles
              .map(
                (c) => `
                  <button
                    type="button"
                    class="hs-cycle-btn${ui.cycles.includes(c.code) ? " is-active" : ""}"
                    data-db-cycle="${escAttr(c.code)}"
                  >${esc(c.name || c.real_name)}</button>
                `
              )
              .join("")}
          </div>
        </div>` : ""}

        ${ui.showAdvancedFilters ? renderAdvancedFilterDrawer() : ""}
      </div>
    `;
  }

  function renderCollectionResultsInner(activeDeck) {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const isEdit = ui.trayMode === "edit" && Boolean(activeDeck);
    const deckForFilter = isEdit ? activeDeck : null;
    const tabooVer = deckForFilter ? (deckForFilter.taboo_version || "off") : (ui.browseTaboo || "off");
    const tabooMap = tabooVer !== "off" ? h.store.tabooByVerCode.get(tabooVer) : null;
    const metaObj = deckForFilter ? rules.parseMeta(deckForFilter.meta) : {};

    const filtered = filterPickerCards(deckForFilter);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / PICKER_PAGE_SIZE));
    if (ui.page > totalPages) ui.page = totalPages;
    if (ui.page < 1) ui.page = 1;

    let stageHtml = "";
    let pageCounterHtml = "";

    if (ui.previewMode === "compact") {
      const shownCount = Math.min(total, ui.compactLimit);
      const compactItems = filtered.slice(0, shownCount);
      pageCounterHtml = `已显示 <b>${shownCount}</b> / ${total} 张`;
      stageHtml = `
        <div class="hs-compact-scroll" id="hs-compact-scroll">
          ${
            compactItems.length
              ? `<div class="hs-compact-grid">
                  ${compactItems.map((c) => renderBookCard(c, deckForFilter, tabooMap, metaObj, isEdit, { compact: true })).join("")}
                </div>`
              : '<div class="hs-empty-page" style="color:#b8aa8d;padding:70px 14px;">没有符合当前条件的卡牌<br><small>试试调整循环、费用或搜索关键词</small></div>'
          }
          ${
            total > shownCount
              ? `<div class="hs-compact-more-bar">
                  <button type="button" class="btn btn-sm btn-gold" id="db-compact-more-btn">加载更多 (+${Math.min(COMPACT_STEP, total - shownCount)})</button>
                  <button type="button" class="btn btn-sm" id="db-compact-all-btn">显示全部 (${total} 张)</button>
                </div>`
              : ""
          }
        </div>
      `;
    } else {
      const startIdx = (ui.page - 1) * PICKER_PAGE_SIZE;
      const pageItems = filtered.slice(startIdx, startIdx + PICKER_PAGE_SIZE);
      const leftItems = pageItems.slice(0, 4);
      const rightItems = pageItems.slice(4, 8);
      pageCounterHtml = `第 <b>${ui.page}</b> / ${totalPages} 页`;

      stageHtml = `
        <div class="hs-spread-shell">
          <button
            type="button"
            class="hs-page-arrow is-prev"
            data-db-page="${ui.page - 1}"
            ${ui.page <= 1 ? "disabled" : ""}
            title="上一页 (←)"
            aria-label="上一页"
          ><span>‹</span></button>

          <div class="hs-spread">
            <div class="hs-page is-left">
              <div class="hs-page-grid">
                ${
                  leftItems.length
                    ? leftItems.map((c) => renderBookCard(c, deckForFilter, tabooMap, metaObj, isEdit)).join("")
                    : '<div class="hs-empty-page">没有符合当前条件的卡牌<br><small>试试切换费用水晶、循环或职阶书签</small></div>'
                }
              </div>
            </div>

            <div class="hs-book-spine" aria-hidden="true"></div>

            <div class="hs-page is-right">
              <div class="hs-page-grid">
                ${
                  rightItems.length
                    ? rightItems.map((c) => renderBookCard(c, deckForFilter, tabooMap, metaObj, isEdit)).join("")
                    : leftItems.length
                      ? '<div class="hs-empty-page is-subtle">本页末尾</div>'
                      : ""
                }
              </div>
            </div>
          </div>

          <button
            type="button"
            class="hs-page-arrow is-next"
            data-db-page="${ui.page + 1}"
            ${ui.page >= totalPages ? "disabled" : ""}
            title="下一页 (→)"
            aria-label="下一页"
          ><span>›</span></button>
        </div>
      `;
    }

    return `
      <div class="hs-book-footer">
        <div class="hs-book-footer-left">
          <span class="hs-book-total">共 <b>${total}</b> 张卡牌</span>
          ${renderTipIcon(isEdit ? "左键点击卡面加入牌组 · 右键或点右上放大镜查看详情" : "点击卡面查看详情 · 在右侧选择或新建套牌")}
          <div class="hs-preview-switch" role="group" aria-label="卡牌排列方式">
            <button type="button" class="btn btn-xs${ui.previewMode === "book" ? " is-active" : ""}" data-db-preview-mode="book" title="炉石双页典籍翻页">大卡牌</button>
            <button type="button" class="btn btn-xs${ui.previewMode === "compact" ? " is-active" : ""}" data-db-preview-mode="compact" title="小卡多列向下滚动浏览">小卡牌</button>
          </div>
        </div>
        <div class="hs-book-page-num">${pageCounterHtml}</div>
        <div class="hs-book-footer-right">
          ${
            isEdit
              ? `<label class="hs-parchment-chk">
                  <input type="checkbox" id="db-only-legal"${ui.onlyLegal ? " checked" : ""}>
                  <span>仅合法</span>
                  ${renderTipIcon("仅显示当前调查员构筑规则允许携带的卡牌")}
                </label>
                <label class="hs-parchment-chk">
                  <input type="checkbox" id="db-enforce-pool"${ui.enforcePool ? " checked" : ""}>
                  <span>按卡池</span>
                  ${renderTipIcon("按套牌设置中所选扩充包卡池过滤")}
                </label>`
              : ""
          }
          <label class="hs-parchment-chk">
            <input type="checkbox" id="db-only-latest"${ui.onlyLatest ? " checked" : ""}>
            <span>仅最新</span>
            ${renderTipIcon("重复卡名且经验值一致的卡牌仅以最新版表示")}
          </label>
          <label class="hs-parchment-chk">
            <input type="checkbox" id="db-hide-curse"${ui.hideCurse ? " checked" : ""}>
            <span>隐藏诅咒</span>
            ${renderTipIcon("隐藏弱点与诅咒类负面卡牌（含基础弱点与专属弱点）")}
          </label>
          <label class="hs-parchment-chk">
            <input type="checkbox" id="db-hide-exclusive"${ui.hideExclusive ? " checked" : ""}>
            <span>隐藏专属</span>
            ${renderTipIcon("隐藏调查员专属卡牌（含专属支援/事件/技能与专属弱点）", "is-left")}
          </label>
        </div>
      </div>

      ${stageHtml}
    `;
  }

  function updateCollectionResults() {
    const el = document.getElementById("hs-collection-results");
    if (!el) {
      render();
      return;
    }
    el.innerHTML = renderCollectionResultsInner(getActiveDeck());
  }

  function renderCollectionSpread(activeDeck) {
    const isEdit = ui.trayMode === "edit" && Boolean(activeDeck);
    const deckForFilter = isEdit ? activeDeck : null;

    return `
      ${renderTopFilterDock(deckForFilter, isEdit)}
      <div id="hs-collection-results" class="hs-collection-results">
        ${renderCollectionResultsInner(activeDeck)}
      </div>
    `;
  }

  function renderDiagnosticsTab(deck) {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const diag = rules.computeDeckDiagnostics(deck, h.store, { refRounds: ui.diagRefRounds });
    const econ = diag.economy;
    const maxCostVal = Math.max(1, ...Object.values(diag.costCurve));
    const maxIconVal = Math.max(1, diag.skillIcons.willpower, diag.skillIcons.intellect, diag.skillIcons.combat, diag.skillIcons.agility, diag.skillIcons.wild);

    const deckCards = Object.keys(deck.slots || {})
      .map((code) => h.store.cardByCode.get(code))
      .filter((c) => c && !c.permanent && !c.starts_in_play);
    const traitsInDeck = root.ArkhamFilters.buildTraitIndex(deckCards);

    let probValOptions = "";
    if (ui.probMode === "code") {
      if (!deckCards.some((c) => c.code === ui.probValue)) {
        ui.probValue = deckCards[0]?.code || "";
      }
      probValOptions = deckCards
        .map((c) => `<option value="${escAttr(c.code)}"${ui.probValue === c.code ? " selected" : ""}>${esc(c.name || c.code)} (${deck.slots[c.code]} 张)</option>`)
        .join("");
    } else if (ui.probMode === "trait") {
      if (!traitsInDeck.some((t) => t.trait === ui.probValue)) {
        ui.probValue = traitsInDeck[0]?.trait || "武器";
      }
      probValOptions = (traitsInDeck.length ? traitsInDeck : [{ trait: "武器", count: 0 }])
        .map((t) => `<option value="${escAttr(t.trait)}"${ui.probValue === t.trait ? " selected" : ""}>${esc(t.trait)}</option>`)
        .join("");
    } else {
      probValOptions = root.ArkhamFilters.SLOT_OPTIONS.filter((o) => o.value && o.value !== "none")
        .map((o) => `<option value="${escAttr(o.value)}"${ui.probValue === o.value ? " selected" : ""}>${esc(o.label)}</option>`)
        .join("");
    }

    const probRes = rules.computeOpeningProbabilities(deck, h.store, {
      mode: ui.probMode,
      value: ui.probValue
    });

    if (!ui.simState) {
      ui.simState = rules.simulateOpeningHand(deck, h.store);
      ui.simMarked.clear();
    }

    const simHandHtml = (ui.simState.hand || [])
      .map((card, idx) => {
        const marked = ui.simMarked.has(idx);
        return `
          <button type="button" class="db-sim-card${marked ? " is-marked" : ""}" data-sim-idx="${idx}" title="点击勾选以在调度时重抽">
            ${h.renderCardArtImg(card.img, card.name || card.code, "db-sim-img")}
            <span class="db-sim-name">${esc(card.name || card.code)}</span>
            ${marked ? '<span class="db-sim-tag">待调度</span>' : ""}
          </button>
        `;
      })
      .join("");

    return `
      <div class="db-diag-wrap hs-parchment-panel">
        <div class="db-diag-card db-econ-card">
          <div class="db-diag-head">
            <h4>牌组每轮产出与抽空循环估算</h4>
            <label class="db-econ-rounds-pick">
              <span>参考对局轮数</span>
              <select id="db-diag-rounds">
                ${[8, 10, 12, 15].map((r) => `<option value="${r}"${ui.diagRefRounds === r ? " selected" : ""}>${r} 轮</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="db-econ-grid">
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮抽牌量</span>
              <div class="db-econ-val"><b>${econ.drawPerRound}</b><small>张/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组抽牌 +${econ.deckDrawTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableDrawPerRound}/轮</div>
                <div class="db-econ-sub-line">补给阶段 +1/轮</div>
              </div>
            </div>
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮资源数</span>
              <div class="db-econ-val"><b>${econ.resPerRound}</b><small>费/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组资源 +${econ.deckResTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableResPerRound}/轮</div>
                <div class="db-econ-sub-line">补给阶段 +1/轮</div>
                <div class="db-econ-sub-line">牌组总费用 ${econ.totalDeckCost}</div>
              </div>
            </div>
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮线索数</span>
              <div class="db-econ-val"><b>${econ.cluePerRound}</b><small>线/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组线索 +${econ.deckClueTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableCluePerRound}/轮</div>
              </div>
            </div>
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮伤害数</span>
              <div class="db-econ-val"><b>${econ.dmgPerRound}</b><small>伤/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组伤害 +${econ.deckDmgTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableDmgPerRound}/轮</div>
              </div>
            </div>
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮回血量</span>
              <div class="db-econ-val"><b>${econ.healDmgPerRound}</b><small>血/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组回血 +${econ.deckHealDmgTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableHealDmgPerRound}/轮</div>
              </div>
            </div>
            <div class="db-econ-tile">
              <span class="db-econ-lbl">每轮回san量</span>
              <div class="db-econ-val"><b>${econ.healHorPerRound}</b><small>脑/轮</small></div>
              <div class="db-econ-sub-list">
                <div class="db-econ-sub-line">牌组回san +${econ.deckHealHorTotal}</div>
                <div class="db-econ-sub-line">回合内效果最多 +${econ.repeatableHealHorPerRound}/轮</div>
              </div>
            </div>
          </div>

          <div class="db-econ-cycle-box">
            <div class="db-econ-cycle-main">
              <span class="filter-lbl-with-tip">
                <span>预计抽光一轮牌库</span>
                ${renderTipIcon(`公式：（总牌数 ${econ.drawableSize} − 牌组抽牌数 ${econ.deckDrawTotal}）÷ 每轮抽牌量 ${econ.drawPerRound} = ${econ.roundsToCycle} 轮（扣除起手 5 张后约 ${econ.roundsToCycleAfterOpening} 轮）`)}
              </span>
              <b class="is-gold">${econ.roundsToCycle} 轮</b>
            </div>
          </div>

          <details class="db-econ-details">
            <summary>查看本牌组产出贡献卡牌明细 (${econ.contributors.length} 种)</summary>
            ${
              econ.contributors.length
                ? `<div class="db-econ-contrib-list">
                    ${econ.contributors
                      .map(
                        (c) => `
                          <div class="db-econ-contrib-row">
                            <button type="button" class="db-card-link" data-open-card="${escAttr(c.code)}">${esc(c.name)}</button>
                            <span class="muted-meta">×${c.qty}</span>
                            <div class="db-econ-tags">${c.tags.map((tag) => `<span class="db-econ-tag">${esc(tag)}</span>`).join("")}</div>
                          </div>
                        `
                      )
                      .join("")}
                  </div>`
                : '<div class="muted-meta" style="padding:6px 0;">当前牌组暂无自动识别的产出卡牌。</div>'
            }
          </details>
        </div>

        <div class="db-diag-grid">
          <div class="db-diag-card">
            <div class="db-diag-head">
              <h4>费用曲线 Cost Curve</h4>
              <span class="muted-meta">平均费用：<b>${diag.avgCost}</b></span>
            </div>
            <div class="db-bars">
              ${["0", "1", "2", "3", "4+", "X"]
                .map((k) => {
                  const v = diag.costCurve[k] || 0;
                  const pct = Math.round((v / maxCostVal) * 100);
                  return `
                    <div class="db-bar-col">
                      <span class="db-bar-num">${v}</span>
                      <div class="db-bar-track"><div class="db-bar-fill" style="height:${pct}%"></div></div>
                      <span class="db-bar-lbl">${k}</span>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>

          <div class="db-diag-card">
            <div class="db-diag-head">
              <h4>投入图标分布</h4>
              <span class="muted-meta">总计：<b>${diag.skillIcons.total}</b> 点</span>
            </div>
            <div class="db-bars">
              ${[
                ["willpower", "意志", "is-will"],
                ["intellect", "智力", "is-int"],
                ["combat", "战力", "is-com"],
                ["agility", "敏捷", "is-agi"],
                ["wild", "狂野", "is-wild"]
              ]
                .map(([k, lbl, cls]) => {
                  const v = diag.skillIcons[k] || 0;
                  const pct = Math.round((v / maxIconVal) * 100);
                  return `
                    <div class="db-bar-col">
                      <span class="db-bar-num">${v}</span>
                      <div class="db-bar-track"><div class="db-bar-fill ${cls}" style="height:${pct}%"></div></div>
                      <span class="db-bar-lbl"><img class="ah-skill-ico is-sm" src="../assets/icons/skill_${escAttr(k)}.svg" alt="">${lbl}</span>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        </div>

        <div class="db-diag-card">
          <div class="db-diag-head">
            <h4>槽位占用与类型分布</h4>
            <span class="muted-meta">支援 ${diag.typeCounts.asset} · 事件 ${diag.typeCounts.event} · 技能 ${diag.typeCounts.skill} · 弱点 ${diag.typeCounts.weakness}</span>
          </div>
          <div class="db-slot-grid">
            ${rules.SLOT_KEYS.map((s) => {
              const cnt = diag.slotCounts[s.key] || 0;
              const warn = cnt >= s.warnAt;
              return `<div class="db-slot-pill${warn ? " is-warn" : ""}"><span>${esc(s.label)}</span><b>${cnt}</b><small>${esc(s.capLabel)}</small></div>`;
            }).join("")}
          </div>
          ${
            diag.slotWarnings.length
              ? `<div class="db-slot-warn-note">槽位拥挤提示：${diag.slotWarnings.map((w) => `${w.label}槽共占用 ${w.count} 格`).join("、")}</div>`
              : ""
          }
        </div>

        <div class="db-diag-card">
          <div class="db-diag-head">
            <h4>起手抽牌模拟器 &amp; 精确调度概率</h4>
            <div class="db-sim-btns">
              <button type="button" class="btn btn-xs btn-gold" id="db-sim-deal-btn">重发 5 张起手</button>
              <button type="button" class="btn btn-xs" id="db-sim-mulligan-btn"${ui.simMarked.size ? "" : " disabled"}>执行调度 (${ui.simMarked.size})</button>
            </div>
          </div>
          <div class="db-sim-hand">${simHandHtml || '<span class="muted-meta">牌组暂无可抽取牌</span>'}</div>
          ${
            ui.simState.setAsideWeaknesses?.length
              ? `<div class="muted-meta" style="margin-top:6px;">起手抽到并按规则重抽的弱点：${ui.simState.setAsideWeaknesses.map((w) => esc(w.name || w.code)).join("、")}</div>`
              : ""
          }

          <div class="db-prob-box">
            <span class="db-prob-title">精确起手摸到率（超几何分布）：</span>
            <div class="db-prob-controls">
              <select id="db-prob-mode">
                <option value="trait"${ui.probMode === "trait" ? " selected" : ""}>按特性</option>
                <option value="code"${ui.probMode === "code" ? " selected" : ""}>按单卡</option>
                <option value="slot"${ui.probMode === "slot" ? " selected" : ""}>按槽位</option>
              </select>
              <select id="db-prob-value">${probValOptions}</select>
            </div>
            <div class="db-prob-results">
              <span>牌库目标：<b>${probRes.targetCount} / ${probRes.deckSize}</b> 张</span>
              <span>首抓 5 张 ≥1 张：<b>${formatPct(probRes.pFirst5)}</b></span>
              <span>全换调度后 ≥1 张：<b class="is-gold">${formatPct(probRes.pAfterMulligan)}</b></span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderUpgradesTab(deck, env) {
    const h = host();
    const decks = h.getDecks() || [];
    const rules = root.ArkhamDeckRules;
    const lineage = decks
      .filter((d) => (d.lineage_id || d.id) === (deck.lineage_id || deck.id))
      .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));

    let baseDeck = lineage.find((d) => d.id === ui.compareDeckId);
    if (!baseDeck || baseDeck.id === deck.id) {
      baseDeck = deck.parent_deck_id ? lineage.find((d) => d.id === deck.parent_deck_id) : null;
      if (!baseDeck && lineage.length > 1) {
        baseDeck = lineage.find((d) => d.id !== deck.id) || null;
      }
      ui.compareDeckId = baseDeck ? baseDeck.id : null;
    }

    const timelineHtml = lineage
      .map(
        (rev) => `
          <button type="button" class="btn btn-xs${rev.id === deck.id ? " is-active" : ""}" data-db-switch-rev="${escAttr(rev.id)}">
            ${esc(rev.revision_label || rev.name)}
          </button>
        `
      )
      .join("");

    if (!baseDeck) {
      return `
        <div class="db-diag-wrap hs-parchment-panel">
          <div class="db-diag-card">
            <div class="db-diag-head">
              <h4 class="filter-lbl-with-tip">
                <span>升级路线与版本对比</span>
                ${renderTipIcon("点击右侧底部「衍生升级」创建下一章升级草稿后，可在此实时比对增删卡牌与精确 XP 差价")}
              </h4>
              <span class="muted-meta">当前仅 1 个版本</span>
            </div>
            <div class="db-timeline">${timelineHtml}</div>
          </div>
        </div>
      `;
    }

    const diff = rules.computeUpgradeDiff(baseDeck, deck, h.store);
    const compareOpts = lineage
      .filter((d) => d.id !== deck.id)
      .map((d) => `<option value="${escAttr(d.id)}"${d.id === baseDeck.id ? " selected" : ""}>${esc(d.revision_label || d.name)}</option>`)
      .join("");

    let engineUpHtml = "";
    if (ui.engineUpgradeCheck) {
      if (!ui.engineUpgradeCheck.ok) {
        engineUpHtml = `<div class="db-engine-res is-err">引擎核对失败：${esc(ui.engineUpgradeCheck.error || "")}</div>`;
      } else {
        const up = ui.engineUpgradeCheck.upgrade || {};
        engineUpHtml = `<div class="db-engine-res is-ok">游戏引擎核对升级花费：<b>${up.xpSpent ?? "?"} XP</b></div>`;
      }
    }

    return `
      <div class="db-diag-wrap hs-parchment-panel">
        <div class="db-diag-card">
          <div class="db-diag-head">
            <h4>同路线版本时间轴（点击切换编辑版本）</h4>
          </div>
          <div class="db-timeline">${timelineHtml}</div>
        </div>

        <div class="db-diag-card">
          <div class="db-diag-head">
            <div class="db-upgrade-compare-pick">
              <span>对比基准：</span>
              <select id="db-compare-select">${compareOpts}</select>
              <span>→ 当前版</span>
            </div>
            <div class="db-upgrade-xp-summary">
              <span>净花费经验：<b class="is-gold">${diff.netXpSpent} XP</b></span>
              <button type="button" id="db-engine-upgrade-btn" class="btn btn-xs${env.engineAvailable ? " btn-gold" : ""}"${env.engineAvailable ? "" : " disabled"}>引擎核对 XP</button>
            </div>
          </div>
          ${engineUpHtml}

          <div class="db-diff-sections">
            ${
              diff.upgraded.length
                ? `<div class="db-diff-group"><h5>同名升级（补差价）</h5><ul>${diff.upgraded
                    .map(
                      (u) =>
                        `<li><b>${esc(u.name)}</b> ×${u.qty}：${u.fromXp} XP → ${u.toXp} XP <span class="db-xp-pip">花费 ${u.xpCost} XP</span></li>`
                    )
                    .join("")}</ul></div>`
                : ""
            }
            ${
              diff.added.length
                ? `<div class="db-diff-group is-add"><h5>新加入卡牌</h5><ul>${diff.added
                    .map(
                      (a) =>
                        `<li>+ ${a.qty}× <button type="button" class="db-card-link" data-open-card="${escAttr(a.code)}">${esc(a.name)}</button> (${a.xp} XP) <span class="db-xp-pip">花费 ${a.xpCost} XP</span></li>`
                    )
                    .join("")}</ul></div>`
                : ""
            }
            ${
              diff.removed.length
                ? `<div class="db-diff-group is-rem"><h5>移出卡牌</h5><ul>${diff.removed
                    .map(
                      (r) =>
                        `<li>− ${r.qty}× <button type="button" class="db-card-link" data-open-card="${escAttr(r.code)}">${esc(r.name)}</button> (${r.xp} XP)</li>`
                    )
                    .join("")}</ul></div>`
                : ""
            }
            ${
              diff.custChanges.length
                ? `<div class="db-diff-group"><h5>可定制卡牌勾选变化</h5><ul>${diff.custChanges
                    .map((c) => `<li><b>${esc(c.name)}</b>：${c.fromXp} XP → ${c.toXp} XP <span class="db-xp-pip">增量 ${c.xpCost} XP</span></li>`)
                    .join("")}</ul></div>`
                : ""
            }
            ${
              diff.sideChanges.length
                ? `<div class="db-diff-group"><h5>副牌组 / 备选区变化</h5><ul>${diff.sideChanges
                    .map((s) => `<li>${esc(s.name)}：${s.from} → ${s.to}</li>`)
                    .join("")}</ul></div>`
                : ""
            }
            ${
              !diff.upgraded.length && !diff.added.length && !diff.removed.length && !diff.custChanges.length && !diff.sideChanges.length
                ? '<p class="muted-meta">当前版本与基准版本卡牌完全一致。</p>'
                : ""
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderLeftTome(activeDeck, env) {
    const isEdit = ui.trayMode === "edit" && Boolean(activeDeck);
    const activeBookTab = isEdit ? ui.bookTab : "collection";

    let bookBodyHtml = "";
    if (ui.heroPickerOpen) {
      bookBodyHtml = renderHeroPicker();
    } else if (activeBookTab === "diagnostics" && activeDeck) {
      bookBodyHtml = renderDiagnosticsTab(activeDeck);
    } else if (activeBookTab === "upgrades" && activeDeck) {
      bookBodyHtml = renderUpgradesTab(activeDeck, env);
    } else {
      bookBodyHtml = renderCollectionSpread(activeDeck);
    }

    return `
      <div class="hs-tome-col">
        <div class="hs-bookmarks">
          <div class="hs-faction-bookmarks" role="group" aria-label="职阶书签" ${activeBookTab !== "collection" || ui.heroPickerOpen ? 'style="opacity:0.45;pointer-events:none;"' : ""}>
            ${FACTION_BOOKMARKS.map(
              ([val, lbl, cls]) => `
                <button
                  type="button"
                  class="hs-bookmark bm-${cls}${ui.faction === val ? " is-active" : ""}"
                  data-db-faction="${escAttr(val)}"
                >${esc(lbl)}</button>
              `
            ).join("")}
          </div>
          <div class="hs-book-tabs" role="group" aria-label="工坊书页视图">
            <button type="button" class="hs-book-tab${activeBookTab === "collection" ? " is-active" : ""}" data-db-rtab="collection">收藏书页</button>
            <button type="button" class="hs-book-tab${activeBookTab === "diagnostics" ? " is-active" : ""}" data-db-rtab="diagnostics" ${isEdit ? "" : "disabled title=\"请先选择或新建套牌\""}>构筑诊断 &amp; 起手</button>
            <button type="button" class="hs-book-tab${activeBookTab === "upgrades" ? " is-active" : ""}" data-db-rtab="upgrades" ${isEdit ? "" : "disabled title=\"请先选择或新建套牌\""}>升级路线</button>
          </div>
        </div>

        <div class="hs-book">
          ${bookBodyHtml}
        </div>
      </div>
    `;
  }

  /* ========================================================================
     4. Right Vertical Deck Tray — State A ("我的套牌") & State B (Edit Strip)
     ======================================================================== */
  function renderDeckShelf(decks) {
    const h = host();
    const rules = root.ArkhamDeckRules;

    const groupMap = new Map();
    for (const d of decks) {
      const lid = d.lineage_id || d.id;
      if (!groupMap.has(lid)) {
        groupMap.set(lid, { lineageId: lid, revs: [] });
      }
      groupMap.get(lid).revs.push(d);
    }
    const groups = Array.from(groupMap.values());
    for (const g of groups) {
      g.revs.sort((a, b) =>
        String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || ""))
      );
      g.latestStamp = String(g.revs[0]?.updated_at || g.revs[0]?.created_at || "");
    }
    groups.sort((a, b) => b.latestStamp.localeCompare(a.latestStamp));

    const bannersHtml = groups.length
      ? groups
          .map((g) => {
            const lid = g.lineageId;
            const pickedId = ui.shelfSelectedByLineage[lid];
            const d = g.revs.find((r) => r.id === pickedId) || g.revs[0];
            ui.shelfSelectedByLineage[lid] = d.id;
            const frontInv = rules.getEffectiveInvestigatorFront(d, h.store) || h.store.cardByCode.get(d.investigator_code);
            const val = rules.validateDeckLocal(d, h.store);
            const artPath = frontInv ? (frontInv.img_p || frontInv.img) : "";
            const hasRevs = g.revs.length > 1;
            const statusText = `${val.stats.countedSize}/${val.stats.requiredSize}`;
            const displayTitle = hasRevs ? d.name.replace(/\s*\[[^\]]+\]\s*$/, "") : d.name;
            const revSelectHtml = hasRevs
              ? `<select class="hs-shelf-rev-select" data-lineage-rev-select="${escAttr(lid)}" aria-label="选择升级版本">
                  ${g.revs
                    .map((r) => {
                      const rVal = rules.validateDeckLocal(r, h.store);
                      const lbl = r.revision_label || r.name;
                      return `<option value="${escAttr(r.id)}"${r.id === d.id ? " selected" : ""}>${esc(lbl)} · ${rVal.stats.totalXp} XP</option>`;
                    })
                    .join("")}
                </select>`
              : (d.revision_label ? `<span class="hs-rev-chip">${esc(d.revision_label)}</span>` : "");
            return `
              <div class="hs-deck-banner ${frontInv ? h.getFactionClass(frontInv) : ""}" data-open-deck="${escAttr(d.id)}" role="button" tabindex="0">
                ${artPath ? `<img class="hs-banner-art" src="${escAttr(h.assetUrl(artPath))}" data-art-rel="${escAttr(artPath)}" alt="" loading="lazy">` : ""}
                <div class="hs-banner-scrim"></div>
                <div class="hs-banner-content">
                  <div class="hs-banner-title">${esc(displayTitle)}</div>
                  <div class="hs-banner-sub">
                    <span>${esc(frontInv ? (frontInv.name || frontInv.real_name) : d.investigator_code)}</span>
                    ${revSelectHtml}
                  </div>
                </div>
                <div class="hs-banner-right">
                  <span class="hs-banner-count ${val.valid ? "is-valid" : "is-warn"}">${esc(statusText)}</span>
                  <span class="hs-banner-xp">${val.stats.totalXp} XP</span>
                </div>
                <div class="hs-banner-actions">
                  <button type="button" class="hs-tile-btn" data-shelf-clone="${escAttr(d.id)}" title="复制套牌">⧉</button>
                  <button type="button" class="hs-tile-btn is-danger" data-shelf-delete="${escAttr(d.id)}" title="删除套牌">×</button>
                </div>
              </div>
            `;
          })
          .join("")
      : `
        <div class="hs-shelf-empty">
          <div class="hs-shelf-sigil" aria-hidden="true">✦</div>
          <h4 class="filter-lbl-with-tip">
            <span>暂无套牌</span>
            ${renderTipIcon("点击新建套牌挑选调查员，或导入《诡镇奇谈》客户端牌组 JSON；保存的套牌会计入「我的牌组采用率」", "is-left")}
          </h4>
          <button type="button" class="btn btn-gold hs-shelf-cta" id="db-welcome-create-btn">+ 新建套牌</button>
          <button type="button" class="btn btn-sm" id="db-welcome-import-btn">导入游戏 JSON</button>
        </div>
      `;

    const countText = groups.length !== decks.length ? `${groups.length} 套 · ${decks.length} 版` : `${decks.length} 副`;

    return `
      <aside class="hs-tray hs-tray-shelf">
        <div class="hs-tray-header">
          <span class="hs-tray-title">我的套牌</span>
          <span class="hs-tray-count-pill">${esc(countText)}</span>
        </div>

        <div class="hs-deck-shelf">
          ${bannersHtml}
        </div>

        ${
          groups.length
            ? `<div class="hs-tray-footer">
                 <button type="button" class="btn btn-gold hs-new-deck-btn" id="db-new-btn">+ 新建套牌</button>
               </div>`
            : ""
        }
      </aside>
    `;
  }

  function costSortKey(card) {
    if (!card) return 999;
    if (card.cost === -2) return 50;
    if (typeof card.cost === "number") return card.cost;
    return 80;
  }

  function renderDeckTileRow(row, zone, validation, deck, metaObj, invCard) {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const { card, qty, tabooEntry } = row;
    const xp = rules.getEffectiveCardXp(card, tabooEntry, metaObj);
    const maxLimit = zone === "slots" ? rules.getCardDeckLimit(card, tabooEntry) : 99;
    const isCust = Array.isArray(card.customization_options) && card.customization_options.length > 0;
    const custOpen = ui.expandedCust.has(card.code);
    const custMap = isCust ? rules.parseCustomizationMeta(metaObj, card.code) : {};
    const custXp = isCust ? rules.getCustomizationXp(card, metaObj) : 0;

    let custPanelHtml = "";
    if (isCust && custOpen) {
      const rawText = String(card.customization_text_md_tpl || card.real_customization_text || "");
      const lines = rawText.split(/\r?\n/).filter((l) => l.trim());
      custPanelHtml = `
        <div class="db-cust-panel hs-tile-cust-panel">
          ${card.customization_options
            .map((opt, idx) => {
              const need = Number(opt.xp) || 1;
              const cur = Number(custMap[idx]) || 0;
              const lineTxt = lines[idx] ? lines[idx].replace(/^[□\s]+/, "") : `定制选项 #${idx + 1}`;
              return `
                <div class="db-cust-row">
                  <div class="db-cust-checks">
                    ${Array.from({ length: need }, (_, boxIdx) => {
                      const checked = cur >= boxIdx + 1;
                      return `<input type="checkbox" class="db-cust-box" data-cust-code="${escAttr(card.code)}" data-cust-idx="${idx}" data-cust-box="${boxIdx + 1}"${checked ? " checked" : ""}>`;
                    }).join("")}
                  </div>
                  <div class="db-cust-desc">${h.renderRichMarkdown(lineTxt)}</div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    const hasErr = validation.errors.some((e) => Array.isArray(e.codes) && e.codes.includes(card.code));
    const hasWarn = validation.warnings.some((w) => Array.isArray(w.codes) && w.codes.includes(card.code));
    const costLabel = card.cost === -2 ? "X" : (typeof card.cost === "number" ? String(card.cost) : "—");
    const qtyLabel = qty === 1 && (card.is_unique || maxLimit === 1) ? "★" : String(qty);
    const artSrc = card.img ? h.assetUrl(card.img) : "";

    return `
      <div class="hs-deck-tile ${h.getFactionClass(card)}${hasErr ? " is-error" : hasWarn ? " is-warn" : ""}" data-hs-tile="${escAttr(card.code)}">
        <span class="hs-tile-cost${card.cost === -2 ? " is-var" : typeof card.cost !== "number" ? " is-none" : ""}">${esc(costLabel)}</span>
        <button
          type="button"
          class="hs-tile-body"
          data-qty-delta="-1"
          data-card-code="${escAttr(card.code)}"
          title="左键减少 1 张 · 右键查看卡牌详情"
        >
          ${artSrc ? `<img class="hs-tile-art" src="${escAttr(artSrc)}" data-art-rel="${escAttr(card.img)}" alt="" loading="lazy">` : ""}
          <span class="hs-tile-scrim"></span>
          <span class="hs-tile-label">
            <span class="hs-tile-name">${card.is_unique ? "✦ " : ""}${esc(card.name || card.real_name || card.code)}</span>
            ${xp > 0 ? `<span class="hs-tile-xp">${xp}XP</span>` : ""}
          </span>
        </button>
        <div class="hs-tile-actions">
          ${isCust ? `<button type="button" class="hs-tile-btn is-cust" data-toggle-cust="${escAttr(card.code)}" title="展开可定制选项">定(${custXp})</button>` : ""}
          <button type="button" class="hs-tile-btn" data-qty-delta="1" data-card-code="${escAttr(card.code)}" ${qty >= maxLimit ? "disabled" : ""} title="增加 1 张">+</button>
          <button type="button" class="hs-tile-btn" data-move-zone="${escAttr(card.code)}" title="${zone === "slots" ? "移至备选副牌组" : "移回主牌组"}">${zone === "slots" ? "备" : "主"}</button>
          <button type="button" class="hs-tile-btn" data-open-card="${escAttr(card.code)}" title="查看卡牌详情" aria-label="查看 ${escAttr(card.name || card.code)} 详情">${INSPECT_ICON_SVG}</button>
        </div>
        <span class="hs-tile-qty">${esc(qtyLabel)}</span>
      </div>
      ${custPanelHtml}
    `;
  }

  function renderDeckEditTray(deck, env) {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const baseInv = h.store.cardByCode.get(deck.investigator_code);
    const frontInv = rules.getEffectiveInvestigatorFront(deck, h.store) || baseInv;
    const backInv = rules.getEffectiveInvestigatorBack(deck, h.store) || baseInv;
    const parallelCard = baseInv ? rules.getParallelVariantFor(baseInv.code, h.store) : null;

    const invList = (h.store.coreInvestigators || []).slice();
    if (baseInv && !invList.some((c) => c.code === baseInv.code)) {
      invList.unshift(baseInv);
    }

    const metaObj = rules.parseMeta(deck.meta);
    const poolPreset = getPoolPresetId(metaObj);
    const poolSet = rules.getPoolSetFromMeta(metaObj);
    const validation = rules.validateDeckLocal(deck, h.store);
    const diag = rules.computeDeckDiagnostics(deck, h.store);
    const tabooVer = deck.taboo_version || "off";
    const tabooMap = tabooVer !== "off" ? h.store.tabooByVerCode.get(tabooVer) : null;
    const specs = rules.getInvestigatorSelectionSpecs(backInv);

    const invArtPath = frontInv ? (frontInv.img_p || frontInv.img) : "";
    const invOpts = invList
      .map(
        (inv) =>
          `<option value="${escAttr(inv.code)}"${inv.code === deck.investigator_code ? " selected" : ""}>${esc(inv.name || inv.real_name)} · ${esc(h.getFactionLabel(inv))} (#${esc(inv.code)})</option>`
      )
      .join("");

    // Dynamic investigator options (driven by effective back card)
    const specsHtml = specs.length
      ? `<div class="db-selections-box">
          ${specs
            .map((spec) => {
              const curVal = String(metaObj[spec.key] || spec.defaultValue || "");
              return `
                <label class="filter-field">
                  <span>${esc(spec.name)}</span>
                  <select class="db-meta-select" data-meta-key="${escAttr(spec.key)}">
                    ${spec.options
                      .map(
                        (o) =>
                          `<option value="${escAttr(o.value)}"${String(o.value) === curVal ? " selected" : ""}>${esc(o.label)}</option>`
                      )
                      .join("")}
                  </select>
                </label>
              `;
            })
            .join("")}
        </div>`
      : "";

    // Custom pack checkboxes if needed
    let packCheckHtml = "";
    if (poolPreset === "custom" || ui.showPackCustom) {
      const sortedCycles = [...h.store.cycles].sort((a, b) => (a.position || 999) - (b.position || 999));
      packCheckHtml = `
        <div class="db-pack-custom-box">
          ${sortedCycles
            .map((cyc) => {
              const cPacks = h.store.packs.filter((p) => p.cycle_code === cyc.code);
              if (!cPacks.length) return "";
              return `
                <div class="db-pack-cyc">
                  <div class="db-pack-cyc-title">${esc(cyc.name || cyc.real_name)}</div>
                  <div class="db-pack-checks">
                    ${cPacks
                      .map((p) => {
                        const checked = !poolSet || poolSet.has(p.code);
                        return `<label class="db-pack-chk"><input type="checkbox" class="db-pool-pack-chk" value="${escAttr(p.code)}"${checked ? " checked" : ""}><span>${esc(p.name || p.real_name)}</span></label>`;
                      })
                      .join("")}
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    const parallelEditHtml = parallelCard && baseInv
      ? `
        <div class="hs-hp-side-toggles is-in-settings">
          <div class="hs-hp-side-group">
            <span>正面</span>
            <div class="db-mini-seg">
              <button type="button" class="btn btn-xs${frontInv?.code === baseInv.code ? " is-active" : ""}" data-deck-front="orig">原版</button>
              <button type="button" class="btn btn-xs${frontInv?.code === parallelCard.code ? " is-active" : ""}" data-deck-front="parallel">平行</button>
            </div>
          </div>
          <div class="hs-hp-side-group">
            <span>背面</span>
            <div class="db-mini-seg">
              <button type="button" class="btn btn-xs${backInv?.code === baseInv.code ? " is-active" : ""}" data-deck-back="orig">原版</button>
              <button type="button" class="btn btn-xs${backInv?.code === parallelCard.code ? " is-active" : ""}" data-deck-back="parallel">平行</button>
            </div>
          </div>
        </div>
      `
      : "";

    const settingsHtml = ui.showDeckSettings
      ? `
        <div class="hs-deck-settings" id="hs-deck-settings">
          <div class="db-inv-scope-row">
            <span>更换调查员</span>
          </div>
          <select id="db-inv-select" class="hs-setting-select">${invOpts}</select>
          ${parallelEditHtml}
          <div class="db-meta-grid">
            <label class="filter-field">
              <span>版本标签</span>
              <input type="text" id="db-revision-label" value="${escAttr(deck.revision_label || "")}" placeholder="如 0 XP 初始">
            </label>
            <label class="filter-field">
              <span>卡池预设</span>
              <select id="db-pool-preset">
                <option value="all"${poolPreset === "all" ? " selected" : ""}>全部官方卡池</option>
                <option value="phase1"${poolPreset === "phase1" ? " selected" : ""}>第一期卡池 (核心+5起始包)</option>
                <option value="core_only"${poolPreset === "core_only" ? " selected" : ""}>仅基础核心 (Core+Revised)</option>
                <option value="custom"${poolPreset === "custom" ? " selected" : ""}>自定义勾选扩充包…</option>
              </select>
            </label>
          </div>
          ${packCheckHtml}
          <div class="hs-settings-actions">
            <button type="button" class="btn btn-xs" id="db-clone-btn">复制为新牌组</button>
            <button type="button" class="btn btn-xs" id="db-delete-btn">删除此牌组</button>
          </div>
        </div>
      `
      : "";

    // Mini Mana Curve
    const maxCurve = Math.max(1, ...Object.values(diag.costCurve));
    const miniCurveHtml = `
      <div class="hs-mini-curve" aria-label="迷你法力费用曲线">
        <div class="hs-mini-bars">
          ${["0", "1", "2", "3", "4+", "X"]
            .map((k) => {
              const v = diag.costCurve[k] || 0;
              const pct = v > 0 ? Math.max(14, Math.round((v / maxCurve) * 100)) : 4;
              return `
                <button
                  type="button"
                  class="hs-mini-bar${ui.cost === k ? " is-active" : ""}"
                  data-hs-cost="${k}"
                  title="点击筛选 ${k} 费卡牌 (${v} 张)"
                >
                  <span class="hs-mini-num">${v || ""}</span>
                  <span class="hs-mini-track"><span class="hs-mini-fill" style="height:${pct}%"></span></span>
                  <span class="hs-mini-lbl">${k}</span>
                </button>
              `;
            })
            .join("")}
        </div>
        <div class="hs-mini-avg">均费 <b>${diag.avgCost}</b></div>
      </div>
    `;

    // Engine validation strip
    let engineHtml = "";
    if (ui.engineBusy) {
      engineHtml = `<div class="db-engine-res is-busy">正在调用客户端引擎校验…</div>`;
    } else if (ui.engineCheck) {
      if (!ui.engineCheck.ok) {
        engineHtml = `<div class="db-engine-res is-err">引擎校验调用失败：${esc(ui.engineCheck.error || "未知错误")}</div>`;
      } else {
        const v = ui.engineCheck.validation || {};
        if (v.valid) {
          engineHtml = `<div class="db-engine-res is-ok">游戏本体引擎复核通过 ✓（可直接导入客户端）</div>`;
        } else {
          const errs = (v.errors || []).map(translateEngineError);
          engineHtml = `<div class="db-engine-res is-err"><strong>游戏引擎发现问题：</strong><ul>${errs.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></div>`;
        }
      }
    }

    // Active zone tiles
    const activeMap = ui.activeZone === "sideSlots" ? deck.sideSlots || {} : deck.slots || {};
    const mainCount = Object.values(deck.slots || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const sideCount = Object.values(deck.sideSlots || {}).reduce((a, b) => a + (Number(b) || 0), 0);

    const rows = [];
    for (const [code, rawQty] of Object.entries(activeMap)) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const card = h.store.cardByCode.get(code);
      if (!card) continue;
      const tabooEntry = tabooMap ? tabooMap.get(code) : null;
      const isWeak = card.code === "01000" || card.subtype_code === "weakness" || card.subtype_code === "basicweakness";
      const isSig = backInv && rules.isSignatureCardFor(card, backInv);
      rows.push({ card, qty, tabooEntry, isWeak, isSig });
    }

    let tilesHtml = "";
    const resetSpecialBtnHtml = ui.activeZone === "slots"
      ? '<button type="button" class="btn btn-xs hs-reset-special-btn" id="db-reset-specials-btn" title="恢复该调查员的默认专属牌与随机基础弱点（保留其他主牌）">重置</button>'
      : "";
    if (ui.deckSortMode === "type") {
      const groups = [
        { key: "asset", title: "支援 Asset", rows: [] },
        { key: "event", title: "事件 Event", rows: [] },
        { key: "skill", title: "技能 Skill", rows: [] },
        { key: "other", title: "专属与弱点", rows: [] }
      ];
      for (const r of rows) {
        const gKey = !r.isWeak && !r.isSig && (r.card.type_code === "asset" || r.card.type_code === "event" || r.card.type_code === "skill")
          ? r.card.type_code
          : "other";
        groups.find((g) => g.key === gKey).rows.push(r);
      }
      const hasReqSpecials = ui.activeZone === "slots" && Boolean(backInv?.deck_requirements);
      tilesHtml = groups
        .filter((g) => g.rows.length > 0 || (g.key === "other" && hasReqSpecials))
        .map((g) => {
          g.rows.sort((a, b) => costSortKey(a.card) - costSortKey(b.card) || String(a.card.code).localeCompare(String(b.card.code)));
          const gTotal = g.rows.reduce((s, r) => s + r.qty, 0);
          const headInner = g.key === "other"
            ? `<span>${esc(g.title)} (${gTotal})</span>${resetSpecialBtnHtml}`
            : `<span>${esc(g.title)} (${gTotal})</span>`;
          const bodyInner = g.rows.length
            ? g.rows.map((r) => renderDeckTileRow(r, ui.activeZone, validation, deck, metaObj, backInv)).join("")
            : '<div class="muted-meta" style="padding:6px 8px;font-size:0.72rem;">已清空，点击右上「重置」恢复</div>';
          return `
            <div class="hs-tile-group">
              <div class="hs-tile-group-head">${headInner}</div>
              ${bodyInner}
            </div>
          `;
        })
        .join("");
    } else {
      const mainRows = rows.filter((r) => !r.isWeak && !r.isSig);
      const specialRows = rows.filter((r) => r.isWeak || r.isSig);
      if (ui.deckSortMode === "name") {
        mainRows.sort((a, b) =>
          String(a.card.name || a.card.real_name || a.card.code).localeCompare(
            String(b.card.name || b.card.real_name || b.card.code),
            "zh-CN"
          )
        );
      } else {
        mainRows.sort(
          (a, b) =>
            costSortKey(a.card) - costSortKey(b.card) ||
            String(a.card.name || a.card.code).localeCompare(String(b.card.name || b.card.code), "zh-CN")
        );
      }
      specialRows.sort((a, b) => String(a.card.code).localeCompare(String(b.card.code)));
      const showSpecialSection = specialRows.length > 0 || (ui.activeZone === "slots" && Boolean(backInv?.deck_requirements));
      const specialTotal = specialRows.reduce((s, r) => s + r.qty, 0);
      tilesHtml =
        mainRows.map((r) => renderDeckTileRow(r, ui.activeZone, validation, deck, metaObj, backInv)).join("") +
        (showSpecialSection
          ? `<div class="hs-tile-group">
              <div class="hs-tile-group-head">
                <span>专属与弱点 (${specialTotal})</span>
                ${resetSpecialBtnHtml}
              </div>
              ${
                specialRows.length
                  ? specialRows.map((r) => renderDeckTileRow(r, ui.activeZone, validation, deck, metaObj, backInv)).join("")
                  : '<div class="muted-meta" style="padding:6px 8px;font-size:0.72rem;">已清空，点击右上「重置」恢复</div>'
              }
            </div>`
          : "");
    }

    const isParFront = Boolean(metaObj.alternate_front);
    const isParBack = Boolean(metaObj.alternate_back);

    return `
      <aside class="hs-tray hs-tray-edit">
        <div class="hs-hero-banner ${frontInv ? h.getFactionClass(frontInv) : ""}" id="db-hero-banner">
          ${invArtPath ? `<img class="hs-hero-banner-art" src="${escAttr(h.assetUrl(invArtPath))}" data-art-rel="${escAttr(invArtPath)}" alt="">` : ""}
          <div class="hs-hero-banner-scrim"></div>
          <div class="hs-hero-banner-inner">
            <input type="text" id="db-deck-name" class="hs-deck-title-input" value="${escAttr(deck.name)}" aria-label="牌组名称">
            <div class="hs-hero-subrow">
              <div class="hs-hero-ident">
                <button type="button" class="hs-hero-inv-link" data-open-card="${escAttr(frontInv ? frontInv.code : deck.investigator_code)}" title="点击查看调查员详情与构筑规则">
                  ${esc(frontInv ? (frontInv.name || frontInv.real_name) : deck.investigator_code)}
                </button>
                ${isParFront ? '<span class="hs-hero-par-badge">平行正</span>' : ""}
                ${isParBack ? `<button type="button" class="hs-hero-par-badge is-link" data-open-card="${escAttr(backInv.code)}" title="点击查看平行背面构筑需求">平行背</button>` : ""}
              </div>
              ${
                frontInv
                  ? `<span class="hs-hero-stats">${renderInlineInvStatsHtml(frontInv)}</span>`
                  : ""
              }
              <button type="button" id="db-settings-toggle-btn" class="btn btn-xs${ui.showDeckSettings ? " is-active" : ""}" title="设置调查员、正反平行版、卡池预设与操作">⚙ 设置</button>
            </div>
          </div>
        </div>

        ${miniCurveHtml}
        ${specsHtml}
        ${settingsHtml}

        <div class="db-validation-box ${validation.valid ? "is-valid" : "is-invalid"}">
          <div class="db-val-top">
            <div>
              <strong>${validation.valid ? "本地校验通过 ✓" : `待修正 (${validation.errors.length} 项)`}</strong>
              <span class="db-val-counts"><b>${validation.stats.countedSize}/${validation.stats.requiredSize}</b> 张 · <b>${validation.stats.totalXp} XP</b></span>
            </div>
            <button
              type="button"
              id="db-engine-validate-btn"
              class="btn btn-xs${env.engineAvailable ? " btn-gold" : ""}"
              ${env.engineAvailable ? "" : "disabled"}
              title="${env.engineAvailable ? "调用游戏本体 build-engine/engine.js 进行权威终审" : "请使用 StartLibrary.cmd 启动本地服务以启用游戏引擎复核"}"
            >
              用游戏本体复核
            </button>
          </div>
          ${
            validation.errors.length
              ? `<ul class="db-val-list">${validation.errors.map((e) => `<li>${esc(e.message)}</li>`).join("")}</ul>`
              : ""
          }
          ${
            validation.warnings.length
              ? `<ul class="db-val-warn-list">${validation.warnings.map((w) => `<li>[提示] ${esc(w.message)}</li>`).join("")}</ul>`
              : ""
          }
          ${engineHtml}
        </div>

        <div class="hs-tray-controls">
          <div class="db-mini-seg">
            <button type="button" class="btn btn-xs${ui.activeZone === "slots" ? " is-active" : ""}" data-db-zone="slots">主牌组 (${mainCount})</button>
            <button type="button" class="btn btn-xs${ui.activeZone === "sideSlots" ? " is-active" : ""}" data-db-zone="sideSlots">备选 (${sideCount})</button>
          </div>
          <div class="db-mini-seg">
            <button type="button" class="btn btn-xs${ui.deckSortMode === "cost" ? " is-active" : ""}" data-db-sort-mode="cost" title="按炉石费用升序排列">按费</button>
            <button type="button" class="btn btn-xs${ui.deckSortMode === "type" ? " is-active" : ""}" data-db-sort-mode="type" title="按支援/事件/技能分组">按类</button>
            <button type="button" class="btn btn-xs${ui.deckSortMode === "name" ? " is-active" : ""}" data-db-sort-mode="name" title="按卡牌中文名称排序">按名</button>
          </div>
        </div>

        <div class="hs-deck-tiles">
          ${tilesHtml || '<div class="muted-meta" style="padding:20px 10px;text-align:center;">当前区域为空，请在左侧书页点击卡牌加入。</div>'}
        </div>

        <div class="hs-tray-footer hs-tray-footer-edit">
          <div class="hs-tray-footer-main">
            <button type="button" class="btn btn-gold hs-done-btn" id="db-done-btn">完成</button>
            <button type="button" class="btn btn-xs" id="db-derive-btn" title="基于当前牌组衍生一条升级版本">衍生升级</button>
          </div>
          <div class="hs-tray-footer-share" role="group" aria-label="分享与导出">
            <button type="button" class="btn btn-xs" id="db-tray-code-btn" title="复制一串短代码，别人粘贴到「导入」即可还原这副牌">复制代码</button>
            ${canShareLink() ? '<button type="button" class="btn btn-xs" id="db-share-link-btn" title="复制一个链接，对方打开就能导入这副牌">分享链接</button>' : ""}
            <button type="button" class="btn btn-xs" id="db-copy-json-btn">复制 JSON</button>
            <button type="button" class="btn btn-xs" id="db-download-json-btn" title="下载牌组 JSON 文件">下载 JSON</button>
          </div>
        </div>
      </aside>
    `;
  }

  /* ========================================================================
     5. Root Render
     ======================================================================== */
  function render() {
    const container = document.getElementById("deck-builder-root");
    if (!container) return;
    if (!ui.bound) bindEvents();
    ui.isComposing = false;

    const h = host();
    const env = h.getStorageEnv();
    const decks = h.getDecks() || [];
    const activeDeck = getActiveDeck();

    if (ui.trayMode === "edit" && !activeDeck) {
      ui.trayMode = "list";
      ui.bookTab = "collection";
    }

    const leftHtml = renderLeftTome(activeDeck, env);
    const rightHtml = ui.trayMode === "edit" && activeDeck
      ? renderDeckEditTray(activeDeck, env)
      : renderDeckShelf(decks);

    container.innerHTML = `
      <div class="hs-builder">
        ${renderUtilityBar(decks, env)}
        ${renderSaveHint(activeDeck, env)}
        <div class="hs-stage" data-mobile-pane="${ui.mobilePane === "tray" ? "tray" : "tome"}">
          ${leftHtml}
          ${rightHtml}
        </div>
        ${renderMobilePaneBar(activeDeck, decks)}
      </div>
    `;
  }

  // Shown once a deck exists, until dismissed: decks live only in this browser.
  const SAVE_HINT_KEY = "arkham_library_save_hint_dismissed_v1";
  function saveHintDismissed() {
    try {
      return root.localStorage ? root.localStorage.getItem(SAVE_HINT_KEY) === "1" : true;
    } catch {
      return true;
    }
  }
  function renderSaveHint(activeDeck, env) {
    if (!activeDeck || !env || env.mode !== "localStorage" || saveHintDismissed()) return "";
    return `
      <div class="hs-save-hint" role="note">
        <span>牌组只保存在<b>当前浏览器</b>里：清理浏览器数据、换手机电脑或换浏览器后都会看不到。记得用「复制卡组代码」或「导出 JSON」备份。</span>
        <button type="button" class="btn btn-xs" data-dismiss-save-hint="1">知道了</button>
      </div>
    `;
  }

  // Phones only (hidden by CSS above 760px): a bottom bar that switches between the card
  // book and the deck, so picking cards and checking the deck are one tap apart.
  function renderMobilePaneBar(activeDeck, decks) {
    const editing = ui.trayMode === "edit" && Boolean(activeDeck);
    const pane = ui.mobilePane === "tray" ? "tray" : "tome";
    let trayLabel = `我的套牌 (${decks.length})`;
    let trayState = "";
    if (editing) {
      const v = root.ArkhamDeckRules.validateDeckLocal(activeDeck, host().store);
      trayLabel = `我的牌组 <b>${v.stats.countedSize}/${v.stats.requiredSize}</b>${v.valid ? " ✓" : " · 待修正"}`;
      trayState = v.valid ? " is-valid" : " is-invalid";
    }
    if (!editing && !ui.heroPickerOpen && decks.length === 0) {
      return `
        <nav class="hs-mpane-bar" aria-label="开始组牌">
          <button type="button" class="hs-mpane-btn is-active" data-db-new-deck="1">＋ 新建套牌</button>
        </nav>
      `;
    }
    const btn = (key, label, extra = "") =>
      `<button type="button" data-mobile-pane-go="${key}" class="hs-mpane-btn${pane === key ? " is-active" : ""}${extra}" aria-pressed="${pane === key}">${label}</button>`;
    return `
      <nav class="hs-mpane-bar" aria-label="切换选卡与牌组">
        ${btn("tome", ui.heroPickerOpen ? "选调查员" : editing ? "选卡" : "卡牌书页")}
        ${btn("tray", trayLabel, trayState)}
      </nav>
    `;
  }

  /* ========================================================================
     6. Import / Export Modal & Clipboard Helpers
     ======================================================================== */
  function makeDeckFilename(deck) {
    const raw = (deck?.name || deck?.investigator_code || "arkham-deck").trim() || "arkham-deck";
    return `${raw.replace(/[\\/:*?"<>|]+/g, "_")}.json`;
  }

  function downloadTextFile(filename, text) {
    const content = String(text || "").endsWith("\n") ? String(text || "") : `${String(text || "")}\n`;
    if (
      typeof window !== "undefined" &&
      window.ArkhamAndroidBridge &&
      typeof window.ArkhamAndroidBridge.saveTextFile === "function"
    ) {
      window.ArkhamAndroidBridge.saveTextFile(filename, content);
      return;
    }
    const blob = new Blob([content], {
      type: "application/json;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadJsonFile(filename, dataObj) {
    downloadTextFile(filename, JSON.stringify(dataObj, null, 2));
  }

  function populateExportDeckModal(deckId) {
    const h = host();
    const decks = h.getDecks() || [];
    const target = decks.find((d) => d.id === deckId) || decks[0];
    const titleEl = document.getElementById("deck-import-title");
    const ta = document.getElementById("deck-import-textarea");
    const status = document.getElementById("deck-import-status");
    if (!target || !ta) return;
    const payload = root.ArkhamDeckStore.toClientDeckJson(target, h.store, false);
    ta.value = JSON.stringify(payload, null, 2);
    ui.exportFilename = makeDeckFilename(target);
    if (titleEl) {
      titleEl.textContent = `导出牌组 JSON · ${target.name || target.investigator_code}`;
    }
    if (status) status.textContent = "";
  }

  function openImportModal(mode, prefillText, opts) {
    const modal = document.getElementById("deck-import-modal");
    const titleEl = document.getElementById("deck-import-title");
    const tipEl = document.getElementById("deck-import-tip");
    const ta = document.getElementById("deck-import-textarea");
    const status = document.getElementById("deck-import-status");
    const confirmBtn = document.getElementById("deck-import-confirm-btn");
    const copyBtn = document.getElementById("deck-import-copy-btn");
    const downloadBtn = document.getElementById("deck-import-download-btn");
    const fileLabel = document.getElementById("deck-import-file-label");
    const exportSelect = document.getElementById("deck-export-deck-select");

    ui.modalMode = mode || "import";
    if (ui.modalMode === "export") {
      const exportTip = "符合《诡镇奇谈》客户端导入格式的 JSON，可直接复制粘贴至游戏「导入牌组」框或下载为 .json 文件";
      if (tipEl) {
        tipEl.setAttribute("data-tip", exportTip);
        tipEl.setAttribute("aria-label", exportTip);
      }
      ta.readOnly = true;
      confirmBtn.hidden = true;
      if (fileLabel) fileLabel.hidden = true;
      copyBtn.hidden = false;
      if (downloadBtn) downloadBtn.hidden = false;
      if (exportSelect && opts && opts.deckId) {
        const decks = host().getDecks() || [];
        exportSelect.innerHTML = decks
          .map(
            (d) =>
              `<option value="${escAttr(d.id)}">${esc(d.name || d.investigator_code)}${d.revision_label ? ` [${esc(d.revision_label)}]` : ""}</option>`
          )
          .join("");
        exportSelect.value = decks.some((d) => d.id === opts.deckId) ? opts.deckId : (decks[0]?.id || "");
        exportSelect.hidden = decks.length === 0;
        populateExportDeckModal(exportSelect.value);
      } else {
        if (exportSelect) exportSelect.hidden = true;
        titleEl.textContent = (opts && opts.title) || "导出牌组 JSON";
        ta.value = prefillText || "";
        ui.exportFilename = (opts && opts.filename) || "arkham-deck.json";
      }
      ui.exportKind = opts && opts.kind === "code" ? "code" : "json";
      copyBtn.textContent = ui.exportKind === "code" ? "复制" : "复制 JSON";
      if (downloadBtn) downloadBtn.textContent = ui.exportKind === "code" ? "下载 .txt" : "下载 .json";
    } else {
      const importTip = "粘贴卡组代码（AL1: 开头，可一次贴多个）、分享链接，或客户端导出的牌组 JSON；也可选择本地 .json 文件（支持多选）";
      titleEl.textContent = "导入牌组";
      if (tipEl) {
        tipEl.setAttribute("data-tip", importTip);
        tipEl.setAttribute("aria-label", importTip);
      }
      ta.readOnly = false;
      ta.value = "";
      confirmBtn.hidden = false;
      if (fileLabel) fileLabel.hidden = false;
      if (exportSelect) exportSelect.hidden = true;
      copyBtn.hidden = true;
      if (downloadBtn) downloadBtn.hidden = true;
    }
    status.textContent = "";
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    ta.focus();
  }

  function closeImportModal() {
    const modal = document.getElementById("deck-import-modal");
    if (!modal) return;
    if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function canShareLink() {
    // A link only helps when the page is public (GitHub Pages and the like),
    // not inside the desktop app or a local server.
    return typeof location !== "undefined" && location.protocol === "https:";
  }

  function deckShareLink(code) {
    return `${location.origin}${location.pathname}#deck=${code}`;
  }

  function codeFilename(deck) {
    return makeDeckFilename(deck).replace(/\.json$/i, "") + "-卡组代码.txt";
  }

  async function copyDeckCode(deck, asLink) {
    const h = host();
    let code;
    try {
      code = root.ArkhamDeckStore.toDeckCode(deck, h.store);
    } catch (err) {
      showToast(err.message || String(err));
      return;
    }
    const text = asLink ? deckShareLink(code) : code;
    const label = asLink ? "分享链接" : `卡组代码（${code.length} 字符）`;
    await copyTextSafe(text, label, {
      title: `${asLink ? "分享链接" : "卡组代码"} · ${deck.name || deck.investigator_code}`,
      filename: codeFilename(deck),
      kind: "code"
    });
  }

  function openImportWithText(text) {
    openImportModal("import");
    const ta = document.getElementById("deck-import-textarea");
    const status = document.getElementById("deck-import-status");
    if (ta) ta.value = String(text || "");
    if (status) status.textContent = "收到一副分享的牌组，点「确认导入」加入我的套牌";
  }

  async function copyTextSafe(text, label, fallbackOpts) {
    if (
      typeof window !== "undefined" &&
      window.ArkhamAndroidBridge &&
      typeof window.ArkhamAndroidBridge.copyToClipboard === "function"
    ) {
      window.ArkhamAndroidBridge.copyToClipboard(text);
      showToast(`已复制 ${label} 到剪贴板`);
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(`已复制 ${label} 到剪贴板`);
        return;
      }
    } catch {
      // Fallback to modal textarea so user can Ctrl+C even under restricted file://
    }
    openImportModal("export", text, fallbackOpts);
  }

  async function addCardToActiveDeck(code, addQty) {
    const h = host();
    const rules = root.ArkhamDeckRules;
    const deck = getActiveDeck();
    if (!deck) return;
    const card = h.store.cardByCode.get(code);
    if (!card) return;
    const zone = ui.activeZone;
    const tabooVer = deck.taboo_version || "off";
    const tabooEntry = tabooVer !== "off" ? h.store.tabooByVerCode.get(tabooVer)?.get(code) : null;
    const limit = zone === "slots" ? rules.getCardDeckLimit(card, tabooEntry) : 99;
    const cur = Number((deck[zone] || {})[code]) || 0;

    if (cur >= limit) {
      triggerAnimFlag("shake", code);
      render();
      showToast(`「${card.name || code}」已达携带上限 (${limit})`);
      return;
    }

    triggerAnimFlag("add", code);
    await mutateActiveDeck(
      (d) => {
        d[zone] = d[zone] || {};
        d[zone][code] = Math.min(limit, cur + addQty);
      },
      { resetSim: zone === "slots" }
    );
  }

  /* ========================================================================
     7. Event Bindings
     ======================================================================== */
  function bindEvents() {
    if (ui.bound) return;
    ui.bound = true;

    const rootEl = document.getElementById("deck-builder-root");
    if (!rootEl) return;

    rootEl.addEventListener("click", async (e) => {
      // Never intercept inspect links; let app.js open Card Detail Modal cleanly
      if (e.target.closest("[data-open-card]")) return;

      const h = host();
      const storeLib = root.ArkhamDeckStore;
      const rules = root.ArkhamDeckRules;
      const deck = getActiveDeck();

      const btn = e.target.closest("button");
      if (btn) {
        if (btn.dataset.mobilePaneGo) {
          ui.mobilePane = btn.dataset.mobilePaneGo === "tray" ? "tray" : "tome";
          render();
          const stage = rootEl.querySelector(".hs-stage");
          const header = document.querySelector(".site-header");
          if (stage) {
            const top = stage.getBoundingClientRect().top + window.scrollY - (header ? header.getBoundingClientRect().height : 0) - 8;
            if (window.scrollY > top) window.scrollTo({ top, behavior: "auto" });
          }
          return;
        }

        if (btn.dataset.dismissSaveHint) {
          try {
            root.localStorage.setItem(SAVE_HINT_KEY, "1");
          } catch {
            // Storage blocked: the hint simply comes back next time.
          }
          render();
          return;
        }

        if (btn.id === "db-new-btn" || btn.id === "db-welcome-create-btn" || btn.dataset.dbNewDeck) {
          openHeroPicker();
          return;
        }

        if (btn.closest("[data-close-hero-picker]")) {
          closeHeroPicker();
          return;
        }

        if (btn.dataset.heroFaction !== undefined) {
          ui.heroPickerFaction = btn.dataset.heroFaction;
          render();
          return;
        }

        if (btn.dataset.heroCycle !== undefined) {
          const cyc = btn.dataset.heroCycle;
          if (!cyc) {
            ui.heroPickerCycles = [];
          } else if (ui.heroPickerCycles.includes(cyc)) {
            ui.heroPickerCycles = ui.heroPickerCycles.filter((x) => x !== cyc);
          } else {
            ui.heroPickerCycles = [...ui.heroPickerCycles, cyc];
          }
          render();
          return;
        }

        if (btn.dataset.heroPick) {
          const code = btn.dataset.heroPick;
          ui.heroPickerSelected = code;
          ui.heroPickerFront = code;
          ui.heroPickerBack = code;
          render();
          return;
        }

        if (btn.dataset.heroFront) {
          const base = ui.heroPickerSelected;
          const par = rules.getParallelVariantFor(base, h.store);
          ui.heroPickerFront = btn.dataset.heroFront === "parallel" && par ? par.code : base;
          render();
          return;
        }

        if (btn.dataset.heroBack) {
          const base = ui.heroPickerSelected;
          const par = rules.getParallelVariantFor(base, h.store);
          ui.heroPickerBack = btn.dataset.heroBack === "parallel" && par ? par.code : base;
          render();
          return;
        }

        if (btn.id === "db-hero-confirm-btn") {
          const invCode = ui.heroPickerSelected || h.store.coreInvestigators[0]?.code || "01001";
          const invCard = h.store.cardByCode.get(invCode);
          if (!invCard) return;
          const tabooSel = document.getElementById("db-hero-taboo-select");
          const tabooVer = tabooSel ? tabooSel.value : ui.heroPickerTaboo;
          const fresh = storeLib.createNewDeck(invCard, h.store, {
            alternate_front: ui.heroPickerFront,
            alternate_back: ui.heroPickerBack,
            taboo_version: tabooVer
          });
          await addDeckAndSelect(fresh);
          showToast(`已创建「${fresh.name}」`);
          return;
        }

        if (btn.dataset.deckFront && deck) {
          const baseCode = deck.investigator_code;
          const par = rules.getParallelVariantFor(baseCode, h.store);
          const nextFront = btn.dataset.deckFront === "parallel" && par ? par.code : null;
          await mutateActiveDeck((d) => {
            d.meta = rules.parseMeta(d.meta);
            if (nextFront) d.meta.alternate_front = nextFront;
            else delete d.meta.alternate_front;
          });
          return;
        }

        if (btn.dataset.deckBack && deck) {
          const baseCode = deck.investigator_code;
          const par = rules.getParallelVariantFor(baseCode, h.store);
          const nextBack = btn.dataset.deckBack === "parallel" && par ? par.code : null;
          await mutateActiveDeck(
            (d) => {
              d.meta = rules.parseMeta(d.meta);
              if (nextBack) d.meta.alternate_back = nextBack;
              else delete d.meta.alternate_back;
            },
            { resetSim: true }
          );
          return;
        }

        if (btn.dataset.shelfClone) {
          e.stopPropagation();
          const targetId = btn.dataset.shelfClone;
          const src = (h.getDecks() || []).find((d) => d.id === targetId);
          if (!src) return;
          const cloned = JSON.parse(JSON.stringify(src));
          cloned.id = storeLib.makeId("deck");
          cloned.lineage_id = cloned.id;
          cloned.parent_deck_id = null;
          cloned.name = `${src.name} (副本)`;
          cloned.created_at = new Date().toISOString();
          cloned.updated_at = cloned.created_at;
          const decks = h.getDecks().slice();
          decks.unshift(cloned);
          await h.setDecksAndSave(decks);
          render();
          showToast("已复制套牌");
          return;
        }

        if (btn.dataset.shelfDelete) {
          e.stopPropagation();
          const targetId = btn.dataset.shelfDelete;
          const remaining = (h.getDecks() || []).filter((d) => d.id !== targetId);
          if (ui.activeDeckId === targetId) ui.activeDeckId = remaining[0]?.id || null;
          await h.setDecksAndSave(remaining);
          render();
          showToast("已删除该套牌");
          return;
        }

        if (btn.id === "db-done-btn" || btn.id === "db-exit-edit-btn") {
          ui.trayMode = "list";
          ui.bookTab = "collection";
          ui.showDeckSettings = false;
          ui.heroPickerOpen = false;
          resetPagination();
          render();
          return;
        }

        if (btn.id === "db-settings-toggle-btn") {
          ui.showDeckSettings = !ui.showDeckSettings;
          render();
          return;
        }

        if (btn.id === "db-cycle-toggle") {
          ui.cyclesOpen = !ui.cyclesOpen;
          render();
          return;
        }

        if (btn.id === "db-adv-filter-toggle") {
          ui.showAdvancedFilters = !ui.showAdvancedFilters;
          render();
          return;
        }

        if (btn.dataset.dbPreviewMode) {
          ui.previewMode = btn.dataset.dbPreviewMode === "compact" ? "compact" : "book";
          resetPagination();
          render();
          return;
        }

        if (btn.id === "db-compact-more-btn") {
          ui.compactLimit += COMPACT_STEP;
          render();
          return;
        }

        if (btn.id === "db-compact-all-btn") {
          ui.compactLimit = 99999;
          render();
          return;
        }

        if (btn.dataset.dbCycle !== undefined) {
          const cyc = btn.dataset.dbCycle;
          if (!cyc) {
            ui.cycles = [];
          } else if (ui.cycles.includes(cyc)) {
            ui.cycles = ui.cycles.filter((x) => x !== cyc);
          } else {
            ui.cycles = [...ui.cycles, cyc];
          }
          if (ui.pack) {
            const pObj = h.store.packByCode.get(ui.pack);
            if (!pObj || (ui.cycles.length > 0 && !ui.cycles.includes(pObj.cycle_code))) {
              ui.pack = "";
            }
          }
          resetPagination();
          render();
          return;
        }

        if (btn.dataset.dbSortMode) {
          ui.deckSortMode = btn.dataset.dbSortMode;
          render();
          return;
        }

        if (btn.dataset.hsCost !== undefined) {
          const val = btn.dataset.hsCost;
          ui.cost = val === "" ? "" : (ui.cost === val ? "" : val);
          ui.bookTab = "collection";
          resetPagination();
          render();
          return;
        }

        if (btn.dataset.hsXp !== undefined) {
          const val = btn.dataset.hsXp;
          ui.xp = val === "" ? "" : (ui.xp === val ? "" : val);
          ui.bookTab = "collection";
          resetPagination();
          render();
          return;
        }

        if (btn.id === "db-derive-btn" && deck) {
          const lid = deck.lineage_id || deck.id;
          const countSameLineage = h.getDecks().filter((d) => (d.lineage_id || d.id) === lid).length;
          const rev = storeLib.createUpgradeRevision(deck, `升级 v${countSameLineage}`);
          ui.shelfSelectedByLineage[lid] = rev.id;
          await addDeckAndSelect(rev, { bookTab: "upgrades" });
          showToast(`已衍生「${rev.revision_label}」`);
          return;
        }

        if (btn.id === "db-reset-specials-btn" && deck) {
          const backInv = rules.getEffectiveInvestigatorBack(deck, h.store) || h.store.cardByCode.get(deck.investigator_code);
          await mutateActiveDeck(
            (d) => {
              d.slots = d.slots || {};
              for (const code of Object.keys(d.slots)) {
                const c = h.store.cardByCode.get(code);
                const isWeak = code === "01000" || (c && (c.subtype_code === "weakness" || c.subtype_code === "basicweakness"));
                const isSig = Boolean(c && backInv && rules.isSignatureCardFor(c, backInv));
                if (isWeak || isSig) {
                  delete d.slots[code];
                }
              }
              const reqCards = backInv?.deck_requirements?.card;
              if (reqCards && typeof reqCards === "object") {
                for (const keyCode of Object.keys(reqCards)) {
                  if (h.store.cardByCode.has(keyCode)) {
                    d.slots[keyCode] = 1;
                  }
                }
              }
              const reqRandom = backInv?.deck_requirements?.random;
              if (Array.isArray(reqRandom)) {
                const bwCount = reqRandom.filter((r) => r && r.value === "basicweakness").length;
                if (bwCount > 0) d.slots["01000"] = bwCount;
              }
            },
            { resetSim: true }
          );
          showToast("已重置调查员专属与弱点牌");
          return;
        }

        if (btn.id === "db-clone-btn" && deck) {
          const cloned = JSON.parse(JSON.stringify(deck));
          cloned.id = storeLib.makeId("deck");
          cloned.lineage_id = cloned.id;
          cloned.parent_deck_id = null;
          cloned.name = `${deck.name} (副本)`;
          cloned.created_at = new Date().toISOString();
          cloned.updated_at = cloned.created_at;
          await addDeckAndSelect(cloned);
          showToast("已复制为独立新牌组");
          return;
        }

        if (btn.id === "db-delete-btn" && deck) {
          const remaining = h.getDecks().filter((d) => d.id !== deck.id);
          ui.activeDeckId = remaining[0]?.id || null;
          ui.trayMode = "list";
          ui.bookTab = "collection";
          ui.showDeckSettings = false;
          await h.setDecksAndSave(remaining);
          render();
          showToast("已删除该牌组");
          return;
        }

        if (btn.id === "db-import-btn" || btn.id === "db-welcome-import-btn") {
          openImportModal("import");
          return;
        }

        if (btn.id === "db-export-json-btn") {
          const target = getActiveDeck();
          if (!target) return;
          openImportModal("export", "", { deckId: target.id });
          return;
        }

        if (btn.id === "db-copy-code-btn") {
          const target = getActiveDeck();
          if (target) await copyDeckCode(target, false);
          return;
        }

        if ((btn.id === "db-tray-code-btn" || btn.id === "db-share-link-btn") && deck) {
          await copyDeckCode(deck, btn.id === "db-share-link-btn");
          return;
        }

        if (btn.id === "db-copy-json-btn" && deck) {
          const payload = storeLib.toClientDeckJson(deck, h.store, false);
          await copyTextSafe(JSON.stringify(payload, null, 2), "单副牌组 JSON", {
            deckId: deck.id,
            filename: makeDeckFilename(deck)
          });
          return;
        }

        if (btn.id === "db-download-json-btn" && deck) {
          const payload = storeLib.toClientDeckJson(deck, h.store, false);
          downloadJsonFile(makeDeckFilename(deck), payload);
          showToast("已下载单副牌组 JSON");
          return;
        }

        if (btn.id === "db-export-all-btn") {
          const payload = storeLib.toMultiDeckBackupJson(h.getDecks(), h.store);
          downloadJsonFile(`arkham-decks-backup-${new Date().toISOString().slice(0, 10)}.json`, payload);
          showToast(`已导出 ${payload.length} 副牌组备份`);
          return;
        }

        if (btn.dataset.dbZone) {
          ui.activeZone = btn.dataset.dbZone;
          render();
          return;
        }

        if (btn.dataset.dbRtab) {
          const tab = btn.dataset.dbRtab;
          if (tab !== "collection" && (ui.trayMode !== "edit" || !deck)) return;
          ui.bookTab = tab;
          ui.heroPickerOpen = false;
          render();
          return;
        }

        if (btn.id === "db-engine-validate-btn" && deck) {
          ui.engineBusy = true;
          ui.engineCheck = null;
          render();
          try {
            ui.engineCheck = await storeLib.validateWithEngine(deck, h.store);
          } catch (err) {
            ui.engineCheck = { ok: false, error: err.message || String(err) };
          } finally {
            ui.engineBusy = false;
            render();
          }
          return;
        }

        if (btn.id === "db-engine-upgrade-btn" && deck) {
          const decks = h.getDecks() || [];
          const base = decks.find((d) => d.id === ui.compareDeckId);
          if (!base) return;
          try {
            ui.engineUpgradeCheck = await storeLib.compareUpgradeWithEngine(base, deck, h.store);
          } catch (err) {
            ui.engineUpgradeCheck = { ok: false, error: err.message || String(err) };
          }
          render();
          return;
        }

        if (btn.dataset.toggleCust) {
          const code = btn.dataset.toggleCust;
          if (ui.expandedCust.has(code)) ui.expandedCust.delete(code);
          else ui.expandedCust.add(code);
          render();
          return;
        }

        if (btn.dataset.qtyDelta && deck) {
          const code = btn.dataset.cardCode;
          const delta = Number(btn.dataset.qtyDelta);
          const zone = ui.activeZone;
          await mutateActiveDeck(
            (d) => {
              d[zone] = d[zone] || {};
              const next = Math.max(0, (Number(d[zone][code]) || 0) + delta);
              if (next === 0) delete d[zone][code];
              else d[zone][code] = next;
            },
            { resetSim: zone === "slots" }
          );
          return;
        }

        if (btn.dataset.moveZone && deck) {
          const code = btn.dataset.moveZone;
          const fromZone = ui.activeZone;
          const toZone = fromZone === "slots" ? "sideSlots" : "slots";
          await mutateActiveDeck(
            (d) => {
              d[fromZone] = d[fromZone] || {};
              d[toZone] = d[toZone] || {};
              const cur = Number(d[fromZone][code]) || 0;
              if (cur <= 1) delete d[fromZone][code];
              else d[fromZone][code] = cur - 1;
              d[toZone][code] = (Number(d[toZone][code]) || 0) + 1;
            },
            { resetSim: true }
          );
          return;
        }

        if (btn.dataset.dbAddSide && deck) {
          e.stopPropagation();
          const code = btn.dataset.dbAddSide;
          await mutateActiveDeck((d) => {
            d.sideSlots = d.sideSlots || {};
            d.sideSlots[code] = (Number(d.sideSlots[code]) || 0) + 1;
          });
          showToast("已加入 1 张至备选区");
          return;
        }

        if (btn.dataset.dbFaction !== undefined) {
          ui.faction = btn.dataset.dbFaction;
          resetPagination();
          render();
          return;
        }

        if (btn.dataset.dbPage) {
          ui.page = Number(btn.dataset.dbPage);
          render();
          return;
        }

        if (btn.id === "db-trait-add-btn") {
          const inp = document.getElementById("db-trait-input");
          const val = root.ArkhamFilters.normalizeTraitToken(inp ? inp.value : "");
          if (val && !ui.traitsInclude.includes(val) && !ui.traitsExclude.includes(val)) {
            ui.traitsInclude.push(val);
            resetPagination();
            render();
          }
          return;
        }

        if (btn.id === "db-trait-mode-btn") {
          ui.traitsMode = ui.traitsMode === "AND" ? "OR" : "AND";
          resetPagination();
          render();
          return;
        }

        if (btn.dataset.dbTraitToggle) {
          const t = btn.dataset.dbTraitToggle;
          if (ui.traitsInclude.includes(t)) {
            ui.traitsInclude = ui.traitsInclude.filter((x) => x !== t);
            ui.traitsExclude.push(t);
          } else {
            ui.traitsExclude = ui.traitsExclude.filter((x) => x !== t);
            ui.traitsInclude.push(t);
          }
          resetPagination();
          render();
          return;
        }

        if (btn.dataset.dbTraitRemove) {
          const t = btn.dataset.dbTraitRemove;
          ui.traitsInclude = ui.traitsInclude.filter((x) => x !== t);
          ui.traitsExclude = ui.traitsExclude.filter((x) => x !== t);
          resetPagination();
          render();
          return;
        }

        if (btn.id === "db-picker-reset") {
          ui.search = "";
          ui.faction = "";
          ui.cycles = [];
          ui.hideReturn = false;
          ui.pack = "";
          ui.type = "";
          ui.xp = "";
          ui.slot = "";
          ui.cost = "";
          ui.keyword = "";
          ui.traitsInclude = [];
          ui.traitsExclude = [];
          ui.traitsMode = "AND";
          ui.icons = { willpower: 0, intellect: 0, combat: 0, agility: 0, wild: 0, total: 0, wildCountsAsSkill: false };
          ui.sort = "code_asc";
          resetPagination();
          render();
          return;
        }

        if (btn.id === "db-sim-deal-btn" && deck) {
          ui.simState = rules.simulateOpeningHand(deck, h.store);
          ui.simMarked.clear();
          render();
          return;
        }

        if (btn.dataset.simIdx !== undefined) {
          const idx = Number(btn.dataset.simIdx);
          if (ui.simMarked.has(idx)) ui.simMarked.delete(idx);
          else ui.simMarked.add(idx);
          render();
          return;
        }

        if (btn.id === "db-sim-mulligan-btn" && ui.simState) {
          ui.simState = rules.applyMulligan(ui.simState, Array.from(ui.simMarked));
          ui.simMarked.clear();
          render();
          return;
        }

        if (btn.dataset.dbSwitchRev) {
          ui.activeDeckId = btn.dataset.dbSwitchRev;
          ui.engineCheck = null;
          ui.engineUpgradeCheck = null;
          ui.simState = null;
          ui.simMarked.clear();
          render();
          return;
        }
      }

      // Ignore revision dropdown clicks so user can switch upgrade revision inside shelf banner
      if (e.target.closest(".hs-shelf-rev-select")) return;

      // Click on a Saved Deck Banner in Shelf -> open Edit mode
      const bannerEl = e.target.closest(".hs-deck-banner[data-open-deck]");
      if (bannerEl) {
        const lid = bannerEl.querySelector("[data-lineage-rev-select]")?.dataset.lineageRevSelect;
        if (lid) ui.shelfSelectedByLineage[lid] = bannerEl.dataset.openDeck;
        ui.activeDeckId = bannerEl.dataset.openDeck;
        ui.trayMode = "edit";
        ui.bookTab = "collection";
        ui.heroPickerOpen = false;
        ui.engineCheck = null;
        ui.engineUpgradeCheck = null;
        ui.simState = null;
        ui.simMarked.clear();
        resetPagination();
        render();
        return;
      }

      // Click on a Card in the Collection Spread / Compact Grid
      const bookCardEl = e.target.closest(".hs-book-card[data-hs-card]");
      if (bookCardEl) {
        const code = bookCardEl.dataset.hsCard;
        if (ui.trayMode === "edit" && deck) {
          await addCardToActiveDeck(code, 1);
        } else {
          h.openCardModal(code);
        }
      }
    });

    // Double-click investigator in Hero Picker to start immediately with chosen front/back/taboo
    rootEl.addEventListener("dblclick", async (e) => {
      const pickBtn = e.target.closest("[data-hero-pick]");
      if (!pickBtn) return;
      const code = pickBtn.dataset.heroPick;
      const h = host();
      const invCard = h.store.cardByCode.get(code);
      if (!invCard) return;
      const tabooSel = document.getElementById("db-hero-taboo-select");
      const fresh = root.ArkhamDeckStore.createNewDeck(invCard, h.store, {
        alternate_front: ui.heroPickerSelected === code ? ui.heroPickerFront : code,
        alternate_back: ui.heroPickerSelected === code ? ui.heroPickerBack : code,
        taboo_version: tabooSel ? tabooSel.value : ui.heroPickerTaboo
      });
      await addDeckAndSelect(fresh);
      showToast(`已创建「${fresh.name}」`);
    });

    // Right-click book card or deck tile -> inspect Card Detail Modal
    rootEl.addEventListener("contextmenu", (e) => {
      const target = e.target.closest("[data-hs-card], [data-hs-tile]");
      if (!target) return;
      const code = target.dataset.hsCard || target.dataset.hsTile;
      if (code) {
        e.preventDefault();
        host().openCardModal(code);
      }
    });

    rootEl.addEventListener("change", async (e) => {
      const h = host();
      const rules = root.ArkhamDeckRules;
      const deck = getActiveDeck();
      const t = e.target;

      if (t.matches(".hs-shelf-rev-select[data-lineage-rev-select]")) {
        ui.shelfSelectedByLineage[t.dataset.lineageRevSelect] = t.value;
        render();
        return;
      }

      if (t.id === "db-hero-taboo-select") {
        ui.heroPickerTaboo = t.value;
        return;
      }

      if (t.id === "db-browse-taboo-select") {
        ui.browseTaboo = t.value;
        resetPagination();
        render();
        return;
      }

      if (t.id === "db-inv-select" && deck) {
        const newInvCode = t.value;
        const newInv = h.store.cardByCode.get(newInvCode);
        if (!newInv) return;
        await mutateActiveDeck(
          (d) => {
            d.investigator_code = newInvCode;
            d.meta = rules.parseMeta(d.meta);
            delete d.meta.alternate_front;
            delete d.meta.alternate_back;
            for (const spec of rules.getInvestigatorSelectionSpecs(newInv)) {
              if (!d.meta[spec.key]) d.meta[spec.key] = spec.defaultValue;
            }
          },
          { resetSim: true }
        );
        return;
      }

      if (t.id === "db-deck-name" && deck) {
        await mutateActiveDeck((d) => {
          d.name = t.value.trim() || d.name;
        });
        return;
      }

      if (t.id === "db-revision-label" && deck) {
        await mutateActiveDeck((d) => {
          d.revision_label = t.value.trim();
        });
        return;
      }

      if (t.id === "db-pool-preset" && deck) {
        const val = t.value;
        ui.showPackCustom = val === "custom";
        await mutateActiveDeck((d) => {
          d.meta = rules.parseMeta(d.meta);
          if (val === "all") {
            delete d.meta.card_pool;
          } else if (val === "phase1") {
            d.meta.card_pool = rules.PACK_PRESETS.phase1.packs.join(",");
          } else if (val === "core_only") {
            d.meta.card_pool = rules.PACK_PRESETS.core_only.packs.join(",");
          } else {
            if (!d.meta.card_pool) {
              d.meta.card_pool = rules.PACK_PRESETS.phase1.packs.join(",");
            }
          }
        });
        return;
      }

      if (t.classList.contains("db-pool-pack-chk") && deck) {
        const allChecks = Array.from(rootEl.querySelectorAll(".db-pool-pack-chk"));
        const selected = allChecks.filter((c) => c.checked).map((c) => c.value);
        await mutateActiveDeck((d) => {
          d.meta = rules.parseMeta(d.meta);
          d.meta.card_pool = selected.join(",");
        });
        return;
      }

      if (t.id === "db-taboo-select" && deck) {
        const ver = t.value;
        await mutateActiveDeck((d) => {
          d.taboo_version = ver;
          const found = ver !== "off" ? h.store.tabooVersions.find((v) => String(v.name) === String(ver)) : null;
          d.taboo_id = found ? found.id : null;
        });
        return;
      }

      if (t.classList.contains("db-meta-select") && deck) {
        const mKey = t.dataset.metaKey;
        const val = t.value;
        await mutateActiveDeck((d) => {
          d.meta = rules.parseMeta(d.meta);
          d.meta[mKey] = val;
        });
        return;
      }

      if (t.classList.contains("db-cust-box") && deck) {
        const code = t.dataset.custCode;
        const idx = Number(t.dataset.custIdx);
        const boxNum = Number(t.dataset.custBox);
        await mutateActiveDeck((d) => {
          d.meta = rules.parseMeta(d.meta);
          const map = rules.parseCustomizationMeta(d.meta, code);
          const cur = Number(map[idx]) || 0;
          const next = t.checked ? Math.max(cur, boxNum) : Math.min(cur, boxNum - 1);
          if (next <= 0) delete map[idx];
          else map[idx] = next;
          const encoded = rules.encodeCustomizationMap(map);
          if (encoded) d.meta[`cus_${code}`] = encoded;
          else delete d.meta[`cus_${code}`];
        });
        return;
      }

      if (t.id === "db-only-legal") {
        ui.onlyLegal = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-enforce-pool") {
        ui.enforcePool = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-only-latest") {
        ui.onlyLatest = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-hide-curse") {
        ui.hideCurse = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-hide-exclusive") {
        ui.hideExclusive = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-hide-return") {
        ui.hideReturn = t.checked;
        if (ui.hideReturn && ui.pack) {
          const pObj = h.store.packByCode.get(ui.pack);
          if (pObj && pObj._isReturn) ui.pack = "";
        }
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-pack") {
        ui.pack = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-type") {
        ui.type = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-xp") {
        ui.xp = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-slot") {
        ui.slot = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-cost") {
        ui.cost = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-kw") {
        ui.keyword = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-filter-sort") {
        ui.sort = t.value;
        resetPagination();
        render();
        return;
      }
      if (t.dataset.dbIcon) {
        ui.icons[t.dataset.dbIcon] = Number(t.value) || 0;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-wild-counts-skill") {
        ui.icons.wildCountsAsSkill = t.checked;
        resetPagination();
        render();
        return;
      }
      if (t.id === "db-prob-mode") {
        ui.probMode = t.value;
        ui.probValue = t.value === "slot" ? "hand" : "";
        render();
        return;
      }
      if (t.id === "db-prob-value") {
        ui.probValue = t.value;
        render();
        return;
      }
      if (t.id === "db-diag-rounds") {
        ui.diagRefRounds = Number(t.value) || 12;
        render();
        return;
      }
      if (t.id === "db-compare-select") {
        ui.compareDeckId = t.value;
        ui.engineUpgradeCheck = null;
        render();
      }
    });

    function applyPickerSearch(val) {
      if (val === ui.search) return;
      ui.search = val;
      resetPagination();
      updateCollectionResults();
    }

    function applyHeroSearch(val) {
      if (val === ui.heroPickerSearch) return;
      ui.heroPickerSearch = val;
      updateHeroResults();
    }

    rootEl.addEventListener("compositionstart", (e) => {
      if (e.target.id === "db-picker-search" || e.target.id === "db-hero-search") {
        ui.isComposing = true;
      }
    });

    rootEl.addEventListener("compositionend", (e) => {
      if (e.target.id === "db-picker-search") {
        ui.isComposing = false;
        applyPickerSearch(e.target.value);
        return;
      }
      if (e.target.id === "db-hero-search") {
        ui.isComposing = false;
        applyHeroSearch(e.target.value);
      }
    });

    rootEl.addEventListener("focusout", (e) => {
      if (e.target.id === "db-picker-search" || e.target.id === "db-hero-search") {
        ui.isComposing = false;
      }
    });

    rootEl.addEventListener("input", (e) => {
      if (e.target.id === "db-picker-search") {
        if (e.isComposing || ui.isComposing) return;
        applyPickerSearch(e.target.value);
        return;
      }
      if (e.target.id === "db-hero-search") {
        if (e.isComposing || ui.isComposing) return;
        applyHeroSearch(e.target.value);
      }
    });

    rootEl.addEventListener("search", (e) => {
      if (e.target.id === "db-picker-search") {
        ui.isComposing = false;
        applyPickerSearch(e.target.value);
        return;
      }
      if (e.target.id === "db-hero-search") {
        ui.isComposing = false;
        applyHeroSearch(e.target.value);
      }
    });

    rootEl.addEventListener("keydown", (e) => {
      if (e.target.id === "db-trait-input" && e.key === "Enter") {
        e.preventDefault();
        document.getElementById("db-trait-add-btn")?.click();
        return;
      }
      if ((e.key === "Enter" || e.key === " ") && (e.target.matches(".hs-book-card[data-hs-card]") || e.target.matches(".hs-deck-banner[data-open-deck]"))) {
        e.preventDefault();
        e.target.click();
      }
    });

    // Global ArrowLeft / ArrowRight page turning inside Collection Book (only in "book" mode)
    document.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const view = document.getElementById("view-decks");
      if (!view || view.hidden || ui.heroPickerOpen || ui.bookTab !== "collection" || ui.previewMode !== "book") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const modalOpen =
        !document.getElementById("card-modal")?.hidden ||
        !document.getElementById("deck-import-modal")?.hidden ||
        !document.getElementById("art-lightbox")?.hidden ||
        !document.getElementById("kw-drawer")?.hidden;
      if (modalOpen) return;

      const sel = e.key === "ArrowLeft" ? ".hs-page-arrow.is-prev" : ".hs-page-arrow.is-next";
      const arrowBtn = rootEl.querySelector(sel);
      if (arrowBtn && !arrowBtn.disabled) {
        e.preventDefault();
        arrowBtn.click();
      }
    });

    // Import/Export modal listeners
    const importModal = document.getElementById("deck-import-modal");
    if (importModal) {
      importModal.addEventListener("click", async (e) => {
        if (e.target.closest("[data-close-deck-modal]")) {
          closeImportModal();
          return;
        }
        if (e.target.id === "deck-import-copy-btn") {
          const ta = document.getElementById("deck-import-textarea");
          const status = document.getElementById("deck-import-status");
          if (ta) {
            ta.select();
            ta.setSelectionRange(0, ta.value.length);
            let copied = false;
            if (
              typeof window !== "undefined" &&
              window.ArkhamAndroidBridge &&
              typeof window.ArkhamAndroidBridge.copyToClipboard === "function"
            ) {
              window.ArkhamAndroidBridge.copyToClipboard(ta.value);
              copied = true;
            }
            if (!copied) {
              try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  await navigator.clipboard.writeText(ta.value);
                  copied = true;
                }
              } catch {
                copied = false;
              }
            }
            if (!copied && typeof document.execCommand === "function") {
              try {
                copied = document.execCommand("copy");
              } catch {
                copied = false;
              }
            }
            const isCode = ui.exportKind === "code";
            if (status) {
              status.textContent = copied
                ? isCode
                  ? "已复制到剪贴板，对方粘贴到「导入」即可"
                  : "已复制 JSON 到剪贴板（可直接粘贴到游戏客户端导入）"
                : "已全选，请按 Ctrl+C 复制";
            }
            showToast(
              copied
                ? isCode
                  ? "已复制卡组代码到剪贴板"
                  : "已复制单副牌组 JSON 到剪贴板"
                : "已全选文本，请按 Ctrl+C 复制"
            );
          }
          return;
        }
        if (e.target.id === "deck-import-download-btn") {
          const ta = document.getElementById("deck-import-textarea");
          const status = document.getElementById("deck-import-status");
          const filename = ui.exportFilename || "arkham-deck.json";
          if (ta) {
            downloadTextFile(filename, ta.value);
            if (status) status.textContent = `已下载 ${filename}`;
            showToast(`已下载 ${filename}`);
          }
          return;
        }
        if (e.target.id === "deck-import-confirm-btn") {
          const ta = document.getElementById("deck-import-textarea");
          const status = document.getElementById("deck-import-status");
          try {
            const h = host();
            const res = root.ArkhamDeckStore.parseImportedDecks(ta ? ta.value : "", h.store);
            const decks = h.getDecks().slice();
            const existingIds = new Set(decks.map((d) => d.id));
            let importedCount = 0;
            let firstNewId = null;
            for (const d of res.decks) {
              if (existingIds.has(d.id)) {
                d.id = root.ArkhamDeckStore.makeId("deck");
                d.lineage_id = d.id;
              }
              existingIds.add(d.id);
              decks.unshift(d);
              if (!firstNewId) firstNewId = d.id;
              importedCount += 1;
            }
            ui.activeDeckId = firstNewId || ui.activeDeckId;
            ui.trayMode = "edit";
            ui.bookTab = "collection";
            ui.heroPickerOpen = false;
            resetPagination();
            await h.setDecksAndSave(decks);
            closeImportModal();
            render();
            showToast(`成功导入 ${importedCount} 副牌组${res.warnings.length ? `（${res.warnings[0]}）` : ""}`);
          } catch (err) {
            if (status) status.textContent = err.message || String(err);
          }
        }
      });

      const exportDeckSel = document.getElementById("deck-export-deck-select");
      if (exportDeckSel) {
        exportDeckSel.addEventListener("change", () => {
          populateExportDeckModal(exportDeckSel.value);
        });
      }

      const fileInp = document.getElementById("deck-import-file-input");
      if (fileInp) {
        fileInp.addEventListener("change", async () => {
          const files = Array.from(fileInp.files || []);
          if (!files.length) return;
          const status = document.getElementById("deck-import-status");
          try {
            const h = host();
            const merged = [];
            for (const f of files) {
              const txt = await f.text();
              const res = root.ArkhamDeckStore.parseImportedDecks(txt, h.store);
              merged.push(...res.decks);
            }
            const decks = h.getDecks().slice();
            const existingIds = new Set(decks.map((d) => d.id));
            let firstId = null;
            for (const d of merged) {
              if (existingIds.has(d.id)) {
                d.id = root.ArkhamDeckStore.makeId("deck");
                d.lineage_id = d.id;
              }
              existingIds.add(d.id);
              decks.unshift(d);
              if (!firstId) firstId = d.id;
            }
            ui.activeDeckId = firstId || ui.activeDeckId;
            ui.trayMode = "edit";
            ui.bookTab = "collection";
            ui.heroPickerOpen = false;
            resetPagination();
            await h.setDecksAndSave(decks);
            fileInp.value = "";
            closeImportModal();
            render();
            showToast(`从 ${files.length} 个文件导入 ${merged.length} 副牌组`);
          } catch (err) {
            if (status) status.textContent = err.message || String(err);
          }
        });
      }
    }
  }

  function getActiveTabooVersion() {
    const activeDeck = ui.trayMode === "edit" ? getActiveDeck() : null;
    return activeDeck ? (activeDeck.taboo_version || "off") : (ui.browseTaboo || "off");
  }

  const api = {
    render,
    openWithInvestigator,
    getActiveDeck,
    getActiveTabooVersion,
    closeHeroPicker,
    openImportWithText
  };

  root.ArkhamDeckBuilder = api;
})(typeof window !== "undefined" ? window : globalThis);

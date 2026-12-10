/* ==========================================================================
   Arkham Library — Personal Deck Repository, Import/Export & Usage Rate
   Dual persistence:
     - HTTP server mode (server.ts or tools/serve.py) -> /api/decks (data/user_decks.json)
     - file:// offline mode -> localStorage ("arkham_library_user_decks_v1")
   Compatible with classic <script> (file://) and CommonJS (Node tests).
   ========================================================================== */
(function (root) {
  "use strict";

  const STORAGE_KEY = "arkham_library_user_decks_v1";

  function makeId(prefix) {
    const rnd = Math.random().toString(36).slice(2, 10);
    const ts = Date.now().toString(36);
    return `${prefix}_${ts}_${rnd}`;
  }

  function cleanSlots(raw) {
    const out = {};
    if (raw && typeof raw === "object") {
      for (const [code, val] of Object.entries(raw)) {
        const qty = Math.floor(Number(val) || 0);
        if (code && qty > 0) out[String(code)] = qty;
      }
    }
    return out;
  }

  function getRules() {
    if (root.ArkhamDeckRules) return root.ArkhamDeckRules;
    if (typeof require === "function") return require("./deck_rules.js");
    throw new Error("ArkhamDeckRules must be loaded before ArkhamDeckStore");
  }

  function normalizeDeckRecord(raw, store, fallbackKey) {
    const rules = getRules();
    const src = raw && typeof raw === "object" ? raw : {};
    const libMeta = src.arkham_library && typeof src.arkham_library === "object" ? src.arkham_library : {};
    const metaObj = rules.parseMeta(src.meta);
    const invCode = String(src.investigator_code || "").trim();
    const invCard = store?.cardByCode?.get(invCode);

    let tabooVersion = src.taboo_version || libMeta.taboo_version || "off";
    let tabooId = src.taboo_id != null && src.taboo_id !== "" ? Number(src.taboo_id) : null;

    if (tabooId != null && store?.tabooVersions) {
      const found = store.tabooVersions.find((v) => Number(v.id) === tabooId);
      if (found) tabooVersion = found.name;
    } else if (tabooVersion && tabooVersion !== "off" && store?.tabooVersions) {
      const found = store.tabooVersions.find((v) => String(v.name) === String(tabooVersion));
      if (found) tabooId = found.id;
    }

    const nowIso = new Date().toISOString();
    const id = String(src.id || libMeta.id || makeId("deck"));
    const lineageId = String(src.lineage_id || libMeta.lineage_id || id);
    const fallbackName = invCard
      ? `${invCard.name || invCard.real_name} · 构筑`
      : fallbackKey || `牌组 ${id}`;

    return {
      id,
      lineage_id: lineageId,
      parent_deck_id: src.parent_deck_id || libMeta.parent_deck_id || null,
      revision_label: String(src.revision_label || libMeta.revision_label || "初始版本"),
      name: String(src.name || fallbackName).trim() || fallbackName,
      investigator_code: invCode,
      slots: cleanSlots(src.slots),
      sideSlots: cleanSlots(src.sideSlots),
      ignoreDeckLimitSlots: cleanSlots(src.ignoreDeckLimitSlots),
      taboo_id: tabooId,
      taboo_version: tabooVersion || "off",
      xp_spent: Number(src.xp_spent) || 0,
      xp_adjustment: Number(src.xp_adjustment) || 0,
      meta: metaObj,
      notes: String(src.notes || libMeta.notes || ""),
      created_at: String(src.created_at || src.date_creation || nowIso),
      updated_at: String(src.updated_at || src.date_update || nowIso)
    };
  }

  function createNewDeck(invCard, store, options) {
    const rules = getRules();
    const opts = options || {};
    const nowIso = new Date().toISOString();
    const id = makeId("deck");
    const lineageId = opts.lineage_id || id;
    const poolPreset = opts.card_pool || "";
    const meta = {};
    if (poolPreset) meta.card_pool = poolPreset;
    if (opts.alternate_front && opts.alternate_front !== invCard?.code) {
      meta.alternate_front = opts.alternate_front;
    }
    if (opts.alternate_back && opts.alternate_back !== invCard?.code) {
      meta.alternate_back = opts.alternate_back;
    }

    const backCard = (meta.alternate_back && store?.cardByCode?.get(meta.alternate_back)) || invCard;

    for (const spec of rules.getInvestigatorSelectionSpecs(backCard)) {
      meta[spec.key] = spec.defaultValue;
    }

    const slots = {};
    const reqCards = backCard?.deck_requirements?.card;
    if (reqCards && typeof reqCards === "object") {
      for (const keyCode of Object.keys(reqCards)) {
        if (store?.cardByCode?.has(keyCode)) {
          slots[keyCode] = 1;
        }
      }
    }
    const reqRandom = backCard?.deck_requirements?.random;
    if (Array.isArray(reqRandom) && reqRandom.some((r) => r && r.value === "basicweakness")) {
      slots["01000"] = 1;
    }

    let tabooVersion = opts.taboo_version || "off";
    let tabooId = null;
    if (tabooVersion !== "off" && store?.tabooVersions) {
      const found = store.tabooVersions.find((v) => String(v.name) === String(tabooVersion));
      if (found) tabooId = found.id;
      else tabooVersion = "off";
    }

    return {
      id,
      lineage_id: lineageId,
      parent_deck_id: null,
      revision_label: opts.revision_label || "0 XP 初始",
      name: opts.name || `${invCard?.name || invCard?.real_name || "新调查员"} · 构筑`,
      investigator_code: invCard ? invCard.code : "",
      slots,
      sideSlots: {},
      ignoreDeckLimitSlots: {},
      taboo_id: tabooId,
      taboo_version: tabooVersion,
      xp_spent: 0,
      xp_adjustment: 0,
      meta,
      notes: "",
      created_at: nowIso,
      updated_at: nowIso
    };
  }

  function createUpgradeRevision(prevDeck, revisionLabel) {
    const nowIso = new Date().toISOString();
    const id = makeId("deck");
    return {
      id,
      lineage_id: prevDeck.lineage_id || prevDeck.id,
      parent_deck_id: prevDeck.id,
      revision_label: revisionLabel || "升级版本",
      name: `${prevDeck.name.replace(/\s*\[[^\]]+\]\s*$/, "")} [${revisionLabel || "升级版"}]`,
      investigator_code: prevDeck.investigator_code,
      slots: { ...(prevDeck.slots || {}) },
      sideSlots: { ...(prevDeck.sideSlots || {}) },
      ignoreDeckLimitSlots: { ...(prevDeck.ignoreDeckLimitSlots || {}) },
      taboo_id: prevDeck.taboo_id ?? null,
      taboo_version: prevDeck.taboo_version || "off",
      xp_spent: Number(prevDeck.xp_spent) || 0,
      xp_adjustment: Number(prevDeck.xp_adjustment) || 0,
      meta: { ...(prevDeck.meta || {}) },
      notes: prevDeck.notes || "",
      created_at: nowIso,
      updated_at: nowIso
    };
  }

  function toClientDeckJson(deck, store, includeLibraryMeta) {
    const rules = getRules();
    const invCard = store?.cardByCode?.get(deck.investigator_code);
    const metaObj = rules.parseMeta(deck.meta);

    let tabooId = deck.taboo_id;
    if ((tabooId == null || tabooId === "") && deck.taboo_version && deck.taboo_version !== "off" && store?.tabooVersions) {
      const found = store.tabooVersions.find((v) => String(v.name) === String(deck.taboo_version));
      if (found) tabooId = found.id;
    }

    const out = {
      name: deck.name,
      investigator_code: deck.investigator_code,
      investigator_name: invCard ? (invCard.name || invCard.real_name) : undefined,
      slots: cleanSlots(deck.slots)
    };

    const side = cleanSlots(deck.sideSlots);
    if (Object.keys(side).length > 0) out.sideSlots = side;
    else out.sideSlots = {};

    const ign = cleanSlots(deck.ignoreDeckLimitSlots);
    if (Object.keys(ign).length > 0) out.ignoreDeckLimitSlots = ign;

    if (tabooId != null && tabooId !== "") out.taboo_id = Number(tabooId);
    if (deck.xp_spent) out.xp_spent = Number(deck.xp_spent);
    if (deck.xp_adjustment) out.xp_adjustment = Number(deck.xp_adjustment);

    const cleanedMeta = {};
    for (const [k, v] of Object.entries(metaObj)) {
      if (v !== undefined && v !== null && v !== "") cleanedMeta[k] = v;
    }
    if (Object.keys(cleanedMeta).length > 0) {
      out.meta = JSON.stringify(cleanedMeta);
    }

    if (includeLibraryMeta) {
      out.arkham_library = {
        id: deck.id,
        lineage_id: deck.lineage_id,
        parent_deck_id: deck.parent_deck_id,
        revision_label: deck.revision_label,
        taboo_version: deck.taboo_version,
        notes: deck.notes
      };
    }

    return out;
  }

  function toMultiDeckBackupJson(decks, store) {
    return (decks || []).map((d) => toClientDeckJson(d, store, true));
  }

  function looksLikeDeckObj(obj) {
    return Boolean(
      obj &&
        typeof obj === "object" &&
        !Array.isArray(obj) &&
        typeof obj.investigator_code === "string" &&
        obj.slots &&
        typeof obj.slots === "object"
    );
  }

  function parseImportedDecks(rawInput, store) {
    let parsed = rawInput;
    if (typeof rawInput === "string") {
      const txt = rawInput.trim().replace(/^\uFEFF/, "");
      if (!txt) throw new Error("输入内容为空");
      parsed = JSON.parse(txt);
    }

    const candidates = [];

    const collect = (node, keyHint) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach((item, idx) => collect(item, `${keyHint || "deck"}-${idx + 1}`));
        return;
      }
      if (looksLikeDeckObj(node)) {
        candidates.push({ raw: node, hint: keyHint });
        return;
      }
      if (Array.isArray(node.decks)) {
        collect(node.decks, keyHint);
        return;
      }
      if (node.data && typeof node.data === "object") {
        if (Array.isArray(node.data.decks) || (node.data.decks && typeof node.data.decks === "object")) {
          collect(node.data.decks, keyHint);
          return;
        }
        if (Array.isArray(node.data.localDecks) || (node.data.localDecks && typeof node.data.localDecks === "object")) {
          collect(node.data.localDecks, keyHint);
          return;
        }
      }
      // Keyed map like client decks.json: { "tutorial-01001": { investigator_code, slots }, ... }
      for (const [k, v] of Object.entries(node)) {
        if (looksLikeDeckObj(v)) {
          candidates.push({ raw: v, hint: k });
        }
      }
    };

    collect(parsed, "");
    if (!candidates.length) {
      throw new Error("未能识别出有效的牌组 JSON（缺少 investigator_code 或 slots）");
    }

    const validDecks = [];
    const warnings = [];
    for (const { raw, hint } of candidates) {
      const norm = normalizeDeckRecord(raw, store, hint);
      if (store?.cardByCode && !store.cardByCode.has(norm.investigator_code)) {
        warnings.push(`跳过未知调查员 ${norm.investigator_code} 的牌组「${norm.name}」`);
        continue;
      }
      validDecks.push(norm);
    }

    if (!validDecks.length) {
      throw new Error(warnings[0] || "导入的牌组中没有本地图鉴支持的调查员");
    }
    return { decks: validDecks, warnings };
  }

  function computeCardUsageStats(decks, store) {
    const rules = getRules();
    const list = Array.isArray(decks) ? decks : [];

    // Deduplicate upgrade chains: keep the latest revision per lineage_id
    const lineageMap = new Map();
    for (const d of list) {
      if (!d || !d.investigator_code) continue;
      const lid = d.lineage_id || d.id;
      const prev = lineageMap.get(lid);
      if (!prev || String(d.updated_at || "").localeCompare(String(prev.updated_at || "")) >= 0) {
        lineageMap.set(lid, d);
      }
    }

    const canonicalDecks = Array.from(lineageMap.values());
    const totalLineages = canonicalDecks.length;
    const byInvestigator = {};
    const cardUsedCounts = new Map();
    const cardTotalCopies = new Map();
    const cardInvBreakdown = new Map();

    for (const deck of canonicalDecks) {
      const invCode = deck.investigator_code;
      if (!byInvestigator[invCode]) {
        byInvestigator[invCode] = { lineages: 0, cards: {} };
      }
      byInvestigator[invCode].lineages += 1;

      for (const [code, rawQty] of Object.entries(deck.slots || {})) {
        const qty = Math.floor(Number(rawQty) || 0);
        if (qty <= 0 || code === "01000") continue;

        cardUsedCounts.set(code, (cardUsedCounts.get(code) || 0) + 1);
        cardTotalCopies.set(code, (cardTotalCopies.get(code) || 0) + qty);

        const invEntry = byInvestigator[invCode].cards[code] || { deckCount: 0, totalCopies: 0 };
        invEntry.deckCount += 1;
        invEntry.totalCopies += qty;
        byInvestigator[invCode].cards[code] = invEntry;

        if (!cardInvBreakdown.has(code)) cardInvBreakdown.set(code, new Map());
        const bMap = cardInvBreakdown.get(code);
        bMap.set(invCode, (bMap.get(invCode) || 0) + 1);
      }
    }

    for (const invBucket of Object.values(byInvestigator)) {
      const n = invBucket.lineages || 1;
      for (const cStat of Object.values(invBucket.cards)) {
        cStat.rate = cStat.deckCount / n;
        cStat.avgCopies = cStat.totalCopies / cStat.deckCount;
      }
    }

    // Precompute investigator meta-less access eligibility for canonical decks
    const invMetaPairs = canonicalDecks.map((d) => ({
      invCard: rules.getEffectiveInvestigatorBack(d, store) || store?.cardByCode?.get(d.investigator_code) || null,
      metaObj: rules.parseMeta(d.meta)
    }));

    const byCard = {};
    const allDeckedCodes = new Set(cardUsedCounts.keys());

    // Compute eligibleCount for all player cards when store is present, or used cards otherwise
    const targetCards = store?.cards
      ? store.cards.filter((c) => !c.is_encounter && c.type_code !== "investigator")
      : Array.from(allDeckedCodes).map((code) => ({ code }));

    for (const card of targetCards) {
      const usedCount = cardUsedCounts.get(card.code) || 0;
      const totalCopies = cardTotalCopies.get(card.code) || 0;
      if (usedCount === 0 && totalLineages === 0) continue;

      let eligibleCount = 0;
      if (store?.cardByCode && totalLineages > 0) {
        for (const { invCard, metaObj } of invMetaPairs) {
          if (!invCard) continue;
          const acc = rules.evaluateCardAccess(card, invCard, metaObj, null);
          if (acc.allowed) eligibleCount += 1;
        }
      }

      if (usedCount > 0 || eligibleCount > 0) {
        const invBreak = cardInvBreakdown.get(card.code);
        const topInvestigators = invBreak
          ? Array.from(invBreak.entries())
              .map(([invCode, count]) => ({
                invCode,
                count,
                invLineages: byInvestigator[invCode]?.lineages || count
              }))
              .sort((a, b) => b.count - a.count)
          : [];

        byCard[card.code] = {
          usedCount,
          totalCopies,
          eligibleCount,
          totalLineages,
          eligibleRate: eligibleCount > 0 ? usedCount / eligibleCount : 0,
          globalRate: totalLineages > 0 ? usedCount / totalLineages : 0,
          avgCopies: usedCount > 0 ? totalCopies / usedCount : 0,
          topInvestigators
        };
      }
    }

    return {
      totalLineages,
      rawDeckCount: list.length,
      byInvestigator,
      byCard
    };
  }

  function getCardUsageView(usageStats, cardCode, investigatorCode) {
    if (!usageStats || !usageStats.totalLineages) return null;
    const global = usageStats.byCard[cardCode] || {
      usedCount: 0,
      totalCopies: 0,
      eligibleCount: 0,
      totalLineages: usageStats.totalLineages,
      eligibleRate: 0,
      globalRate: 0,
      avgCopies: 0,
      topInvestigators: []
    };

    if (investigatorCode && usageStats.byInvestigator[investigatorCode]) {
      const invBucket = usageStats.byInvestigator[investigatorCode];
      const invCardStat = invBucket.cards[cardCode];
      const used = invCardStat ? invCardStat.deckCount : 0;
      const total = invBucket.lineages;
      return {
        perspective: "investigator",
        investigatorCode,
        usedCount: used,
        denomCount: total,
        rate: total > 0 ? used / total : 0,
        avgCopies: invCardStat ? invCardStat.avgCopies : 0,
        global
      };
    }

    return {
      perspective: "eligible",
      investigatorCode: null,
      usedCount: global.usedCount,
      denomCount: global.eligibleCount,
      rate: global.eligibleRate,
      avgCopies: global.avgCopies,
      global
    };
  }

  async function detectServerEnvironment() {
    const hasAndroidBridge =
      typeof window !== "undefined" &&
      typeof window.ArkhamAndroidBridge !== "undefined";
    if (typeof window === "undefined" || window.location.protocol === "file:") {
      return { mode: "localStorage", engineAvailable: false, isAndroidApp: hasAndroidBridge };
    }
    try {
      const resp = await fetch("/api/health", { cache: "no-store" });
      if (!resp.ok) {
        return { mode: "localStorage", engineAvailable: false, isAndroidApp: hasAndroidBridge };
      }
      const data = await resp.json();
      if (data && data.ok && (data.mode === "android" || hasAndroidBridge)) {
        if (typeof data.local_art_pack === "boolean" && root.ArkhamArt?.notifyServerLocalArtPack) {
          root.ArkhamArt.notifyServerLocalArtPack(data.local_art_pack);
        }
        return {
          mode: "localStorage",
          engineAvailable: false,
          localArtPack: false,
          isAndroidApp: true
        };
      }
      if (data && data.ok && data.mode === "server") {
        if (typeof data.local_art_pack === "boolean" && root.ArkhamArt?.notifyServerLocalArtPack) {
          root.ArkhamArt.notifyServerLocalArtPack(data.local_art_pack);
        }
        return {
          mode: "server",
          engineAvailable: Boolean(data.engine_available),
          localArtPack: typeof data.local_art_pack === "boolean" ? data.local_art_pack : null,
          decksFile: data.decks_file || "data/user_decks.json",
          isAndroidApp: false
        };
      }
    } catch {
      // Static file server without API
    }
    return { mode: "localStorage", engineAvailable: false, isAndroidApp: hasAndroidBridge };
  }

  async function loadDecks(mode, store) {
    let rawDecks = [];
    if (mode === "server") {
      try {
        const resp = await fetch("/api/decks", { cache: "no-store" });
        if (resp.ok) {
          const data = await resp.json();
          if (Array.isArray(data.decks)) rawDecks = data.decks;
        }
      } catch {
        // Fallback below if fetch fails
      }
    } else if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) rawDecks = parsed;
          else if (parsed && Array.isArray(parsed.decks)) rawDecks = parsed.decks;
        }
      } catch {
        rawDecks = [];
      }
    }
    return rawDecks.map((d) => normalizeDeckRecord(d, store));
  }

  async function saveDecks(mode, decks) {
    const payload = { version: 1, decks: decks || [] };
    if (mode === "server") {
      const resp = await fetch("/api/decks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`保存失败: ${errText}`);
      }
      return await resp.json();
    }
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return { ok: true, count: payload.decks.length };
    }
    return { ok: false };
  }

  async function validateWithEngine(deck, store) {
    const clientDeck = toClientDeckJson(deck, store, false);
    const resp = await fetch("/api/decks/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deck: clientDeck })
    });
    return await resp.json();
  }

  async function compareUpgradeWithEngine(prevDeck, nextDeck, store) {
    const resp = await fetch("/api/decks/upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prev: toClientDeckJson(prevDeck, store, false),
        next: toClientDeckJson(nextDeck, store, false)
      })
    });
    return await resp.json();
  }

  const api = {
    STORAGE_KEY,
    makeId,
    cleanSlots,
    normalizeDeckRecord,
    createNewDeck,
    createUpgradeRevision,
    toClientDeckJson,
    toMultiDeckBackupJson,
    parseImportedDecks,
    computeCardUsageStats,
    getCardUsageView,
    detectServerEnvironment,
    loadDecks,
    saveDecks,
    validateWithEngine,
    compareUpgradeWithEngine
  };

  root.ArkhamDeckStore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

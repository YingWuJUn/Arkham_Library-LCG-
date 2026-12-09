/* ==========================================================================
   Arkham Library — Offline Deckbuilding Rules, Diagnostics & Mulligan Sim
   Compatible with classic <script> (file://) and CommonJS (Node tests).
   ========================================================================== */
(function (root) {
  "use strict";

  const PACK_PRESETS = {
    all: {
      id: "all",
      label: "全部官方卡池",
      packs: null
    },
    phase1: {
      id: "phase1",
      label: "第一期卡池 (核心 + 5 调查员起始包)",
      packs: ["core", "rcore", "nat", "har", "win", "jac", "ste"]
    },
    core_only: {
      id: "core_only",
      label: "仅基础游戏 (Core + Revised Core)",
      packs: ["core", "rcore"]
    },
    custom: {
      id: "custom",
      label: "自定义扩充包",
      packs: []
    }
  };

  const FACTION_LABELS = {
    guardian: "守护者",
    seeker: "探求者",
    rogue: "流浪者",
    mystic: "潜修者",
    survivor: "求生者",
    neutral: "中立"
  };

  const SLOT_KEYS = [
    { key: "hand", label: "手部", warnAt: 5, capLabel: "2 槽位" },
    { key: "arcane", label: "法术", warnAt: 5, capLabel: "2 槽位" },
    { key: "ally", label: "盟友", warnAt: 4, capLabel: "1 槽位" },
    { key: "body", label: "身体", warnAt: 3, capLabel: "1 槽位" },
    { key: "accessory", label: "饰品", warnAt: 3, capLabel: "1 槽位" },
    { key: "tarot", label: "塔罗", warnAt: 2, capLabel: "1 槽位" },
    { key: "head", label: "头部", warnAt: 2, capLabel: "1 槽位" }
  ];

  function parseMeta(meta) {
    if (!meta) return {};
    if (typeof meta === "object") return { ...meta };
    if (typeof meta === "string") {
      const trimmed = meta.trim();
      if (!trimmed) return {};
      try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        return {};
      }
    }
    return {};
  }

  function parseCustomizationMeta(metaObj, code) {
    const raw = metaObj && metaObj[`cus_${code}`];
    const map = {};
    if (typeof raw === "string" && raw.trim()) {
      for (const pair of raw.split(",")) {
        const [idxStr, valStr] = pair.split("|");
        const idx = Number(idxStr);
        const val = Number(valStr);
        if (Number.isInteger(idx) && idx >= 0 && Number.isFinite(val) && val > 0) {
          map[idx] = Math.floor(val);
        }
      }
    }
    return map;
  }

  function encodeCustomizationMap(map) {
    const entries = Object.entries(map || {})
      .map(([k, v]) => [Number(k), Math.floor(Number(v) || 0)])
      .filter(([k, v]) => Number.isInteger(k) && k >= 0 && v > 0)
      .sort((a, b) => a[0] - b[0]);
    return entries.map(([k, v]) => `${k}|${v}`).join(",");
  }

  function getCustomizationXp(card, metaObj) {
    if (!card || !Array.isArray(card.customization_options)) return 0;
    const map = parseCustomizationMeta(metaObj, card.code);
    let sum = 0;
    for (const [idxStr, boxes] of Object.entries(map)) {
      const idx = Number(idxStr);
      const opt = card.customization_options[idx];
      const maxBoxes = opt ? Number(opt.xp) || 0 : 0;
      sum += Math.min(boxes, maxBoxes > 0 ? maxBoxes : boxes);
    }
    return sum;
  }

  function getInvestigatorSelectionSpecs(invCard) {
    if (!invCard || !Array.isArray(invCard.deck_options)) return [];
    const specs = [];
    for (const opt of invCard.deck_options) {
      if (!opt || typeof opt !== "object") continue;
      if (Array.isArray(opt.faction_select) && opt.faction_select.length) {
        specs.push({
          type: "faction_select",
          key: opt.id || "faction_selected",
          name: opt.name || "副职介选择",
          options: opt.faction_select.map((f) => ({
            value: f,
            label: FACTION_LABELS[f] || f
          })),
          defaultValue: opt.faction_select[0]
        });
      }
      if (Array.isArray(opt.deck_size_select) && opt.deck_size_select.length) {
        specs.push({
          type: "deck_size_select",
          key: opt.id || "deck_size_selected",
          name: opt.name || "牌组张数",
          options: opt.deck_size_select.map((s) => ({
            value: String(s),
            label: `${s} 张`
          })),
          defaultValue: String(invCard.deck_requirements?.size || opt.deck_size_select[0])
        });
      }
      if (Array.isArray(opt.option_select) && opt.option_select.length) {
        specs.push({
          type: "option_select",
          key: opt.id || "option_selected",
          name: opt.name || "构筑路线选择",
          options: opt.option_select.map((o) => ({
            value: o.id,
            label: o.name || o.id,
            raw: o
          })),
          defaultValue: opt.option_select[0]?.id || ""
        });
      }
    }
    return specs;
  }

  function getRequiredDeckSize(invCard, metaObj) {
    let baseSize = Number(invCard?.deck_requirements?.size) || 30;
    const specs = getInvestigatorSelectionSpecs(invCard);
    for (const spec of specs) {
      if (spec.type === "deck_size_select") {
        const chosen = Number(metaObj[spec.key] || spec.defaultValue);
        if (Number.isFinite(chosen) && chosen > 0) baseSize = chosen;
      } else if (spec.type === "option_select") {
        const chosenId = metaObj[spec.key] || spec.defaultValue;
        const opt = spec.options.find((o) => o.value === chosenId);
        if (opt && opt.raw && typeof opt.raw.size === "number") {
          baseSize += opt.raw.size;
        }
      }
    }
    return baseSize;
  }

  function getSignatureCodeSet(invCard) {
    const set = new Set();
    const reqCard = invCard?.deck_requirements?.card;
    if (reqCard && typeof reqCard === "object") {
      for (const [k, group] of Object.entries(reqCard)) {
        set.add(k);
        if (group && typeof group === "object") {
          for (const sub of Object.keys(group)) set.add(sub);
        }
      }
    }
    return set;
  }

  function getInvestigatorIdSet(invCard) {
    const set = new Set();
    if (!invCard) return set;
    for (const code of [invCard.code, invCard.alternate_of_code, invCard.duplicate_of_code]) {
      if (code) set.add(code);
    }
    return set;
  }

  function isSignatureCardFor(card, invCard) {
    if (!card || !invCard) return false;
    const invIds = getInvestigatorIdSet(invCard);
    const reqSet = getSignatureCodeSet(invCard);
    if (reqSet.has(card.code) || (card.duplicate_of_code && reqSet.has(card.duplicate_of_code))) {
      return true;
    }
    const restInv = card.restrictions?.investigator;
    if (restInv && typeof restInv === "object") {
      return Object.keys(restInv).some((k) => invIds.has(k));
    }
    return false;
  }

  function matchesTagFallback(card, tag) {
    const text = String(card.real_text || "");
    const traits = String(card.real_traits || "").toLowerCase();
    if (tag === "hh") return /\bheal\b[^.\n]*\bhorror\b/i.test(text);
    if (tag === "hd") return /\bheal\b[^.\n]*\bdamage\b/i.test(text);
    if (tag === "pa") return /\bparley\b/i.test(text);
    if (tag === "do") return /\bdoom\b/i.test(text);
    if (tag === "bl") return /\bbless\b|\bblessed\b/i.test(text) || traits.includes("blessed");
    if (tag === "cu") return /\bcurse\b|\bcursed\b/i.test(text) || traits.includes("cursed");
    if (tag === "fa") return traits.includes("firearm") || /\bammo\b/i.test(text);
    return false;
  }

  function cardMatchesSingleOption(card, opt, metaObj, invCard) {
    if (!opt || typeof opt !== "object") return false;

    if (Array.isArray(opt.option_select)) {
      const key = opt.id || "option_selected";
      const val = metaObj[key] || opt.option_select[0]?.id;
      const picked = opt.option_select.find((o) => o.id === val);
      if (!picked) return false;
      return cardMatchesSingleOption(card, picked, metaObj, invCard);
    }

    if (Array.isArray(opt.faction_select)) {
      const key = opt.id || "faction_selected";
      const pickedFaction = metaObj[key] || opt.faction_select[0];
      if (!pickedFaction) return false;
      const cardFactions = [card.faction_code, card.faction2_code, card.faction3_code].filter(Boolean);
      if (!cardFactions.includes(pickedFaction)) return false;
    }

    if (Array.isArray(opt.faction) && opt.faction.length) {
      const cardFactions = [card.faction_code, card.faction2_code, card.faction3_code].filter(Boolean);
      if (!cardFactions.some((f) => opt.faction.includes(f))) return false;
    }

    if (opt.level && typeof opt.level === "object") {
      let cardLevel = card.xp;
      if (Array.isArray(card.customization_options)) {
        cardLevel = Math.ceil(getCustomizationXp(card, metaObj) / 2);
      }
      if (typeof cardLevel !== "number") return false;
      if (opt.level.min != null && cardLevel < opt.level.min) return false;
      if (opt.level.max != null && cardLevel > opt.level.max) return false;
    }

    if (Array.isArray(opt.type) && opt.type.length) {
      if (!opt.type.includes(card.type_code)) return false;
    }

    if (Array.isArray(opt.trait) && opt.trait.length) {
      const enTraits = String(card.real_traits || "")
        .split(/[.]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!opt.trait.some((t) => enTraits.includes(String(t).toLowerCase()))) return false;
    }

    if (Array.isArray(opt.slot) && opt.slot.length) {
      const enSlot = String(card.real_slot || "").toLowerCase();
      if (!opt.slot.some((s) => enSlot.includes(String(s).toLowerCase()))) return false;
    }

    if (typeof opt.permanent === "boolean") {
      if (Boolean(card.permanent) !== opt.permanent) return false;
    }

    if (Array.isArray(opt.uses) && opt.uses.length) {
      const enText = String(card.real_text || "").toLowerCase();
      const matchedUses = opt.uses.some((u) => {
        const needle = String(u).toLowerCase();
        return new RegExp(`uses\\s*\\([^)]*${needle.replace(/s$/, "")}`, "i").test(enText);
      });
      if (!matchedUses) return false;
    }

    if (Array.isArray(opt.text) && opt.text.length) {
      const enText = String(card.real_text || "");
      const matchedText = opt.text.some((pattern) => {
        try {
          return new RegExp(pattern).test(enText);
        } catch {
          return enText.includes(pattern);
        }
      });
      if (!matchedText) return false;
    } else if (Array.isArray(opt.tag) && opt.tag.length) {
      if (!opt.tag.some((t) => matchesTagFallback(card, t))) return false;
    }

    return true;
  }

  function evaluateCardAccess(card, invCard, metaObj, tabooEntry) {
    if (!card || !invCard) {
      return { allowed: false, reason: "missing_context" };
    }
    if (card.is_encounter || card.type_code === "investigator") {
      return { allowed: false, reason: "not_player_card" };
    }
    if (tabooEntry && tabooEntry.deck_limit === 0) {
      return { allowed: false, reason: "taboo_forbidden" };
    }

    const invIds = getInvestigatorIdSet(invCard);
    const restInv = card.restrictions?.investigator;
    if (restInv && typeof restInv === "object") {
      if (!Object.keys(restInv).some((k) => invIds.has(k))) {
        return { allowed: false, reason: "other_investigator_signature" };
      }
      return { allowed: true, reason: "signature", optionIndex: null, limit: null };
    }

    if (isSignatureCardFor(card, invCard)) {
      return { allowed: true, reason: "signature", optionIndex: null, limit: null };
    }

    if (card.subtype_code === "basicweakness" || card.code === "01000") {
      return { allowed: true, reason: "basic_weakness", optionIndex: null, limit: null };
    }

    if (card.subtype_code === "weakness") {
      return { allowed: false, reason: "non_signature_weakness" };
    }

    const opts = Array.isArray(invCard.deck_options) ? invCard.deck_options : [];
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      if (!opt || opt.ignore_match) continue;
      if (!cardMatchesSingleOption(card, opt, metaObj, invCard)) continue;
      if (opt.not) {
        return { allowed: false, reason: "excluded_by_not", optionIndex: i };
      }
      return {
        allowed: true,
        reason: "deck_option",
        optionIndex: i,
        limit: typeof opt.limit === "number" ? opt.limit : null,
        optionError: opt.error || null
      };
    }

    return { allowed: false, reason: "outside_deck_options" };
  }

  function getCardDeckLimit(card, tabooEntry) {
    if (!card) return 0;
    if (tabooEntry && typeof tabooEntry.deck_limit === "number") {
      return tabooEntry.deck_limit;
    }
    if (card.code === "01000") return 99;
    if (card.myriad) return 3;
    if (card.exceptional) return 1;
    return typeof card.deck_limit === "number" ? card.deck_limit : 2;
  }

  function countsTowardDeckSize(card, invCard, ignoreDeckLimitSlots) {
    if (!card) return false;
    if (card.permanent) return false;
    if (card.code === "01000") return false;
    if (card.subtype_code === "weakness" || card.subtype_code === "basicweakness") return false;
    if (invCard && isSignatureCardFor(card, invCard)) return false;
    if (ignoreDeckLimitSlots && ignoreDeckLimitSlots[card.code]) {
      return false;
    }
    return true;
  }

  function getPoolSetFromMeta(metaObj) {
    const raw = metaObj && typeof metaObj.card_pool === "string" ? metaObj.card_pool.trim() : "";
    if (!raw) return null;
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    return parts.length ? new Set(parts) : null;
  }

  function isCardInPackPool(card, poolSet, invCard) {
    if (!poolSet || !card) return true;
    if (card.code === "01000") return true;
    if (invCard && isSignatureCardFor(card, invCard)) return true;
    if (poolSet.has(card.pack_code)) return true;
    return false;
  }

  function getEffectiveCardXp(card, tabooEntry, metaObj) {
    if (!card) return 0;
    if (Array.isArray(card.customization_options)) {
      return getCustomizationXp(card, metaObj) + (tabooEntry?.taboo_xp || 0);
    }
    const base = typeof card.xp === "number" ? card.xp : 0;
    const delta = tabooEntry && typeof tabooEntry.taboo_xp === "number" ? tabooEntry.taboo_xp : 0;
    return Math.max(0, base + delta);
  }

  function getParallelVariantFor(baseCode, store) {
    if (!baseCode || !store || !Array.isArray(store.cards)) return null;
    return (
      store.cards.find(
        (c) =>
          c &&
          c.type_code === "investigator" &&
          c.cycle_code === "parallel" &&
          c.alternate_of_code === baseCode
      ) || null
    );
  }

  function getEffectiveInvestigatorFront(deck, store) {
    if (!deck || !store || !store.cardByCode) return null;
    const metaObj = parseMeta(deck.meta);
    if (metaObj.alternate_front) {
      const alt = store.cardByCode.get(metaObj.alternate_front);
      if (alt && alt.type_code === "investigator") return alt;
    }
    return store.cardByCode.get(deck.investigator_code) || null;
  }

  function getEffectiveInvestigatorBack(deck, store) {
    if (!deck || !store || !store.cardByCode) return null;
    const metaObj = parseMeta(deck.meta);
    if (metaObj.alternate_back) {
      const alt = store.cardByCode.get(metaObj.alternate_back);
      if (alt && alt.type_code === "investigator") return alt;
    }
    return store.cardByCode.get(deck.investigator_code) || null;
  }

  function validateDeckLocal(deck, store) {
    const errors = [];
    const warnings = [];
    const baseInv = store.cardByCode.get(deck?.investigator_code);
    const invCard = getEffectiveInvestigatorBack(deck, store) || baseInv;
    if (!baseInv || !invCard || invCard.type_code !== "investigator") {
      return {
        valid: false,
        errors: [{ severity: "error", type: "MISSING_INVESTIGATOR", message: "未选择有效的调查员。" }],
        warnings: [],
        stats: { countedSize: 0, requiredSize: 30, totalCards: 0, totalXp: 0 }
      };
    }

    const metaObj = parseMeta(deck.meta);
    const tabooVer = deck.taboo_version && deck.taboo_version !== "off" ? deck.taboo_version : "";
    const tabooMap = tabooVer ? store.tabooByVerCode?.get(tabooVer) : null;
    const poolSet = getPoolSetFromMeta(metaObj);
    const requiredSize = getRequiredDeckSize(invCard, metaObj);
    const slots = deck.slots && typeof deck.slots === "object" ? deck.slots : {};
    const ignoreSlots = deck.ignoreDeckLimitSlots && typeof deck.ignoreDeckLimitSlots === "object"
      ? deck.ignoreDeckLimitSlots
      : {};

    let countedSize = 0;
    let totalCards = 0;
    let totalXp = 0;
    const limitOptionCounts = new Map();
    const titleCounts = new Map();
    const accessEntries = [];

    for (const [code, rawQty] of Object.entries(slots)) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const card = store.cardByCode.get(code);
      if (!card) {
        errors.push({
          severity: "error",
          type: "UNKNOWN_CARD",
          message: `未知卡牌编号 #${code}`,
          codes: [code]
        });
        continue;
      }

      totalCards += qty;
      const tabooEntry = tabooMap ? tabooMap.get(code) : null;
      const effXp = getEffectiveCardXp(card, tabooEntry, metaObj);
      if (card.myriad) {
        totalXp += effXp;
      } else if (card.exceptional) {
        totalXp += effXp * 2 * qty;
      } else {
        totalXp += effXp * qty;
      }

      const maxQty = getCardDeckLimit(card, tabooEntry);
      if (maxQty === 0) {
        errors.push({
          severity: "error",
          type: "TABOO_FORBIDDEN",
          message: `${card.name || code} 在当前禁限表中被禁止使用`,
          codes: [code]
        });
      } else if (qty > maxQty) {
        errors.push({
          severity: "error",
          type: "INVALID_CARD_COUNT",
          message: `${card.name || code} 张数超限（当前 ${qty}，上限 ${maxQty}）`,
          codes: [code]
        });
      }

      if (card.code !== "01000" && card.subtype_code !== "basicweakness") {
        const titleKey = String(card.real_name || card.name || code).toLowerCase();
        const prev = titleCounts.get(titleKey) || { count: 0, limit: maxQty, name: card.name || code, codes: [] };
        prev.count += qty;
        prev.limit = Math.max(prev.limit, maxQty);
        prev.codes.push(code);
        titleCounts.set(titleKey, prev);
      }

      if (countsTowardDeckSize(card, invCard, ignoreSlots)) {
        countedSize += qty;
      }

      const access = evaluateCardAccess(card, invCard, metaObj, tabooEntry);
      accessEntries.push({ card, qty, access });
      if (!access.allowed && access.reason !== "taboo_forbidden") {
        errors.push({
          severity: "error",
          type: "FORBIDDEN",
          message: `${card.name || code} (#${code}) 不符合 ${invCard.name} 的构筑权限`,
          codes: [code]
        });
      } else if (access.allowed && access.limit != null && access.optionIndex != null) {
        const prev = limitOptionCounts.get(access.optionIndex) || { count: 0, limit: access.limit, error: access.optionError };
        prev.count += qty;
        limitOptionCounts.set(access.optionIndex, prev);
      }

      if (poolSet && !isCardInPackPool(card, poolSet, invCard)) {
        warnings.push({
          severity: "warning",
          type: "OUTSIDE_CARD_POOL",
          message: `${card.name || code} (${card.pack_code}) 不在当前选定卡池中`,
          codes: [code]
        });
      }
    }

    // Same-title limit check across XP variants
    for (const entry of titleCounts.values()) {
      if (entry.codes.length > 1 && entry.count > entry.limit) {
        errors.push({
          severity: "error",
          type: "DUPLICATE_TITLE_LIMIT",
          message: `同名牌「${entry.name}」不同等级合计 ${entry.count} 张，超过上限 ${entry.limit} 张`,
          codes: entry.codes
        });
      }
    }

    // Limited splash option counts (e.g. Dunwich 5 cards, Carolyn 15 cards)
    for (const [, info] of limitOptionCounts.entries()) {
      if (info.count > info.limit) {
        errors.push({
          severity: "error",
          type: "OPTION_LIMIT_EXCEEDED",
          message: info.error || `受限构筑槽位超出上限（当前 ${info.count}，上限 ${info.limit}）`
        });
      }
    }

    // `atleast` constraints (e.g. Lola Hayes 03006 / 90087)
    for (const opt of invCard.deck_options || []) {
      if (!opt || !opt.atleast) continue;
      const minCards = Number(opt.atleast.min) || 0;
      const minFactions = Number(opt.atleast.factions) || 0;
      const factionTotals = {};
      for (const f of opt.faction || []) factionTotals[f] = 0;
      for (const { card, qty } of accessEntries) {
        const cardFactions = [card.faction_code, card.faction2_code, card.faction3_code].filter(Boolean);
        for (const f of cardFactions) {
          if (f in factionTotals && (!opt.faction || opt.faction.includes(f))) {
            factionTotals[f] += qty;
          }
        }
      }
      const qualified = Object.values(factionTotals).filter((c) => c >= minCards).length;
      if (qualified < minFactions) {
        errors.push({
          severity: "error",
          type: "ATLEAST_NOT_MET",
          message: opt.error || `需至少 ${minFactions} 个指定职阶各自达到 ${minCards} 张（当前满足 ${qualified} 个）`
        });
      }
    }

    // Required signature cards
    const reqCards = invCard.deck_requirements?.card;
    if (reqCards && typeof reqCards === "object") {
      for (const [keyCode, groupObj] of Object.entries(reqCards)) {
        const acceptable = new Set([keyCode]);
        if (groupObj && typeof groupObj === "object") {
          for (const c of Object.keys(groupObj)) acceptable.add(c);
        }
        // Also accept reprint/duplicate variants of the required code
        for (const c of store.cards || []) {
          if (acceptable.has(c.duplicate_of_code) || acceptable.has(c.alternate_of_code)) {
            acceptable.add(c.code);
          }
        }
        let foundQty = 0;
        for (const ac of acceptable) {
          foundQty += Math.floor(Number(slots[ac]) || 0);
        }
        if (foundQty < 1) {
          const sigCard = store.cardByCode.get(keyCode);
          errors.push({
            severity: "error",
            type: "DECK_REQUIREMENTS_NOT_MET",
            message: `缺少调查员专属牌：${sigCard ? sigCard.name : `#${keyCode}`}`,
            codes: [keyCode]
          });
        }
      }
    }

    // Required basic weakness
    const reqRandom = invCard.deck_requirements?.random;
    if (Array.isArray(reqRandom) && reqRandom.some((r) => r && r.value === "basicweakness")) {
      let weaknessQty = Math.floor(Number(slots["01000"]) || 0);
      for (const { card, qty } of accessEntries) {
        if (card.code !== "01000" && card.subtype_code === "basicweakness") {
          weaknessQty += qty;
        }
      }
      if (weaknessQty < 1) {
        errors.push({
          severity: "error",
          type: "MISSING_BASIC_WEAKNESS",
          message: "缺少 1 张基础弱点（或随机基础弱点 #01000）",
          codes: ["01000"]
        });
      }
    }

    // Deck size check
    if (countedSize !== requiredSize) {
      errors.push({
        severity: "error",
        type: countedSize < requiredSize ? "TOO_FEW_CARDS" : "TOO_MANY_CARDS",
        message: `牌组张数不符（计入张数 ${countedSize} / 要求 ${requiredSize} 张）`
      });
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      stats: {
        countedSize,
        requiredSize,
        totalCards,
        totalXp
      }
    };
  }

  function parseCountWord(tok) {
    const s = String(tok || "").trim().toLowerCase();
    if (!s) return 0;
    if (s === "a" || s === "an" || s === "one") return 1;
    if (s === "two") return 2;
    if (s === "three") return 3;
    if (s === "four") return 4;
    if (s === "five") return 5;
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function analyzeCardOutput(card) {
    const empty = {
      draw: { total: 0, perRound: 0 },
      resources: { total: 0, perRound: 0 },
      clues: { total: 0, perRound: 0 },
      damage: { total: 0, perRound: 0 },
      healDamage: { total: 0, perRound: 0 },
      healHorror: { total: 0, perRound: 0 },
      isRepeatableAsset: false,
      activations: 1,
      hasAny: false
    };
    if (!card || isWeaknessCard(card)) return empty;

    const cleaned = String(card.real_text || "")
      .replace(/\bdraw\s+(?:the\s+top\s+card\s+of\s+the\s+|an?\s+)?encounter\s+(?:deck|card)[^.\n]*/gi, "")
      .replace(/\bcannot\s+heal[^.\n]*/gi, "");

    const usesMatch = cleaned.match(/Uses\s*\(\s*(\d+)\s+[a-z]+\s*\)/i);
    const spendMatch = cleaned.match(/Spend\s+(\d+)\s+[a-z]+/i);
    const hasUses = Boolean(usesMatch);
    const usesNum = usesMatch ? Math.max(1, Number(usesMatch[1]) || 1) : 1;
    const spendNum = spendMatch ? Math.max(1, Number(spendMatch[1]) || 1) : 1;
    const activations = hasUses ? Math.max(1, Math.floor(usesNum / spendNum)) : 1;

    const isRepeatableAsset =
      card.type_code === "asset" &&
      !hasUses &&
      !/\bdiscard\s+[^.\n]*?\bto\b|\bremove\s+[^.\n]*?\bfrom\s+the\s+game|\bafter\s+[^.\n]*?\benters\s+play\b/i.test(cleaned) &&
      /\bexhaust\b|\[reaction\]|\[free\]|\[action\]/i.test(cleaned);

    let drawVal = 0;
    for (const m of cleaned.matchAll(/\bdraw\s+(?:up to\s+)?(\d+|a|an|one|two|three|four|five)\s+(?:additional\s+)?cards?\b/gi)) {
      drawVal = Math.max(drawVal, parseCountWord(m[1]));
    }
    if (
      drawVal === 0 &&
      /\bsearch\s+the\s+top\s+\d+\s+cards?\s+of\s+(?:your|their)\s+deck\b[^.\n]*?\b(?:draws?\s+it|add\s+(?:it|1)\s+to\s+(?:your|their)\s+hand)\b/i.test(cleaned)
    ) {
      drawVal = 1;
    }

    let resVal = 0;
    for (const m of cleaned.matchAll(/\bgain\s+(?:up to\s+)?(\d+|a|an|one|two|three|four|five)\s+(?:additional\s+)?resources?\b/gi)) {
      resVal = Math.max(resVal, parseCountWord(m[1]));
    }
    if (resVal === 0) {
      const redMatch = cleaned.match(/\breduce\s+the\s+(?:resource\s+)?cost\b[^.\n]*?\bby\s+(\d+)\b/i);
      if (redMatch) resVal = Number(redMatch[1]) || 0;
    }

    let clueVal = 0;
    for (const m of cleaned.matchAll(/\bdiscover\s+(?:up to\s+)?(\d+|a|an|one|two|three|four|five)\s+(?:additional\s+)?clues?\b/gi)) {
      clueVal = Math.max(clueVal, parseCountWord(m[1]));
    }

    let dmgVal = 0;
    if (/<b>\s*Fight\.?\s*<\/b>/i.test(cleaned)) {
      let bonus = 0;
      const maxDmg = cleaned.match(/max\s+\+(\d+)\s+damage/i);
      const plusDmg = cleaned.match(/\bdeals?\s+\+(\d+)\s+(?:additional\s+)?damage\b/i);
      if (maxDmg) bonus = Number(maxDmg[1]) || 0;
      else if (plusDmg) bonus = Number(plusDmg[1]) || 0;
      dmgVal = 1 + bonus;
    } else {
      const boostDmg = cleaned.match(/\bdeals?\s+\+(\d+)\s+(?:additional\s+)?damage\b/i);
      const directDmg = cleaned.match(/\bdeals?\s+(\d+)\s+damage\s+to\s+(?:an?|that|the|each|chosen)\s+enemy\b/i);
      if (boostDmg) dmgVal = Number(boostDmg[1]) || 0;
      if (directDmg) dmgVal = Math.max(dmgVal, Number(directDmg[1]) || 0);
    }

    let healDmgVal = 0;
    let healHorVal = 0;
    const dualHeal = cleaned.match(/\bheal\s+(?:up to\s+)?(\d+)\s+damage\s+(and|or)\s+(?:(\d+)\s+)?horror\b/i);
    if (dualHeal) {
      const n1 = Number(dualHeal[1]) || 0;
      const n2 = dualHeal[3] ? Number(dualHeal[3]) || 0 : n1;
      if (dualHeal[2].toLowerCase() === "and") {
        healDmgVal = n1;
        healHorVal = n2;
      } else {
        healDmgVal = n1 / 2;
        healHorVal = n2 / 2;
      }
    } else {
      const hd = cleaned.match(/\bheal\s+(?:up to\s+)?(\d+)\s+damage\b/i);
      const hh = cleaned.match(/\bheal\s+(?:up to\s+)?(\d+)\s+horror\b/i);
      if (hd) healDmgVal = Number(hd[1]) || 0;
      if (hh) healHorVal = Number(hh[1]) || 0;
    }

    const pack = (v) =>
      v <= 0
        ? { total: 0, perRound: 0 }
        : isRepeatableAsset
          ? { total: 0, perRound: v }
          : { total: v * activations, perRound: 0 };

    const out = {
      draw: pack(drawVal),
      resources: pack(resVal),
      clues: pack(clueVal),
      damage: pack(dmgVal),
      healDamage: pack(healDmgVal),
      healHorror: pack(healHorVal),
      isRepeatableAsset,
      activations,
      hasAny: drawVal > 0 || resVal > 0 || clueVal > 0 || dmgVal > 0 || healDmgVal > 0 || healHorVal > 0
    };
    return out;
  }

  function computeDeckDiagnostics(deck, store, opts) {
    const refRounds = Math.max(1, Number(opts && opts.refRounds) || 12);
    const slots = deck?.slots && typeof deck.slots === "object" ? deck.slots : {};
    const metaObj = parseMeta(deck?.meta);
    const tabooVer = deck?.taboo_version && deck.taboo_version !== "off" ? deck.taboo_version : "";
    const tabooMap = tabooVer ? store.tabooByVerCode?.get(tabooVer) : null;
    const baseInv = store.cardByCode.get(deck?.investigator_code);
    const invCard = getEffectiveInvestigatorBack(deck, store) || baseInv;

    const costCurve = { "0": 0, "1": 0, "2": 0, "3": 0, "4+": 0, X: 0 };
    let costSum = 0;
    let costCount = 0;

    const skillIcons = { willpower: 0, intellect: 0, combat: 0, agility: 0, wild: 0, total: 0 };
    const slotCounts = { hand: 0, arcane: 0, ally: 0, body: 0, accessory: 0, tarot: 0, head: 0 };
    const typeCounts = { asset: 0, event: 0, skill: 0, weakness: 0 };
    const factionCounts = { guardian: 0, seeker: 0, rogue: 0, mystic: 0, survivor: 0, neutral: 0 };
    let totalCards = 0;
    let countedSize = 0;
    let totalXp = 0;
    let totalDeckCost = 0;

    let deckDrawTotal = 0;
    let repeatableDrawPerRound = 0;
    let deckResTotal = 0;
    let repeatableResPerRound = 0;
    let deckClueTotal = 0;
    let repeatableCluePerRound = 0;
    let deckDmgTotal = 0;
    let repeatableDmgPerRound = 0;
    let deckHealDmgTotal = 0;
    let repeatableHealDmgPerRound = 0;
    let deckHealHorTotal = 0;
    let repeatableHealHorPerRound = 0;
    const contributors = [];

    for (const [code, rawQty] of Object.entries(slots)) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const card = store.cardByCode.get(code);
      if (!card) continue;

      totalCards += qty;
      if (countsTowardDeckSize(card, invCard, deck?.ignoreDeckLimitSlots)) {
        countedSize += qty;
      }

      const tabooEntry = tabooMap ? tabooMap.get(code) : null;
      const effXp = getEffectiveCardXp(card, tabooEntry, metaObj);
      if (card.myriad) totalXp += effXp;
      else if (card.exceptional) totalXp += effXp * 2 * qty;
      else totalXp += effXp * qty;

      if (card.subtype_code === "weakness" || card.subtype_code === "basicweakness") {
        typeCounts.weakness += qty;
      } else if (card.type_code === "asset" || card.type_code === "event" || card.type_code === "skill") {
        typeCounts[card.type_code] += qty;
      }

      if (card.faction_code && card.faction_code in factionCounts) {
        factionCounts[card.faction_code] += qty;
      }

      if (card.type_code === "asset" || card.type_code === "event") {
        if (card.cost === -2) {
          costCurve.X += qty;
        } else if (typeof card.cost === "number") {
          costSum += card.cost * qty;
          costCount += qty;
          if (card.cost > 0) totalDeckCost += card.cost * qty;
          if (card.cost >= 4) costCurve["4+"] += qty;
          else if (card.cost >= 0) costCurve[String(card.cost)] += qty;
        }
      }

      const out = analyzeCardOutput(card);
      if (out.hasAny) {
        const repMult = Math.min(qty, 1);
        deckDrawTotal += out.draw.total * qty;
        repeatableDrawPerRound += out.draw.perRound * repMult;
        deckResTotal += out.resources.total * qty;
        repeatableResPerRound += out.resources.perRound * repMult;
        deckClueTotal += out.clues.total * qty;
        repeatableCluePerRound += out.clues.perRound * repMult;
        deckDmgTotal += out.damage.total * qty;
        repeatableDmgPerRound += out.damage.perRound * repMult;
        deckHealDmgTotal += out.healDamage.total * qty;
        repeatableHealDmgPerRound += out.healDamage.perRound * repMult;
        deckHealHorTotal += out.healHorror.total * qty;
        repeatableHealHorPerRound += out.healHorror.perRound * repMult;

        const tags = [];
        const fmtTag = (lbl, metric, unitSuffix = "") => {
          const tot = metric.total * qty;
          const pr = metric.perRound * repMult;
          if (tot > 0) tags.push(`${lbl}+${Number(tot.toFixed(1))}${unitSuffix}`);
          if (pr > 0) tags.push(`${lbl}+${Number(pr.toFixed(1))}/轮`);
        };
        fmtTag("抽牌", out.draw);
        fmtTag("资源", out.resources);
        fmtTag("线索", out.clues);
        fmtTag("伤害", out.damage);
        fmtTag("回血", out.healDamage);
        fmtTag("回san", out.healHorror);
        contributors.push({
          code: card.code,
          name: card.name || card.real_name || card.code,
          qty,
          tags
        });
      }

      const w = (Number(card.skill_willpower) || 0) * qty;
      const i = (Number(card.skill_intellect) || 0) * qty;
      const c = (Number(card.skill_combat) || 0) * qty;
      const a = (Number(card.skill_agility) || 0) * qty;
      const wi = (Number(card.skill_wild) || 0) * qty;
      skillIcons.willpower += w;
      skillIcons.intellect += i;
      skillIcons.combat += c;
      skillIcons.agility += a;
      skillIcons.wild += wi;
      skillIcons.total += w + i + c + a + wi;

      const slotStr = String(card.slot || "").trim() || String(card.real_slot || "").trim();
      if (slotStr) {
        for (const part of slotStr.split(/[.。]+/)) {
          const p = part.trim();
          const pl = p.toLowerCase();
          if (!pl) continue;
          if (p.includes("手部") || pl.includes("hand")) {
            slotCounts.hand += (/x\s*2|×\s*2|双手/i.test(p) ? 2 : 1) * qty;
          } else if (p.includes("法术") || pl.includes("arcane")) {
            slotCounts.arcane += (/x\s*2|×\s*2|双法术/i.test(p) ? 2 : 1) * qty;
          } else if (p.includes("盟友") || pl.includes("ally")) slotCounts.ally += qty;
          else if (p.includes("身体") || pl.includes("body")) slotCounts.body += qty;
          else if (p.includes("饰品") || pl.includes("accessory")) slotCounts.accessory += qty;
          else if (p.includes("塔罗") || pl.includes("tarot")) slotCounts.tarot += qty;
          else if (p.includes("头部") || pl.includes("head")) slotCounts.head += qty;
        }
      }
    }

    const slotWarnings = SLOT_KEYS.filter((s) => slotCounts[s.key] >= s.warnAt).map((s) => ({
      key: s.key,
      label: s.label,
      count: slotCounts[s.key],
      capLabel: s.capLabel
    }));

    const round2 = (x) => Number((Number(x) || 0).toFixed(2));
    const drawableSize = buildDrawableLibrary(deck, store).length;
    const drawPerRound = round2(1 + repeatableDrawPerRound);
    const resPerRound = round2(1 + repeatableResPerRound + deckResTotal / refRounds);
    const cluePerRound = round2(repeatableCluePerRound + deckClueTotal / refRounds);
    const dmgPerRound = round2(repeatableDmgPerRound + deckDmgTotal / refRounds);
    const healDmgPerRound = round2(repeatableHealDmgPerRound + deckHealDmgTotal / refRounds);
    const healHorPerRound = round2(repeatableHealHorPerRound + deckHealHorTotal / refRounds);
    const roundsToCycle = drawPerRound > 0
      ? Number((Math.max(0, drawableSize - deckDrawTotal) / drawPerRound).toFixed(1))
      : 0;
    const roundsToCycleAfterOpening = drawPerRound > 0
      ? Number((Math.max(0, drawableSize - 5 - deckDrawTotal) / drawPerRound).toFixed(1))
      : 0;

    return {
      totalCards,
      countedSize,
      requiredSize: invCard ? getRequiredDeckSize(invCard, metaObj) : 30,
      totalXp,
      avgCost: costCount > 0 ? Number((costSum / costCount).toFixed(2)) : 0,
      costCurve,
      skillIcons,
      slotCounts,
      slotWarnings,
      typeCounts,
      factionCounts,
      economy: {
        refRounds,
        drawableSize,
        totalDeckCost,
        deckDrawTotal: round2(deckDrawTotal),
        repeatableDrawPerRound: round2(repeatableDrawPerRound),
        drawPerRound,
        deckResTotal: round2(deckResTotal),
        repeatableResPerRound: round2(repeatableResPerRound),
        resPerRound,
        deckClueTotal: round2(deckClueTotal),
        repeatableCluePerRound: round2(repeatableCluePerRound),
        cluePerRound,
        deckDmgTotal: round2(deckDmgTotal),
        repeatableDmgPerRound: round2(repeatableDmgPerRound),
        dmgPerRound,
        deckHealDmgTotal: round2(deckHealDmgTotal),
        repeatableHealDmgPerRound: round2(repeatableHealDmgPerRound),
        healDmgPerRound,
        deckHealHorTotal: round2(deckHealHorTotal),
        repeatableHealHorPerRound: round2(repeatableHealHorPerRound),
        healHorPerRound,
        roundsToCycle,
        roundsToCycleAfterOpening,
        contributors
      }
    };
  }

  function comb(n, k) {
    if (k < 0 || k > n) return 0;
    if (k === 0 || k === n) return 1;
    const kk = Math.min(k, n - k);
    let res = 1;
    for (let i = 1; i <= kk; i++) {
      res = (res * (n - kk + i)) / i;
    }
    return res;
  }

  function hypergeomAtLeastOne(N, K, n) {
    if (N <= 0 || K <= 0 || n <= 0) return 0;
    if (K >= N) return 1;
    const actualN = Math.min(n, N);
    if (N - K < actualN) return 1;
    const pMiss = comb(N - K, actualN) / comb(N, actualN);
    return Math.max(0, Math.min(1, 1 - pMiss));
  }

  function buildDrawableLibrary(deck, store) {
    const list = [];
    const slots = deck?.slots && typeof deck.slots === "object" ? deck.slots : {};
    for (const [code, rawQty] of Object.entries(slots)) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const card = store.cardByCode.get(code);
      if (!card || card.permanent || card.starts_in_play || card.starts_in_hand) continue;
      for (let i = 0; i < qty; i++) {
        list.push(card);
      }
    }
    return list;
  }

  function computeOpeningProbabilities(deck, store, predicateOrConfig) {
    const library = buildDrawableLibrary(deck, store);
    const N = library.length;
    if (N === 0) return { deckSize: 0, targetCount: 0, pFirst5: 0, pAfterMulligan: 0 };

    let pred;
    if (typeof predicateOrConfig === "function") {
      pred = predicateOrConfig;
    } else if (predicateOrConfig && predicateOrConfig.mode === "code") {
      const code = predicateOrConfig.value;
      pred = (c) => c.code === code;
    } else if (predicateOrConfig && predicateOrConfig.mode === "trait") {
      const needle = String(predicateOrConfig.value || "").toLowerCase();
      pred = (c) => {
        const zh = String(c.traits || "").toLowerCase();
        const en = String(c.real_traits || "").toLowerCase();
        return Boolean(needle) && (zh.includes(needle) || en.includes(needle));
      };
    } else if (predicateOrConfig && predicateOrConfig.mode === "slot") {
      const slotTag = predicateOrConfig.value;
      const filters = root.ArkhamFilters;
      pred = (c) => (filters ? filters.matchesSlot(c, slotTag) : String(c.slot || "").includes(slotTag));
    } else {
      pred = () => false;
    }

    const K = library.filter((c) => pred(c)).length;
    const pFirst5 = hypergeomAtLeastOne(N, K, 5);
    // In Arkham mulligan, if you miss in first 5, you set aside up to 5 non-target cards
    // and draw 5 replacements from remaining N-5 cards containing all K targets.
    const pHitSecond5 = N > 5 ? hypergeomAtLeastOne(N - 5, K, 5) : 0;
    const pAfterMulligan = Math.max(0, Math.min(1, pFirst5 + (1 - pFirst5) * pHitSecond5));

    return {
      deckSize: N,
      targetCount: K,
      pFirst5,
      pAfterMulligan
    };
  }

  function isWeaknessCard(card) {
    return Boolean(
      card &&
        (card.code === "01000" ||
          card.subtype_code === "weakness" ||
          card.subtype_code === "basicweakness")
    );
  }

  function shuffleCopy(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function simulateOpeningHand(deck, store) {
    const library = buildDrawableLibrary(deck, store);
    const shuffled = shuffleCopy(library);
    const hand = [];
    const setAsideWeaknesses = [];
    let cursor = 0;

    while (hand.length < 5 && cursor < shuffled.length) {
      const card = shuffled[cursor++];
      if (isWeaknessCard(card)) {
        setAsideWeaknesses.push(card);
      } else {
        hand.push(card);
      }
    }

    return {
      hand,
      setAsideWeaknesses,
      remainingPool: shuffled.slice(cursor)
    };
  }

  function applyMulligan(simState, replaceIndices) {
    if (!simState || !Array.isArray(simState.hand)) return simState;
    const toReplace = new Set(replaceIndices || []);
    const kept = [];
    const discarded = [];
    simState.hand.forEach((c, idx) => {
      if (toReplace.has(idx)) discarded.push(c);
      else kept.push(c);
    });

    const pool = simState.remainingPool.slice();
    const extraWeaknesses = [...(simState.setAsideWeaknesses || [])];
    let cursor = 0;
    const drawn = [];
    while (kept.length + drawn.length < 5 && cursor < pool.length) {
      const card = pool[cursor++];
      if (isWeaknessCard(card)) {
        extraWeaknesses.push(card);
      } else {
        drawn.push(card);
      }
    }

    return {
      hand: [...kept, ...drawn],
      replacedCount: discarded.length,
      setAsideWeaknesses: extraWeaknesses,
      remainingPool: pool.slice(cursor)
    };
  }

  function computeUpgradeDiff(prevDeck, nextDeck, store) {
    if (!prevDeck || !nextDeck) return null;
    const prevSlots = prevDeck.slots || {};
    const nextSlots = nextDeck.slots || {};
    const prevSide = prevDeck.sideSlots || {};
    const nextSide = nextDeck.sideSlots || {};
    const prevMeta = parseMeta(prevDeck.meta);
    const nextMeta = parseMeta(nextDeck.meta);

    const prevTabooMap =
      prevDeck.taboo_version && prevDeck.taboo_version !== "off"
        ? store.tabooByVerCode?.get(prevDeck.taboo_version)
        : null;
    const nextTabooMap =
      nextDeck.taboo_version && nextDeck.taboo_version !== "off"
        ? store.tabooByVerCode?.get(nextDeck.taboo_version)
        : null;

    const allCodes = new Set([...Object.keys(prevSlots), ...Object.keys(nextSlots)]);
    const removedPool = new Map();
    const addedPool = new Map();

    for (const code of allCodes) {
      const oldQ = Math.floor(Number(prevSlots[code]) || 0);
      const newQ = Math.floor(Number(nextSlots[code]) || 0);
      if (oldQ > newQ) removedPool.set(code, oldQ - newQ);
      else if (newQ > oldQ) addedPool.set(code, newQ - oldQ);
    }

    const upgraded = [];
    const added = [];
    const removed = [];
    const custChanges = [];
    let netXpSpent = 0;

    // 1. Match same-name cards removed vs added (upgrading lower level to higher level)
    for (const [newCode, newNeed] of Array.from(addedPool.entries())) {
      const newCard = store.cardByCode.get(newCode);
      if (!newCard) continue;
      const newTitle = String(newCard.real_name || newCard.name || newCode).toLowerCase();
      let remaining = newNeed;

      for (const [oldCode, oldAvail] of Array.from(removedPool.entries())) {
        if (remaining <= 0 || oldAvail <= 0) continue;
        const oldCard = store.cardByCode.get(oldCode);
        if (!oldCard) continue;
        const oldTitle = String(oldCard.real_name || oldCard.name || oldCode).toLowerCase();
        if (oldTitle !== newTitle) continue;

        const pairs = Math.min(remaining, oldAvail);
        const oldXp = getEffectiveCardXp(oldCard, prevTabooMap?.get(oldCode), prevMeta);
        const newXp = getEffectiveCardXp(newCard, nextTabooMap?.get(newCode), nextMeta);
        const perCopyDelta = Math.max(1, newXp - oldXp) * (newCard.exceptional ? 2 : 1);
        const cost = newCard.myriad ? perCopyDelta : perCopyDelta * pairs;
        netXpSpent += cost;

        upgraded.push({
          fromCode: oldCode,
          toCode: newCode,
          name: newCard.name || newCard.real_name || newCode,
          fromXp: oldXp,
          toXp: newXp,
          qty: pairs,
          xpCost: cost
        });

        remaining -= pairs;
        addedPool.set(newCode, remaining);
        removedPool.set(oldCode, oldAvail - pairs);
      }
    }

    // 2. Remaining purely added cards
    for (const [code, qty] of addedPool.entries()) {
      if (qty <= 0) continue;
      const card = store.cardByCode.get(code);
      if (!card) continue;
      const effXp = getEffectiveCardXp(card, nextTabooMap?.get(code), nextMeta);
      const isWeakOrSig = card.code === "01000" || card.subtype_code === "basicweakness" || card.subtype_code === "weakness";
      const unitCost = isWeakOrSig ? 0 : Math.max(1, effXp) * (card.exceptional ? 2 : 1);
      const cost = card.myriad ? unitCost : unitCost * qty;
      netXpSpent += cost;
      added.push({
        code,
        name: card.name || card.real_name || code,
        xp: effXp,
        qty,
        xpCost: cost
      });
    }

    // 3. Remaining purely removed cards
    for (const [code, qty] of removedPool.entries()) {
      if (qty <= 0) continue;
      const card = store.cardByCode.get(code);
      removed.push({
        code,
        name: card ? (card.name || card.real_name || code) : code,
        xp: card ? getEffectiveCardXp(card, prevTabooMap?.get(code), prevMeta) : 0,
        qty
      });
    }

    // 4. Customizable cards present in both decks whose checkboxes increased
    for (const code of allCodes) {
      const oldQ = Math.floor(Number(prevSlots[code]) || 0);
      const newQ = Math.floor(Number(nextSlots[code]) || 0);
      if (oldQ <= 0 || newQ <= 0) continue;
      const card = store.cardByCode.get(code);
      if (!card || !Array.isArray(card.customization_options)) continue;
      const oldCust = getCustomizationXp(card, prevMeta);
      const newCust = getCustomizationXp(card, nextMeta);
      if (oldCust !== newCust) {
        const delta = Math.max(0, newCust - oldCust);
        netXpSpent += delta;
        custChanges.push({
          code,
          name: card.name || code,
          fromXp: oldCust,
          toXp: newCust,
          xpCost: delta
        });
      }
    }

    // 5. Side deck changes
    const sideChanges = [];
    for (const code of new Set([...Object.keys(prevSide), ...Object.keys(nextSide)])) {
      const oldQ = Math.floor(Number(prevSide[code]) || 0);
      const newQ = Math.floor(Number(nextSide[code]) || 0);
      if (oldQ !== newQ) {
        const card = store.cardByCode.get(code);
        sideChanges.push({
          code,
          name: card ? (card.name || card.real_name || code) : code,
          delta: newQ - oldQ,
          from: oldQ,
          to: newQ
        });
      }
    }

    return {
      upgraded,
      added,
      removed,
      custChanges,
      sideChanges,
      netXpSpent
    };
  }

  const api = {
    PACK_PRESETS,
    FACTION_LABELS,
    SLOT_KEYS,
    parseMeta,
    parseCustomizationMeta,
    encodeCustomizationMap,
    getCustomizationXp,
    getInvestigatorSelectionSpecs,
    getParallelVariantFor,
    getEffectiveInvestigatorFront,
    getEffectiveInvestigatorBack,
    getRequiredDeckSize,
    getSignatureCodeSet,
    isSignatureCardFor,
    cardMatchesSingleOption,
    evaluateCardAccess,
    getCardDeckLimit,
    countsTowardDeckSize,
    getPoolSetFromMeta,
    isCardInPackPool,
    getEffectiveCardXp,
    validateDeckLocal,
    analyzeCardOutput,
    computeDeckDiagnostics,
    hypergeomAtLeastOne,
    computeOpeningProbabilities,
    simulateOpeningHand,
    applyMulligan,
    computeUpgradeDiff
  };

  root.ArkhamDeckRules = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

/* ==========================================================================
   Arkham Library — Shared Advanced Filters & Sorters
   Compatible with classic <script> (file://) and CommonJS (Node tests).
   ========================================================================== */
(function (root) {
  "use strict";

  const TRAIT_NORMALIZE_MAP = {
    "任務": "任务",
    "專家": "专家",
    "法術": "法术",
    "道具": "道具",
    "書籍": "书籍",
    "武器": "武器"
  };

  const SLOT_OPTIONS = [
    { value: "", label: "全部槽位" },
    { value: "none", label: "无槽位" },
    { value: "hand", label: "手部 (单手/双手)" },
    { value: "hand_x1", label: "单手 (手部 x1)" },
    { value: "hand_x2", label: "双手 (手部 x2)" },
    { value: "arcane", label: "法术 (单/双槽)" },
    { value: "arcane_x1", label: "单法术 (法术 x1)" },
    { value: "arcane_x2", label: "双法术 (法术 x2)" },
    { value: "ally", label: "盟友" },
    { value: "body", label: "身体" },
    { value: "accessory", label: "饰品" },
    { value: "tarot", label: "塔罗" },
    { value: "head", label: "头部" }
  ];

  const COST_OPTIONS = [
    { value: "", label: "全部费用" },
    { value: "0", label: "0 费" },
    { value: "1", label: "1 费" },
    { value: "2", label: "2 费" },
    { value: "3", label: "3 费" },
    { value: "4+", label: "4 费及以上" },
    { value: "X", label: "X (可变费用)" },
    { value: "none", label: "无费用 (技能/调查员等)" }
  ];

  function normalizeTraitToken(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    if (TRAIT_NORMALIZE_MAP[s]) s = TRAIT_NORMALIZE_MAP[s];
    return s;
  }

  function parseTraits(card) {
    if (!card) return { zh: [], en: [], keySet: new Set() };
    if (card._parsedTraits) return card._parsedTraits;

    const zhRaw = String(card.traits || "");
    const enRaw = String(card.real_traits || "");
    const zh = [];
    const en = [];
    const seenZh = new Set();
    const seenEn = new Set();
    const keySet = new Set();

    for (const part of zhRaw.split(/[.。．、/]+/)) {
      const t = normalizeTraitToken(part);
      if (t && !seenZh.has(t)) {
        seenZh.add(t);
        zh.push(t);
        keySet.add(t.toLowerCase());
      }
    }

    for (const part of enRaw.split(/[.。]+/)) {
      const t = String(part || "").trim();
      if (t) {
        const low = t.toLowerCase();
        if (!seenEn.has(low)) {
          seenEn.add(low);
          en.push(t);
          keySet.add(low);
        }
      }
    }

    const parsed = { zh, en, keySet };
    card._parsedTraits = parsed;
    return parsed;
  }

  function buildTraitIndex(cards) {
    const map = new Map();
    for (const card of cards || []) {
      const { zh, en } = parseTraits(card);
      const list = zh.length ? zh : en;
      for (let i = 0; i < list.length; i++) {
        const display = list[i];
        const key = display.toLowerCase();
        let entry = map.get(key);
        if (!entry) {
          entry = { trait: display, count: 0, en: en[i] || "" };
          map.set(key, entry);
        }
        entry.count += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.trait.localeCompare(b.trait, "zh-CN");
    });
  }

  function matchesTraits(card, traitFilter) {
    if (!traitFilter) return true;
    const include = Array.isArray(traitFilter.include) ? traitFilter.include : [];
    const exclude = Array.isArray(traitFilter.exclude) ? traitFilter.exclude : [];
    const mode = traitFilter.mode === "OR" ? "OR" : "AND";
    if (!include.length && !exclude.length) return true;

    const { keySet } = parseTraits(card);
    const hasTrait = (q) => keySet.has(normalizeTraitToken(q).toLowerCase());

    for (const ex of exclude) {
      if (ex && hasTrait(ex)) return false;
    }
    if (!include.length) return true;
    if (mode === "OR") {
      return include.some((inc) => inc && hasTrait(inc));
    }
    return include.every((inc) => !inc || hasTrait(inc));
  }

  function getCommitIcons(card) {
    if (!card || card.type_code === "investigator") {
      return { willpower: 0, intellect: 0, combat: 0, agility: 0, wild: 0, total: 0 };
    }
    const willpower = Number(card.skill_willpower) || 0;
    const intellect = Number(card.skill_intellect) || 0;
    const combat = Number(card.skill_combat) || 0;
    const agility = Number(card.skill_agility) || 0;
    const wild = Number(card.skill_wild) || 0;
    return {
      willpower,
      intellect,
      combat,
      agility,
      wild,
      total: willpower + intellect + combat + agility + wild
    };
  }

  function matchesSkillIcons(card, iconFilter) {
    if (!iconFilter) return true;
    const minW = Number(iconFilter.willpower) || 0;
    const minI = Number(iconFilter.intellect) || 0;
    const minC = Number(iconFilter.combat) || 0;
    const minA = Number(iconFilter.agility) || 0;
    const minWild = Number(iconFilter.wild) || 0;
    const minTotal = Number(iconFilter.total) || 0;
    const wildCountsAsSkill = Boolean(iconFilter.wildCountsAsSkill);

    if (minW <= 0 && minI <= 0 && minC <= 0 && minA <= 0 && minWild <= 0 && minTotal <= 0) {
      return true;
    }
    if (!card || card.type_code === "investigator") return false;

    const icons = getCommitIcons(card);
    if (icons.total < minTotal) return false;
    if (icons.wild < minWild) return false;

    if (!wildCountsAsSkill) {
      return (
        icons.willpower >= minW &&
        icons.intellect >= minI &&
        icons.combat >= minC &&
        icons.agility >= minA
      );
    }

    const deficit =
      Math.max(0, minW - icons.willpower) +
      Math.max(0, minI - icons.intellect) +
      Math.max(0, minC - icons.combat) +
      Math.max(0, minA - icons.agility);
    return deficit <= icons.wild;
  }

  function parseSlotTags(card) {
    if (!card) return ["none"];
    if (card._slotTags) return card._slotTags;

    const rawZh = String(card.slot || "").trim();
    const rawEn = String(card.real_slot || "").trim().toLowerCase();
    if (!rawZh && !rawEn) {
      card._slotTags = ["none"];
      return card._slotTags;
    }

    const tags = new Set();
    const add = (t) => tags.add(t);

    const parts = rawZh ? rawZh.split(/[.。]+/).map((s) => s.trim()).filter(Boolean) : [];
    for (const part of parts) {
      if (part.includes("手部")) {
        add("hand");
        add(/x\s*2|×\s*2|双手/i.test(part) ? "hand_x2" : "hand_x1");
      } else if (part.includes("法术")) {
        add("arcane");
        add(/x\s*2|×\s*2|双法术/i.test(part) ? "arcane_x2" : "arcane_x1");
      } else if (part.includes("盟友")) {
        add("ally");
      } else if (part.includes("身体")) {
        add("body");
      } else if (part.includes("饰品")) {
        add("accessory");
      } else if (part.includes("塔罗")) {
        add("tarot");
      } else if (part.includes("头部")) {
        add("head");
      }
    }

    if (!tags.size && rawEn) {
      for (const part of rawEn.split(/[.]+/).map((s) => s.trim()).filter(Boolean)) {
        if (part.includes("hand")) {
          add("hand");
          add(part.includes("x2") ? "hand_x2" : "hand_x1");
        } else if (part.includes("arcane")) {
          add("arcane");
          add(part.includes("x2") ? "arcane_x2" : "arcane_x1");
        } else if (part.includes("ally")) add("ally");
        else if (part.includes("body")) add("body");
        else if (part.includes("accessory")) add("accessory");
        else if (part.includes("tarot")) add("tarot");
        else if (part.includes("head")) add("head");
      }
    }

    card._slotTags = tags.size ? Array.from(tags) : ["none"];
    return card._slotTags;
  }

  function matchesSingleSlot(tags, slotToken) {
    if (!slotToken) return true;
    return tags.includes(slotToken);
  }

  function matchesSlot(card, slotFilter) {
    if (!slotFilter) return true;
    if (Array.isArray(slotFilter)) {
      const active = slotFilter.filter(Boolean);
      if (!active.length) return true;
      const tags = parseSlotTags(card);
      return active.some((s) => matchesSingleSlot(tags, s));
    }
    return matchesSingleSlot(parseSlotTags(card), slotFilter);
  }

  function matchesSingleCost(card, costToken) {
    if (!costToken) return true;
    const cost = card ? card.cost : undefined;
    if (costToken === "X") return cost === -2;
    if (costToken === "none") return cost === undefined || cost === null;
    if (costToken === "4+") return typeof cost === "number" && cost >= 4;
    return typeof cost === "number" && cost === Number(costToken);
  }

  function matchesCost(card, costFilter) {
    if (!costFilter) return true;
    if (Array.isArray(costFilter)) {
      const active = costFilter.filter(Boolean);
      if (!active.length) return true;
      return active.some((c) => matchesSingleCost(card, c));
    }
    return matchesSingleCost(card, costFilter);
  }

  function matchesSingleXp(effXp, xpToken) {
    if (!xpToken) return true;
    if (xpToken === "none") return effXp === undefined || effXp === null;
    if (xpToken === "1-5") return typeof effXp === "number" && effXp >= 1 && effXp <= 5;
    return effXp === Number(xpToken);
  }

  function matchesXp(card, xpFilter, effectiveXp) {
    const effXp = arguments.length >= 3 ? effectiveXp : (card ? card.xp : undefined);
    if (!xpFilter) return true;
    if (Array.isArray(xpFilter)) {
      const active = xpFilter.filter(Boolean);
      if (!active.length) return true;
      return active.some((x) => matchesSingleXp(effXp, x));
    }
    return matchesSingleXp(effXp, xpFilter);
  }

  function matchesSingleFaction(card, factionToken) {
    if (!factionToken) return true;
    if (!card) return false;
    if (factionToken === "__dual__") return Boolean(card.faction2_code);
    return (
      card.faction_code === factionToken ||
      card.faction2_code === factionToken ||
      card.faction3_code === factionToken
    );
  }

  function matchesFactions(card, factionFilter) {
    if (!factionFilter) return true;
    if (Array.isArray(factionFilter)) {
      const active = factionFilter.filter(Boolean);
      if (!active.length) return true;
      return active.some((f) => matchesSingleFaction(card, f));
    }
    return matchesSingleFaction(card, factionFilter);
  }

  function matchesKeywords(card, keywordFilter) {
    if (!keywordFilter) return true;
    const allKw = (card && card._allKw) || [];
    if (Array.isArray(keywordFilter)) {
      const active = keywordFilter.filter(Boolean);
      if (!active.length) return true;
      return active.some((k) => allKw.includes(k));
    }
    return allKw.includes(keywordFilter);
  }

  function matchesCodeList(codeValue, selectedFilter) {
    if (!selectedFilter) return true;
    if (Array.isArray(selectedFilter)) {
      const active = selectedFilter.filter(Boolean);
      if (!active.length) return true;
      return active.includes(codeValue);
    }
    return codeValue === selectedFilter;
  }

  function isWeaknessCard(card) {
    return Boolean(
      card &&
        (card.code === "01000" ||
          card.subtype_code === "weakness" ||
          card.subtype_code === "basicweakness")
    );
  }

  function isCurseOrWeaknessCard(card) {
    return isWeaknessCard(card);
  }

  function buildExclusiveCodeSet(cards) {
    const set = new Set();
    for (const c of cards || []) {
      if (!c || c.type_code !== "investigator") continue;
      const reqCards = c.deck_requirements && c.deck_requirements.card;
      if (reqCards && typeof reqCards === "object") {
        for (const [k, v] of Object.entries(reqCards)) {
          if (k) set.add(String(k));
          if (v && typeof v === "object") {
            for (const subCode of Object.keys(v)) {
              if (subCode) set.add(String(subCode));
            }
          }
        }
      }
    }
    return set;
  }

  const LINKED_EXCLUSIVE_CODE_RE = /^(?:0801[1-4]b|03009b|06015[ab]|10005b|90052b)$/i;

  function isExclusiveCard(card, exclusiveCodeSet) {
    if (!card || card.type_code === "investigator") return false;
    const restInv = card.restrictions && card.restrictions.investigator;
    if (restInv && typeof restInv === "object" && Object.keys(restInv).length > 0) {
      return true;
    }
    const code = String(card.code || "");
    if (exclusiveCodeSet && exclusiveCodeSet.has(code)) return true;
    if (card.duplicate_of_code && exclusiveCodeSet && exclusiveCodeSet.has(String(card.duplicate_of_code))) {
      return true;
    }
    if (card.alternate_of_code && exclusiveCodeSet && exclusiveCodeSet.has(String(card.alternate_of_code))) {
      return true;
    }
    if (LINKED_EXCLUSIVE_CODE_RE.test(code)) return true;
    return false;
  }

  function getLatestDedupGroupKey(card, getEffectiveXp) {
    if (!card || card.is_encounter) return null;
    const normName = String(card.real_name || card.name || "").trim().toLowerCase();
    if (!normName) return null;
    const normSub = String(card.real_subname || card.subname || "").trim().toLowerCase();
    const xpVal = getEffectiveXp ? getEffectiveXp(card) : card.xp;
    const xpKey = typeof xpVal === "number" ? String(xpVal) : "none";
    const factionsKey = [card.faction_code || "", card.faction2_code || "", card.faction3_code || ""].join(",");
    const isPar = card.cycle_code === "parallel" ? "par" : "std";
    const alphaSuffix = /^\d+[a-z]$/i.test(String(card.code || ""))
      ? String(card.code).slice(-1).toLowerCase()
      : "";
    return `${normName}||${normSub}||${xpKey}||${factionsKey}||${card.type_code || ""}||${isPar}||${alphaSuffix}`;
  }

  function isNewerCardPrinting(candidate, incumbent, packByCode) {
    const candPromo = candidate.cycle_code === "promotional" || candidate._origCycleCode === "promotional" ? 1 : 0;
    const incPromo = incumbent.cycle_code === "promotional" || incumbent._origCycleCode === "promotional" ? 1 : 0;
    if (candPromo !== incPromo) return candPromo < incPromo;

    const pCand = packByCode && candidate.pack_code ? packByCode.get(candidate.pack_code) : null;
    const pInc = packByCode && incumbent.pack_code ? packByCode.get(incumbent.pack_code) : null;
    const dCand = String((pCand && pCand.date_release) || "");
    const dInc = String((pInc && pInc.date_release) || "");
    if (dCand !== dInc) return dCand > dInc;

    const cCand = String(candidate.code || "").padStart(8, "0");
    const cInc = String(incumbent.code || "").padStart(8, "0");
    return cCand > cInc;
  }

  function deduplicateLatestCards(cards, opts) {
    if (!Array.isArray(cards) || cards.length <= 1) return Array.isArray(cards) ? cards.slice() : [];
    const packByCode = opts && opts.packByCode ? opts.packByCode : null;
    const getEffectiveXp = opts && opts.getEffectiveXp ? opts.getEffectiveXp : null;
    const winnerByKey = new Map();

    for (const card of cards) {
      const key = getLatestDedupGroupKey(card, getEffectiveXp);
      if (!key) continue;
      const prev = winnerByKey.get(key);
      if (!prev || isNewerCardPrinting(card, prev, packByCode)) {
        winnerByKey.set(key, card);
      }
    }

    return cards.filter((card) => {
      const key = getLatestDedupGroupKey(card, getEffectiveXp);
      if (!key) return true;
      return winnerByKey.get(key) === card;
    });
  }

  function compareCards(a, b, sortMode, ctx) {
    const getEffectiveXp = ctx && ctx.getEffectiveXp
      ? ctx.getEffectiveXp
      : (c) => c.xp;
    const getUsageRate = ctx && ctx.getUsageRate
      ? ctx.getUsageRate
      : () => -1;

    if (ctx && ctx.weaknessesLast) {
      const wa = isWeaknessCard(a) ? 1 : 0;
      const wb = isWeaknessCard(b) ? 1 : 0;
      if (wa !== wb) return wa - wb;
    }

    if (sortMode === "name_zh") {
      const cmp = String(a.name || a.real_name || "").localeCompare(
        String(b.name || b.real_name || ""),
        "zh-CN"
      );
      if (cmp !== 0) return cmp;
    } else if (sortMode === "xp_asc" || sortMode === "xp_desc") {
      const xa = getEffectiveXp(a);
      const xb = getEffectiveXp(b);
      const na = typeof xa === "number" ? xa : -1;
      const nb = typeof xb === "number" ? xb : -1;
      if (na !== nb) return sortMode === "xp_asc" ? na - nb : nb - na;
    } else if (sortMode === "cost_asc" || sortMode === "cost_desc") {
      const normCost = (c, asc) => {
        if (typeof c.cost !== "number") return asc ? 999 : -999;
        if (c.cost === -2) return asc ? 998 : -998;
        return c.cost;
      };
      const ca = normCost(a, sortMode === "cost_asc");
      const cb = normCost(b, sortMode === "cost_asc");
      if (ca !== cb) return sortMode === "cost_asc" ? ca - cb : cb - ca;
    } else if (
      sortMode === "icons_desc" ||
      sortMode === "icon_willpower_desc" ||
      sortMode === "icon_intellect_desc" ||
      sortMode === "icon_combat_desc" ||
      sortMode === "icon_agility_desc" ||
      sortMode === "icon_wild_desc"
    ) {
      const key = sortMode === "icons_desc" ? "total" : sortMode.slice(5, -5);
      const ia = getCommitIcons(a)[key] || 0;
      const ib = getCommitIcons(b)[key] || 0;
      if (ia !== ib) return ib - ia;
      const ta = getCommitIcons(a).total;
      const tb = getCommitIcons(b).total;
      if (ta !== tb) return tb - ta;
    } else if (sortMode === "usage_desc") {
      const ua = getUsageRate(a);
      const ub = getUsageRate(b);
      if (ua !== ub) return ub - ua;
    }
    return String(a.code).localeCompare(String(b.code));
  }

  function normalizeTabooSigText(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function groupTabooEntries(entries, cardByCode) {
    if (!Array.isArray(entries) || !entries.length) return [];
    const lookup = (code) => {
      if (!cardByCode) return null;
      if (typeof cardByCode.get === "function") return cardByCode.get(code) || null;
      return cardByCode[code] || null;
    };

    const groupsMap = new Map();
    for (const entry of entries) {
      if (!entry || !entry.code) continue;
      const base = lookup(entry.code) || entry;
      const normName = String(base.real_name || base.name || entry.real_name || entry.name || entry.code)
        .trim()
        .toLowerCase();
      const normSub = String(base.real_subname || base.subname || entry.subname || "")
        .trim()
        .toLowerCase();
      const factionsKey = [
        base.faction_code || entry.faction_code || "",
        base.faction2_code || "",
        base.faction3_code || ""
      ].join(",");
      const typeKey = String(base.type_code || entry.type_code || "");
      const xpKey = typeof base.xp === "number" ? String(base.xp) : "none";
      const limitKey = entry.deck_limit !== undefined && entry.deck_limit !== null ? String(entry.deck_limit) : "";
      const tabooXpKey = typeof entry.taboo_xp === "number" ? String(entry.taboo_xp) : "";
      const excKey = entry.exceptional ? "1" : "";
      const changeKey = normalizeTabooSigText(entry.taboo_text_change || entry.real_taboo_text_change || "");
      const bodyKey = normalizeTabooSigText(entry.text_md_tpl || entry.text || "");

      const groupKey = [
        normName,
        normSub,
        factionsKey,
        typeKey,
        xpKey,
        limitKey,
        tabooXpKey,
        excKey,
        changeKey,
        bodyKey
      ].join("||");

      let grp = groupsMap.get(groupKey);
      if (!grp) {
        grp = [];
        groupsMap.set(groupKey, grp);
      }
      grp.push(entry);
    }

    const result = [];
    for (const grpEntries of groupsMap.values()) {
      const sorted = grpEntries.slice().sort((a, b) =>
        String(a.code).padStart(8, "0").localeCompare(String(b.code).padStart(8, "0"))
      );
      const primary =
        sorted.find((e) => {
          const c = lookup(e.code);
          return Boolean(c && c.img);
        }) || sorted[0];
      const codes = [];
      for (const e of sorted) {
        if (!codes.includes(e.code)) codes.push(e.code);
      }
      result.push({
        entry: primary,
        entries: sorted,
        codes
      });
    }
    return result;
  }

  const api = {
    SLOT_OPTIONS,
    COST_OPTIONS,
    normalizeTraitToken,
    parseTraits,
    buildTraitIndex,
    matchesTraits,
    getCommitIcons,
    matchesSkillIcons,
    parseSlotTags,
    matchesSlot,
    matchesCost,
    matchesXp,
    matchesFactions,
    matchesKeywords,
    matchesCodeList,
    isWeaknessCard,
    isCurseOrWeaknessCard,
    buildExclusiveCodeSet,
    isExclusiveCard,
    deduplicateLatestCards,
    compareCards,
    groupTabooEntries
  };

  root.ArkhamFilters = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

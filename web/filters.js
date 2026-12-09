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

  function matchesSlot(card, slotFilter) {
    if (!slotFilter) return true;
    const tags = parseSlotTags(card);
    return tags.includes(slotFilter);
  }

  function matchesCost(card, costFilter) {
    if (!costFilter) return true;
    const cost = card ? card.cost : undefined;
    if (costFilter === "X") return cost === -2;
    if (costFilter === "none") return cost === undefined || cost === null;
    if (costFilter === "4+") return typeof cost === "number" && cost >= 4;
    return typeof cost === "number" && cost === Number(costFilter);
  }

  function isWeaknessCard(card) {
    return Boolean(
      card &&
        (card.code === "01000" ||
          card.subtype_code === "weakness" ||
          card.subtype_code === "basicweakness")
    );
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
    isWeaknessCard,
    compareCards
  };

  root.ArkhamFilters = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

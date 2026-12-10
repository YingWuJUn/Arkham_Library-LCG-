#!/usr/bin/env node
/**
 * Offline deck-rule bridge for scripts and AI agents.
 *
 * Runs the same rule code the web deck builder uses (web/deck_rules.js) against
 * web/data-bundle.js, so it works on a plain clone without the game client.
 * The client's own engine (tools/deck_validator.mjs) stays the authority when present.
 *
 * Reads one JSON object from stdin, writes one JSON object to stdout.
 *   node tools/deck_rules_cli.mjs validate   { "deck": {...} }
 *   node tools/deck_rules_cli.mjs upgrade    { "prev": {...}, "next": {...} }
 *   node tools/deck_rules_cli.mjs legal      { "investigator_code": "01001", "meta": {...}, "taboo_version": "2.5" }
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIB_ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const rules = require(path.join(LIB_ROOT, "web", "deck_rules.js"));

function loadStore() {
  const bundleCode = fs.readFileSync(path.join(LIB_ROOT, "web", "data-bundle.js"), "utf8");
  const ctx = { window: {} };
  vm.runInNewContext(bundleCode, ctx, { filename: "data-bundle.js" });
  const d = ctx.window.ARKHAM_DATA;

  const cardByCode = new Map();
  for (const c of d.cards) cardByCode.set(c.code, c);

  const tabooByVerCode = new Map();
  const verById = new Map();
  for (const v of d.taboo.versions) {
    verById.set(v.id, v.name);
    tabooByVerCode.set(v.name, new Map());
  }
  for (const e of d.taboo.entries) {
    const ver = e.taboo_version || verById.get(e.taboo_set_id);
    if (ver && tabooByVerCode.has(ver)) tabooByVerCode.get(ver).set(e.code, e);
  }

  return {
    cards: d.cards,
    cardByCode,
    tabooVersions: d.taboo.versions,
    tabooByVerCode,
    allInvestigators: d.cards.filter((c) => c.type_code === "investigator"),
  };
}

function normalizeDeck(raw, store) {
  const src = raw && typeof raw === "object" ? raw : {};
  const deck = { ...src };
  // Accept the client's numeric taboo_id as well as the library's taboo_version name.
  if (!deck.taboo_version && deck.taboo_id != null) {
    const hit = store.tabooVersions.find((v) => Number(v.id) === Number(deck.taboo_id));
    if (hit) deck.taboo_version = hit.name;
  }
  return deck;
}

function main() {
  const cmd = (process.argv[2] || "").trim();
  const rawInput = fs.readFileSync(0, "utf8").trim();
  const payload = rawInput ? JSON.parse(rawInput) : {};
  const store = loadStore();

  if (cmd === "validate") {
    const deck = normalizeDeck(payload.deck || payload, store);
    return { ok: true, validation: rules.validateDeckLocal(deck, store) };
  }

  if (cmd === "upgrade") {
    const prev = normalizeDeck(payload.prev, store);
    const next = normalizeDeck(payload.next, store);
    return { ok: true, upgrade: rules.computeUpgradeDiff(prev, next, store) };
  }

  if (cmd === "legal") {
    const deck = normalizeDeck(payload.deck || payload, store);
    const base = store.cardByCode.get(deck.investigator_code);
    const invCard = rules.getEffectiveInvestigatorBack(deck, store) || base;
    if (!base || !invCard || invCard.type_code !== "investigator") {
      return { ok: false, error: `Unknown investigator code: ${deck.investigator_code}` };
    }
    const metaObj = rules.parseMeta(deck.meta);
    const poolSet = rules.getPoolSetFromMeta(metaObj);
    const tabooMap =
      deck.taboo_version && deck.taboo_version !== "off" ? store.tabooByVerCode.get(deck.taboo_version) : null;

    const codes = [];
    for (const card of store.cards) {
      if (card.is_encounter || card.type_code === "investigator") continue;
      const tabooEntry = tabooMap ? tabooMap.get(card.code) : null;
      const access = rules.evaluateCardAccess(card, invCard, metaObj, tabooEntry);
      if (!access || !access.allowed) continue;
      if (!rules.isCardInPackPool(card, poolSet, invCard)) continue;
      codes.push(card.code);
    }
    return { ok: true, investigator_code: base.code, codes };
  }

  return { ok: false, error: `Unknown command: ${cmd || "(none)"}` };
}

let result;
try {
  result = main();
} catch (err) {
  result = { ok: false, error: err && err.message ? err.message : String(err) };
}
process.stdout.write(JSON.stringify(result) + "\n");

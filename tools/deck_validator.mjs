#!/usr/bin/env node
/**
 * Read-only wrapper around the ArkhamUI client's built-in deck validation engine
 * (game/assets/build-engine/engine.js) for ArkhamLibrary's local server mode.
 *
 * Reads JSON payload from stdin, writes UTF-8 JSON to stdout.
 * Usage:
 *   node tools/deck_validator.mjs check
 *   node tools/deck_validator.mjs validate
 *   node tools/deck_validator.mjs upgrade
 *   node tools/deck_validator.mjs access
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LIB_ROOT = path.resolve(__dirname, "..");
const DEFAULT_ASSETS_DIR = path.resolve(LIB_ROOT, "..", "ArkhamUI-New-win64", "game", "assets");

function resolveAssetsDir() {
  const custom = process.env.ARKHAM_CLIENT_ASSETS;
  return custom ? path.resolve(custom) : DEFAULT_ASSETS_DIR;
}

function getEngineFiles(assetsDir) {
  return {
    engine: path.join(assetsDir, "build-engine", "engine.js"),
    version: path.join(assetsDir, "build-data", "version-zh-cn.json"),
    metadata: path.join(assetsDir, "build-data", "metadata-zh-cn.json"),
    cards: path.join(assetsDir, "build-data", "cards-zh-cn.json"),
  };
}

function checkAvailability(assetsDir) {
  const files = getEngineFiles(assetsDir);
  const missing = Object.entries(files)
    .filter(([, p]) => !fs.existsSync(p))
    .map(([k, p]) => `${k}: ${p}`);
  return {
    ok: missing.length === 0,
    available: missing.length === 0,
    assetsDir,
    missing,
  };
}

function readStdinUtf8() {
  return fs.readFileSync(0, "utf8");
}

function normalizeDeckForEngine(rawDeck, tabooIdByName) {
  const src = rawDeck && typeof rawDeck === "object" ? rawDeck : {};
  const cleanSlots = (obj) => {
    const out = {};
    if (obj && typeof obj === "object") {
      for (const [k, v] of Object.entries(obj)) {
        const n = Number(v);
        if (k && Number.isFinite(n) && n > 0) {
          out[String(k)] = Math.floor(n);
        }
      }
    }
    return out;
  };

  const out = {
    name: String(src.name || "Untitled Deck"),
    investigator_code: String(src.investigator_code || ""),
    slots: cleanSlots(src.slots),
  };

  const sideSlots = cleanSlots(src.sideSlots);
  if (Object.keys(sideSlots).length > 0) {
    out.sideSlots = sideSlots;
  }

  const ignoreSlots = cleanSlots(src.ignoreDeckLimitSlots);
  if (Object.keys(ignoreSlots).length > 0) {
    out.ignoreDeckLimitSlots = ignoreSlots;
  }

  if (src.taboo_id != null && src.taboo_id !== "") {
    const tid = Number(src.taboo_id);
    if (Number.isFinite(tid) && tid > 0) {
      out.taboo_id = tid;
    }
  } else if (src.taboo_version && src.taboo_version !== "off") {
    const mapped = tabooIdByName.get(String(src.taboo_version));
    if (mapped != null) {
      out.taboo_id = mapped;
    }
  }

  if (src.xp_spent != null && Number.isFinite(Number(src.xp_spent))) {
    out.xp_spent = Number(src.xp_spent);
  }
  if (src.xp_adjustment != null && Number.isFinite(Number(src.xp_adjustment))) {
    out.xp_adjustment = Number(src.xp_adjustment);
  }

  if (src.meta != null) {
    if (typeof src.meta === "string") {
      if (src.meta.trim()) out.meta = src.meta;
    } else if (typeof src.meta === "object") {
      const cleanedMeta = {};
      for (const [k, v] of Object.entries(src.meta)) {
        if (v !== undefined && v !== null && v !== "") {
          cleanedMeta[k] = v;
        }
      }
      if (Object.keys(cleanedMeta).length > 0) {
        out.meta = JSON.stringify(cleanedMeta);
      }
    }
  }

  return out;
}

async function createEngine(assetsDir) {
  const files = getEngineFiles(assetsDir);
  const engineCode = fs.readFileSync(files.engine, "utf8");
  const versionText = fs.readFileSync(files.version, "utf8");
  const metadataText = fs.readFileSync(files.metadata, "utf8");
  const cardsText = fs.readFileSync(files.cards, "utf8");

  const tabooIdByName = new Map();
  try {
    const metaParsed = JSON.parse(metadataText);
    for (const row of metaParsed?.data?.taboo_set || []) {
      if (row && row.name && row.id != null) {
        tabooIdByName.set(String(row.name), Number(row.id));
      }
    }
  } catch {
    // Ignore optional metadata pre-parse errors; engine.init will report if malformed.
  }

  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    Intl,
    structuredClone,
    __hostCompare: (a, b) => String(a).localeCompare(String(b), "zh-CN"),
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(engineCode, ctx, { filename: "engine.js" });
  if (!ctx.BuildEngine || typeof ctx.BuildEngine.init !== "function") {
    throw new Error("BuildEngine failed to initialize from client engine.js");
  }
  await ctx.BuildEngine.init(versionText, metadataText, cardsText, "zh-cn");
  return { engine: ctx.BuildEngine, tabooIdByName };
}

async function main() {
  const cmd = (process.argv[2] || "check").trim();
  const assetsDir = resolveAssetsDir();
  const avail = checkAvailability(assetsDir);

  if (cmd === "check") {
    process.stdout.write(JSON.stringify(avail) + "\n");
    return;
  }

  if (!avail.available) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        error: "Client build-engine assets not found",
        missing: avail.missing,
      }) + "\n"
    );
    return;
  }

  let payload = {};
  const rawInput = readStdinUtf8().trim();
  if (rawInput) {
    payload = JSON.parse(rawInput);
  }

  const { engine, tabooIdByName } = await createEngine(assetsDir);

  if (cmd === "validate") {
    const deck = normalizeDeckForEngine(payload.deck || payload, tabooIdByName);
    const deckJson = JSON.stringify(deck);
    const validation = JSON.parse(engine.validate(deckJson));
    let summary = null;
    try {
      summary = JSON.parse(engine.summary(deckJson));
    } catch {
      summary = null;
    }
    process.stdout.write(JSON.stringify({ ok: true, validation, summary }) + "\n");
    return;
  }

  if (cmd === "upgrade") {
    const prev = normalizeDeckForEngine(payload.prev, tabooIdByName);
    const next = normalizeDeckForEngine(payload.next, tabooIdByName);
    const upgrade = JSON.parse(engine.upgrade(JSON.stringify(prev), JSON.stringify(next)));
    process.stdout.write(JSON.stringify({ ok: true, upgrade }) + "\n");
    return;
  }

  if (cmd === "access") {
    const deck = normalizeDeckForEngine(payload.deck || payload, tabooIdByName);
    const target = payload.target === "extraSlots" ? "extraSlots" : "slots";
    const access = JSON.parse(engine.access(JSON.stringify(deck), target));
    process.stdout.write(JSON.stringify({ ok: true, access }) + "\n");
    return;
  }

  process.stdout.write(
    JSON.stringify({ ok: false, error: `Unknown command: ${cmd}` }) + "\n"
  );
}

main().catch((err) => {
  process.stdout.write(
    JSON.stringify({
      ok: false,
      error: err && err.message ? err.message : String(err),
    }) + "\n"
  );
});

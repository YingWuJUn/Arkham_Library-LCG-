import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import {
  createApp,
  ROOT_DIR,
  readAppVersion,
  resolveArtDir,
  validateDecksPayload,
  readUserDecks,
  writeUserDecks,
} from "../server";

const require = createRequire(import.meta.url);
const filters = require(path.join(ROOT_DIR, "web", "filters.js"));
const rules = require(path.join(ROOT_DIR, "web", "deck_rules.js"));
const storeLib = require(path.join(ROOT_DIR, "web", "deck_store.js"));

function loadArkhamStore() {
  const bundleCode = fs.readFileSync(path.join(ROOT_DIR, "web", "data-bundle.js"), "utf8");
  const ctx: { window: Record<string, any> } = { window: {} };
  vm.runInNewContext(bundleCode, ctx, { filename: "data-bundle.js" });
  const d = ctx.window.ARKHAM_DATA;

  const cardByCode = new Map<string, any>();
  const tabooByVerCode = new Map<string, Map<string, any>>();
  for (const c of d.cards) cardByCode.set(c.code, c);

  const verById = new Map<number, string>();
  for (const v of d.taboo.versions) {
    verById.set(v.id, v.name);
    tabooByVerCode.set(v.name, new Map());
  }
  for (const e of d.taboo.entries) {
    const vn = e.taboo_version || verById.get(e.taboo_set_id);
    if (vn && tabooByVerCode.has(vn)) {
      tabooByVerCode.get(vn)!.set(e.code, e);
    }
  }

  return {
    data: d,
    store: {
      cards: d.cards,
      cardByCode,
      tabooVersions: d.taboo.versions,
      tabooByVerCode,
    },
  };
}

test("filters, deck_rules, and deck_store core logic pass against data-bundle.js", () => {
  const { data: d, store } = loadArkhamStore();
  const { cardByCode } = store;

  // 1. Trait filters (AND / OR / NOT)
  const machete = cardByCode.get("01020");
  const colt = cardByCode.get("01016");
  assert.equal(filters.matchesTraits(machete, { include: ["武器", "近战"], exclude: [], mode: "AND" }), true);
  assert.equal(filters.matchesTraits(colt, { include: ["武器", "近战"], exclude: [], mode: "AND" }), false);
  assert.equal(filters.matchesTraits(colt, { include: ["枪械", "近战"], exclude: [], mode: "OR" }), true);
  assert.equal(filters.matchesTraits(machete, { include: ["武器"], exclude: ["近战"], mode: "AND" }), false);

  // 2. Skill icon matching & wild substitution
  const synthetic1 = {
    type_code: "asset",
    skill_willpower: 1,
    skill_intellect: 1,
    skill_combat: 0,
    skill_agility: 0,
    skill_wild: 1,
  };
  assert.equal(filters.matchesSkillIcons(synthetic1, { intellect: 2, wildCountsAsSkill: false }), false);
  assert.equal(filters.matchesSkillIcons(synthetic1, { intellect: 2, wildCountsAsSkill: true }), true);
  assert.equal(filters.matchesSkillIcons(synthetic1, { willpower: 2, intellect: 2, wildCountsAsSkill: true }), false);
  assert.equal(filters.matchesSkillIcons(cardByCode.get("01001"), { intellect: 1, wildCountsAsSkill: true }), false);

  // 3. Roland deck validation & hypergeometric probabilities
  const rolandDeck = {
    id: "d1",
    lineage_id: "l1",
    name: "Roland Tutorial",
    investigator_code: "01001",
    slots: {
      "01016": 2, "01020": 2, "01030": 2, "01033": 2, "01034": 2,
      "01037": 2, "01039": 2, "01022": 2, "01023": 2, "01025": 2,
      "01088": 2, "01089": 2, "01090": 2, "01091": 2, "01093": 2,
      "01006": 1, "01007": 1, "01101": 1,
    },
    sideSlots: {},
    taboo_version: "off",
    meta: { card_pool: "core,rcore,nat,har,win,jac,ste" },
  };
  const valOk = rules.validateDeckLocal(rolandDeck, store);
  assert.equal(valOk.valid, true, JSON.stringify(valOk.errors));
  assert.equal(valOk.stats.countedSize, 30);

  const pWeapon = rules.computeOpeningProbabilities(rolandDeck, store, { mode: "trait", value: "武器" });
  assert.equal(pWeapon.targetCount, 5);
  assert.equal(pWeapon.pFirst5 > 0.45 && pWeapon.pAfterMulligan > pWeapon.pFirst5, true);

  // 4. Import/Export & Lineage usage stats
  const clientJson = storeLib.toClientDeckJson(rolandDeck, store, false);
  assert.equal(clientJson.investigator_code, "01001");
  const parsed = storeLib.parseImportedDecks(JSON.stringify({ "my-key": clientJson }), store);
  assert.equal(parsed.decks.length, 1);

  // 5. 仅最新 (deduplicateLatestCards), 隐藏诅咒 (isCurseOrWeaknessCard), 隐藏专属 (isExclusiveCard)
  const packByCode = new Map<string, any>();
  for (const p of d.packs) packByCode.set(p.code, p);

  // Reprints of Vicious Blow (0 XP): 01025 (core), 01525 (rcore), 60119 (nat), 12025 (core_2026), 60169 (tom)
  const vicious0 = ["01025", "01525", "60119", "12025", "60169"].map((c) => cardByCode.get(c)).filter(Boolean);
  const vicious2 = cardByCode.get("02299"); // Vicious Blow (2 XP)
  const dedupVicious = filters.deduplicateLatestCards([...vicious0, vicious2], {
    packByCode,
    getEffectiveXp: (c: any) => c.xp,
  });
  assert.equal(dedupVicious.length, 2, "Should collapse all 0 XP Vicious Blow printings to 1 latest + keep 2 XP");
  assert.equal(dedupVicious[0].code, "60169", "Newest 0 XP Vicious Blow printing should win");
  assert.equal(dedupVicious[1].code, "02299", "2 XP Vicious Blow should remain separate");

  // Split-faction TCU cards with same name & XP (.45 Thompson 3 XP: 05186 Guardian vs 05187 Rogue) must NOT collapse
  const thompsons = [cardByCode.get("05186"), cardByCode.get("05187")].filter(Boolean);
  assert.equal(
    filters.deduplicateLatestCards(thompsons, { packByCode, getEffectiveXp: (c: any) => c.xp }).length,
    2,
    "Distinct faction variants with identical name and XP must both be preserved"
  );

  // Weakness / curse detection & Investigator exclusive detection
  const exclSet = filters.buildExclusiveCodeSet(d.cards);
  assert.equal(filters.isCurseOrWeaknessCard(cardByCode.get("01007")), true); // Cover Up (signature weakness)
  assert.equal(filters.isCurseOrWeaknessCard(cardByCode.get("01098")), true); // Paranoia (basic weakness)
  assert.equal(filters.isCurseOrWeaknessCard(cardByCode.get("01016")), false); // .45 Automatic

  assert.equal(filters.isExclusiveCard(cardByCode.get("01006"), exclSet), true); // Roland's .38 Special
  assert.equal(filters.isExclusiveCard(cardByCode.get("01506"), exclSet), true); // Revised Core Roland's .38 Special
  assert.equal(filters.isExclusiveCard(cardByCode.get("90030"), exclSet), true); // Parallel Advanced .38 Special
  assert.equal(filters.isExclusiveCard(cardByCode.get("01098"), exclSet), false); // Basic weakness is not investigator-exclusive
  assert.equal(filters.isExclusiveCard(cardByCode.get("01016"), exclSet), false); // Regular player card

  // Parallel investigator resolution
  const allInvestigators = d.cards.filter((c: any) => c.type_code === "investigator");
  const storeWithInvs = { ...store, allInvestigators };
  const rolandPar = rules.getParallelVariantFor("01001", storeWithInvs);
  assert.equal(rolandPar?.code, "90024");
  assert.equal(rules.getParallelVariantFor("60301", storeWithInvs), null);

  // 6. Multi-select filter matching (Slot, Cost, XP, Factions, Keywords, Code lists)
  const randallCho = cardByCode.get("60102"); // Ally, cost 2, 0 XP, Guardian
  const beatCop2 = cardByCode.get("01028");   // Ally, cost 4, 2 XP, Guardian
  assert.equal(filters.matchesSlot(colt, ["ally", "arcane"]), false);
  assert.equal(filters.matchesSlot(colt, ["ally", "hand_x1"]), true);
  assert.equal(filters.matchesSlot(randallCho, ["ally", "hand_x1"]), true);

  assert.equal(filters.matchesCost(colt, ["0", "1"]), false); // colt is cost 4
  assert.equal(filters.matchesCost(colt, ["2", "4+"]), true);
  assert.equal(filters.matchesCost(randallCho, ["2", "4+"]), true);

  assert.equal(filters.matchesXp(beatCop2, ["0", "1"]), false);
  assert.equal(filters.matchesXp(beatCop2, ["0", "2"]), true);
  assert.equal(filters.matchesXp(beatCop2, ["1-5"]), true);
  assert.equal(filters.matchesXp(cardByCode.get("01001"), ["none"]), true);

  assert.equal(filters.matchesFactions(colt, ["seeker", "mystic"]), false);
  assert.equal(filters.matchesFactions(colt, ["seeker", "guardian"]), true);
  assert.equal(filters.matchesFactions(cardByCode.get("05186"), []), true);

  const mockKwCard = { _allKw: ["fast", "hunter"] };
  assert.equal(filters.matchesKeywords(mockKwCard, ["aloof", "alert"]), false);
  assert.equal(filters.matchesKeywords(mockKwCard, ["aloof", "fast"]), true);

  assert.equal(filters.matchesCodeList("core", ["dwl", "ptc"]), false);
  assert.equal(filters.matchesCodeList("core", ["core", "dwl"]), true);
  assert.equal(filters.matchesCodeList("core", []), true);

  // 7. Taboo reprint deduplication / grouping (e.g. #01033 + #01533 Dr. Milan Christopher)
  const latestTabooVer = d.taboo.versions[d.taboo.versions.length - 1].name;
  const latestEntries = Array.from(store.tabooByVerCode.get(latestTabooVer)!.values());
  const groupedTaboo = filters.groupTabooEntries(latestEntries, cardByCode);
  assert.equal(groupedTaboo.length < latestEntries.length, true, "Grouped taboo count should merge duplicate reprints");
  const milanGroup = groupedTaboo.find((g: any) => g.codes.includes("01033"));
  assert.ok(milanGroup, "Dr. Milan Christopher should exist in latest taboo list");
  assert.equal(milanGroup.codes.includes("01533"), true, "#01033 and #01533 reprints should merge into one taboo card");
  assert.equal(milanGroup.entry.code, "01033");

  assert.equal(d.cards.length, 6047);
});

test("deck payload validation and Express HTTP endpoints work end-to-end", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arkham-test-"));
  const decksPath = path.join(tmpDir, "user_decks.json");

  try {
    assert.throws(() => validateDecksPayload({ decks: "not-an-array" }), /must be an array/);
    assert.deepEqual(readUserDecks(decksPath), { version: 1, updated_at: null, decks: [] });

    const sampleDeck = {
      id: "deck_test_1",
      name: "罗兰测试牌组",
      investigator_code: "01001",
      slots: { "01016": 2, "01020": 2 },
    };
    const writeRes = writeUserDecks(decksPath, { decks: [sampleDeck] });
    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.count, 1);

    const app = createApp({ decksFilePath: decksPath });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
    });

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      // Root redirect check
      const rootRes = await fetch(`${base}/?tab=cards`, { redirect: "manual" });
      assert.equal(rootRes.status, 302);
      assert.equal(rootRes.headers.get("location"), "/web/index.html?tab=cards");

      // Static index.html check
      const htmlRes = await fetch(`${base}/web/index.html`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.equal(htmlText.includes("阿卡姆图书馆"), true);

      // Health check & no-store cache policy
      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get("cache-control"), "no-store");
      const healthBody = (await healthRes.json()) as Record<string, unknown>;
      assert.equal(healthBody.ok, true);
      assert.equal(healthBody.mode, "server");
      assert.equal(typeof healthBody.local_art_pack, "boolean");

      // Gzip compression & ETag 304 Not Modified check on 7.92 MB data-bundle.js
      const http = await import("node:http");
      const gzipCheck = await new Promise<{ statusCode: number; headers: Record<string, any>; byteLength: number }>(
        (resolve, reject) => {
          const req = http.request(
            `${base}/web/data-bundle.js`,
            { method: "GET", headers: { "Accept-Encoding": "gzip" } },
            (res) => {
              let byteLength = 0;
              res.on("data", (chunk: Buffer) => {
                byteLength += chunk.length;
              });
              res.on("end", () => {
                resolve({
                  statusCode: res.statusCode || 0,
                  headers: res.headers,
                  byteLength,
                });
              });
            }
          );
          req.on("error", reject);
          req.end();
        }
      );
      assert.equal(gzipCheck.statusCode, 200);
      assert.equal(gzipCheck.headers["content-encoding"], "gzip");
      assert.equal(Boolean(gzipCheck.headers["etag"]), true);
      assert.equal(gzipCheck.byteLength > 100_000 && gzipCheck.byteLength < 2_500_000, true);

      const notModRes = await fetch(`${base}/web/data-bundle.js`, {
        headers: { "If-None-Match": String(gzipCheck.headers["etag"]) },
      });
      assert.equal(notModRes.status, 304);

      // GET /api/decks
      const getRes = await fetch(`${base}/api/decks`);
      assert.equal(getRes.status, 200);
      const getBody = (await getRes.json()) as { ok: boolean; decks: Array<{ id: string }> };
      assert.equal(getBody.ok, true);
      assert.equal(getBody.decks.length, 1);
      assert.equal(getBody.decks[0].id, "deck_test_1");

      // PUT /api/decks
      const putRes = await fetch(`${base}/api/decks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decks: [
            sampleDeck,
            { id: "deck_test_2", name: "黛西测试牌组", investigator_code: "01002", slots: { "01030": 2 } },
          ],
        }),
      });
      assert.equal(putRes.status, 200);
      const putBody = (await putRes.json()) as { ok: boolean; count: number };
      assert.equal(putBody.ok, true);
      assert.equal(putBody.count, 2);

      // Remote artwork redirect fallback check for missing local card webp
      const artRes = await fetch(`${base}/assets/cards/01016.webp`, { redirect: "manual" });
      assert.equal(artRes.status, 302);
      assert.equal(
        artRes.headers.get("location"),
        "https://pub-511485efd8b44d58ab9f9ba06ebfa38a.r2.dev/assets/cards/01016.webp"
      );

      // Local SVG icon served directly
      const svgRes = await fetch(`${base}/assets/icons/skill_willpower.svg`);
      assert.equal(svgRes.status, 200);

      // ArkhamArt auto remote switch when server reports local_art_pack: false
      const artCode = fs.readFileSync(path.join(ROOT_DIR, "web", "art_config.js"), "utf8");
      const artCtx: Record<string, any> = {
        window: { location: { protocol: "http:" }, ARKHAM_DATA: { meta: {} } },
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      };
      vm.runInNewContext(artCode, artCtx, { filename: "art_config.js" });
      assert.equal(artCtx.window.ArkhamArt.resolveUrl("assets/cards/01016.webp"), "../assets/cards/01016.webp");
      artCtx.window.ArkhamArt.notifyServerLocalArtPack(false);
      assert.equal(
        artCtx.window.ArkhamArt.resolveUrl("assets/cards/01016.webp"),
        "https://pub-511485efd8b44d58ab9f9ba06ebfa38a.r2.dev/assets/cards/01016.webp"
      );
      assert.equal(artCtx.window.ArkhamArt.resolveUrl("assets/icons/skill_willpower.svg"), "../assets/icons/skill_willpower.svg");

      // Android APK WebView immediate R2 resolution (no 404 fallback delay on first paint)
      const androidArtCtx: Record<string, any> = {
        window: {
          location: { protocol: "https:" },
          ArkhamAndroidBridge: { isAndroidApp: () => true },
          ARKHAM_DATA: { meta: {} },
        },
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      };
      vm.runInNewContext(artCode, androidArtCtx, { filename: "art_config.js" });
      assert.equal(
        androidArtCtx.window.ArkhamArt.resolveUrl("assets/cards/01016.webp"),
        "https://pub-511485efd8b44d58ab9f9ba06ebfa38a.r2.dev/assets/cards/01016.webp"
      );
      assert.equal(
        androidArtCtx.window.ArkhamArt.resolveUrl("assets/icons/skill_willpower.svg"),
        "../assets/icons/skill_willpower.svg"
      );

      // Signed Android APK download endpoint check (dist/ is a local build output, not in git)
      const apkBuilt = fs.existsSync(path.join(ROOT_DIR, "dist", `arkham-library-v${readAppVersion()}.apk`));
      assert.equal(healthBody.apk_available, apkBuilt);
      if (!apkBuilt) {
        const missingApkRes = await fetch(`${base}/api/apk/download`);
        assert.equal(missingApkRes.status, 404);
        t.diagnostic("APK not built (run `npm run build:apk`); skipped signed-APK download checks");
        return;
      }
      const apkHeadRes = await fetch(`${base}/api/apk/download`, { method: "HEAD" });
      assert.equal(apkHeadRes.status, 200);
      assert.equal(apkHeadRes.headers.get("content-type"), "application/vnd.android.package-archive");
      assert.equal(Number(apkHeadRes.headers.get("content-length")) > 1_000_000, true);
      const apkRes = await fetch(`${base}/api/apk/download`);
      assert.equal(apkRes.status, 200);
      const apkBuf = Buffer.from(await apkRes.arrayBuffer());
      assert.equal(apkBuf.subarray(0, 4).toString("hex"), "504b0304", "APK should be a valid ZIP archive");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("an art pack kept outside the app folder is served before the remote fallback", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arkham-art-"));
  try {
    // The unzipped pack: <tmp>/assets/cards/..., which is what a user would pick.
    const cardsDir = path.join(tmpDir, "assets", "cards");
    fs.mkdirSync(cardsDir, { recursive: true });
    fs.writeFileSync(path.join(cardsDir, "99999.webp"), "local-art");

    assert.equal(resolveArtDir(tmpDir), path.join(tmpDir, "assets"));
    assert.equal(resolveArtDir(path.join(tmpDir, "assets")), path.join(tmpDir, "assets"));
    assert.equal(resolveArtDir(path.join(tmpDir, "nope")), "");
    assert.equal(resolveArtDir(""), "");

    const app = createApp({
      decksFilePath: path.join(tmpDir, "user_decks.json"),
      artDir: tmpDir,
      remoteArtBase: "https://art.example.invalid",
    });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      const health = (await (await fetch(`${base}/api/health`)).json()) as { local_art_pack: boolean };
      assert.equal(health.local_art_pack, true);

      const local = await fetch(`${base}/assets/cards/99999.webp`, { redirect: "manual" });
      assert.equal(local.status, 200);
      assert.equal(await local.text(), "local-art");

      // Not in the pack: falls through to the remote image host.
      const missing = await fetch(`${base}/assets/cards/00000.webp`, { redirect: "manual" });
      assert.equal(missing.status, 302);
      assert.equal(missing.headers.get("location"), "https://art.example.invalid/assets/cards/00000.webp");

      // Never serves files outside the pack.
      const escape = await fetch(`${base}/assets/cards/..%2F..%2Fuser_decks.json`, { redirect: "manual" });
      assert.notEqual(escape.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("the app version is written down only in package.json", () => {
  const version = readAppVersion();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const read = (rel: string) => fs.readFileSync(path.join(ROOT_DIR, rel), "utf8");

  // These derive the version at build or run time; a literal copy would go stale.
  const derived = [
    "scripts/build-apk.sh",
    "scripts/build-ios.sh",
    "scripts/smoke-test-android.sh",
    "android/AndroidManifest.xml",
    "ios/project.yml",
    "server.ts",
    "tools/serve.py",
    "tools/arkham_agent.py",
    "web/index.html",
  ];
  for (const rel of derived) {
    assert.equal(read(rel).includes(version), false, `${rel} hardcodes the version ${version}`);
  }
});

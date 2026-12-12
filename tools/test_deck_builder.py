#!/usr/bin/env python3
"""Automated unit & integration tests for ArkhamLibrary filters, deck rules,
deck store, client BuildEngine validator, and serve.py HTTP endpoints.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

LIB_ROOT = Path(__file__).resolve().parent.parent


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def run_node_unit_tests() -> None:
    js_test = r"""
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const libRoot = process.cwd();
const filters = require(path.join(libRoot, 'web', 'filters.js'));
const rules = require(path.join(libRoot, 'web', 'deck_rules.js'));
const storeLib = require(path.join(libRoot, 'web', 'deck_store.js'));

// Load ARKHAM_DATA from web/data-bundle.js
const bundleCode = fs.readFileSync(path.join(libRoot, 'web', 'data-bundle.js'), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(bundleCode, ctx, { filename: 'data-bundle.js' });
const d = ctx.window.ARKHAM_DATA;

const cardByCode = new Map();
const tabooByVerCode = new Map();
for (const c of d.cards) cardByCode.set(c.code, c);
const verById = new Map();
for (const v of d.taboo.versions) {
  verById.set(v.id, v.name);
  tabooByVerCode.set(v.name, new Map());
}
for (const e of d.taboo.entries) {
  const vn = e.taboo_version || verById.get(e.taboo_set_id);
  if (vn && tabooByVerCode.has(vn)) tabooByVerCode.get(vn).set(e.code, e);
}
const store = {
  cards: d.cards,
  cardByCode,
  tabooVersions: d.taboo.versions,
  tabooByVerCode
};

// 1. Filters: Traits AND / OR / NOT
const machete = cardByCode.get('01020'); // 道具. 武器. 近战
const colt = cardByCode.get('01016');    // 道具. 武器. 枪械
assert(filters.matchesTraits(machete, { include: ['武器', '近战'], exclude: [], mode: 'AND' }));
assert(!filters.matchesTraits(colt, { include: ['武器', '近战'], exclude: [], mode: 'AND' }));
assert(filters.matchesTraits(colt, { include: ['枪械', '近战'], exclude: [], mode: 'OR' }));
assert(!filters.matchesTraits(machete, { include: ['武器'], exclude: ['近战'], mode: 'AND' }));

// 2. Filters: Skill icons + wildCountsAsSkill multi-deficit exactness
const synthetic1 = { type_code: 'asset', skill_willpower: 1, skill_intellect: 1, skill_combat: 0, skill_agility: 0, skill_wild: 1 };
assert(!filters.matchesSkillIcons(synthetic1, { intellect: 2, wildCountsAsSkill: false }));
assert(filters.matchesSkillIcons(synthetic1, { intellect: 2, wildCountsAsSkill: true }));
// 1 wild cannot cover BOTH intellect deficit (1) AND willpower deficit (1)!
assert(!filters.matchesSkillIcons(synthetic1, { willpower: 2, intellect: 2, wildCountsAsSkill: true }));
assert(!filters.matchesSkillIcons(cardByCode.get('01001'), { intellect: 1, wildCountsAsSkill: true }), 'Investigator base stats must not match commit-icon filter');

// 3. Filters: Composite slots & costs
const compositeCard = d.cards.find((c) => c.slot === '手部 x2. 法术');
assert(compositeCard, 'Expected a card with composite slot 手部 x2. 法术');
assert(filters.matchesSlot(compositeCard, 'hand'));
assert(filters.matchesSlot(compositeCard, 'hand_x2'));
assert(filters.matchesSlot(compositeCard, 'arcane'));
assert(filters.matchesSlot(compositeCard, 'arcane_x1'));
assert(!filters.matchesSlot(compositeCard, 'hand_x1'));
assert(filters.matchesCost(colt, '4+'));
assert(filters.matchesCost({ cost: -2 }, 'X'));
assert(filters.matchesCost({ cost: null }, 'none'));

// 4. Deck Rules: Investigator validation & Phase 1 card pool
const rolandDeck = {
  id: 'd1',
  lineage_id: 'l1',
  name: 'Roland Tutorial',
  investigator_code: '01001',
  slots: {
    '01016': 2, '01020': 2, '01030': 2, '01033': 2, '01034': 2,
    '01037': 2, '01039': 2, '01022': 2, '01023': 2, '01025': 2,
    '01088': 2, '01089': 2, '01090': 2, '01091': 2, '01093': 2,
    '01006': 1, '01007': 1, '01101': 1
  },
  sideSlots: {},
  taboo_version: 'off',
  meta: { card_pool: 'core,rcore,nat,har,win,jac,ste' }
};
const valOk = rules.validateDeckLocal(rolandDeck, store);
assert.strictEqual(valOk.valid, true, JSON.stringify(valOk.errors));
assert.strictEqual(valOk.stats.countedSize, 30);

// Forbidden off-class card & missing weakness
const badDeck = {
  ...rolandDeck,
  slots: { ...rolandDeck.slots, '01060': 2 },
};
delete badDeck.slots['01101'];
const valBad = rules.validateDeckLocal(badDeck, store);
assert.strictEqual(valBad.valid, false);
assert(valBad.errors.some((e) => e.type === 'FORBIDDEN'));
assert(valBad.errors.some((e) => e.type === 'MISSING_BASIC_WEAKNESS'));

// Lola Hayes atleast constraint + Tony dynamic faction_selected
const lola = cardByCode.get('03006');
assert(rules.validateDeckLocal({ investigator_code: '03006', slots: { '03014': 1, '03015': 1, '01000': 1 } }, store).errors.some((e) => e.type === 'ATLEAST_NOT_MET'));
const tony = cardByCode.get('06003');
const dodge = cardByCode.get('01023'); // Guardian Event lvl 0
const tonySpecs = rules.getInvestigatorSelectionSpecs(tony);
assert.strictEqual(tonySpecs[0].key, 'faction_selected');
assert(rules.evaluateCardAccess(dodge, tony, { faction_selected: 'guardian' }, null).allowed);
assert(!rules.evaluateCardAccess(machete, tony, { faction_selected: 'guardian' }, null).allowed, 'Tony secondary class only permits event/skill');
assert(!rules.evaluateCardAccess(dodge, tony, { faction_selected: 'seeker' }, null).allowed);

// Customizable XP & effective level
const hunterArmor = cardByCode.get('09021');
assert.strictEqual(rules.getCustomizationXp(hunterArmor, { cus_09021: '0|1,2|2' }), 3);
assert.strictEqual(rules.getEffectiveCardXp(hunterArmor, null, { cus_09021: '0|1,2|2' }), 3);

// 5. Hypergeometric probability sanity checks
const p0 = rules.computeOpeningProbabilities(rolandDeck, store, { mode: 'code', value: '99999' });
assert.strictEqual(p0.pFirst5, 0);
assert.strictEqual(p0.pAfterMulligan, 0);
const pAll = rules.computeOpeningProbabilities(rolandDeck, store, () => true);
assert.strictEqual(pAll.pFirst5, 1);
const pWeapon = rules.computeOpeningProbabilities(rolandDeck, store, { mode: 'trait', value: '武器' });
assert.strictEqual(pWeapon.targetCount, 5); // 2x 01016 + 2x 01020 + 1x 01006 (Roland's .38 Special)
assert(pWeapon.pFirst5 > 0.45 && pWeapon.pAfterMulligan > pWeapon.pFirst5);

// 6. Upgrade Diff
const rolandV2 = {
  ...rolandDeck,
  id: 'd2',
  parent_deck_id: 'd1',
  revision_label: '第1章升级',
  slots: { ...rolandDeck.slots, '60123': 2 },
  updated_at: '2026-12-09T01:00:00Z'
};
delete rolandV2.slots['01016'];
const diff = rules.computeUpgradeDiff(rolandDeck, rolandV2, store);
assert.strictEqual(diff.netXpSpent, 4);

// 7. Store: Client Export, Multi-Format Import & Lineage-Deduplicated Usage Rate
const clientJson = storeLib.toClientDeckJson(rolandDeck, store, false);
assert.strictEqual(clientJson.investigator_code, '01001');
assert.strictEqual(typeof clientJson.meta, 'string');

const parsedClient = storeLib.parseImportedDecks(JSON.stringify({ 'my-key': clientJson }), store);
assert.strictEqual(parsedClient.decks.length, 1);
assert.strictEqual(parsedClient.decks[0].investigator_code, '01001');

// 2 revisions in same lineage + 1 Daisy deck => totalLineages = 2
const daisyDeck = storeLib.createNewDeck(cardByCode.get('01002'), store);
daisyDeck.slots['01030'] = 2;
const usageStats = storeLib.computeCardUsageStats([rolandDeck, rolandV2, daisyDeck], store);
assert.strictEqual(usageStats.totalLineages, 2, 'Same lineage revisions must deduplicate to 1');
assert.strictEqual(usageStats.rawDeckCount, 3);
// 01016 (.45 Auto) was upgraded OUT in rolandV2, so latest lineage snapshot has 0
assert.strictEqual((usageStats.byCard['01016'] || {}).usedCount || 0, 0);
// 01030 (Magnifying Glass) is in both rolandV2 and daisyDeck => 2/2 (100%)
const magView = storeLib.getCardUsageView(usageStats, '01030', null);
assert.strictEqual(magView.usedCount, 2);
assert.strictEqual(magView.denomCount, 2);
assert.strictEqual(magView.rate, 1);
// Investigator perspective for 60123 in Roland
const rolandView = storeLib.getCardUsageView(usageStats, '60123', '01001');
assert.strictEqual(rolandView.perspective, 'investigator');
assert.strictEqual(rolandView.usedCount, 1);
assert.strictEqual(rolandView.denomCount, 1);

// 8. Parallel Investigator Front/Back & Taboo Creation
const parRolandCard = rules.getParallelVariantFor('01001', store);
assert(parRolandCard && parRolandCard.code === '90024', 'Expected 90024 parallel Roland');
const parRolandDeck = storeLib.createNewDeck(cardByCode.get('01001'), store, {
  alternate_front: '90024',
  alternate_back: '90024',
  taboo_version: '2.5'
});
assert.strictEqual(parRolandDeck.meta.alternate_front, '90024');
assert.strictEqual(parRolandDeck.meta.alternate_back, '90024');
assert.strictEqual(parRolandDeck.taboo_version, '2.5');
assert.strictEqual(typeof parRolandDeck.taboo_id, 'number');
assert.strictEqual(rules.getEffectiveInvestigatorFront(parRolandDeck, store).code, '90024');
assert.strictEqual(rules.getEffectiveInvestigatorBack(parRolandDeck, store).code, '90024');

const guardianLvl5 = d.cards.find((c) => !c.is_encounter && c.faction_code === 'guardian' && c.xp === 5);
const tacticSeeker = d.cards.find((c) => !c.is_encounter && c.faction_code === 'seeker' && (c.xp || 0) <= 3 && String(c.real_traits || '').toLowerCase().includes('tactic'));
assert(guardianLvl5 && tacticSeeker);
assert(!rules.evaluateCardAccess(guardianLvl5, parRolandCard, {}, null).allowed, 'Parallel Roland back caps guardian at lvl 3');
assert(rules.evaluateCardAccess(tacticSeeker, parRolandCard, {}, null).allowed, 'Parallel Roland back permits seeker tactic lvl <=3');

// 9. Weakness-last sorting, Card Name sorting & Deck Economy/Cycle Diagnostics
const weak01000 = cardByCode.get('01000');
const normal01016 = cardByCode.get('01016');
assert(filters.isWeaknessCard(weak01000));
assert(!filters.isWeaknessCard(normal01016));
assert(filters.compareCards(weak01000, normal01016, 'code_asc', { weaknessesLast: true }) > 0);
assert(filters.compareCards(weak01000, normal01016, 'name_zh', { weaknessesLast: true }) > 0);

const diagEcon = rules.computeDeckDiagnostics(rolandDeck, store, { refRounds: 12 }).economy;
assert.strictEqual(diagEcon.drawableSize, 33);
assert.strictEqual(diagEcon.deckDrawTotal, 6);
assert.strictEqual(diagEcon.drawPerRound, 1);
assert.strictEqual(diagEcon.roundsToCycle, 27);
assert(diagEcon.deckResTotal >= 6);
assert(diagEcon.repeatableResPerRound >= 1);
assert(diagEcon.deckClueTotal >= 6);
assert(diagEcon.deckDmgTotal >= 18);

// Healing deck check: First Aid (01019, 3 supplies 1 dmg or horror => 1.5 + 1.5) + Fearless (01067, 1 horror)
const healDeck = {
  investigator_code: '01001',
  slots: { '01019': 2, '01067': 2, '01006': 1, '01007': 1, '01101': 1 },
  meta: {}
};
const healEcon = rules.computeDeckDiagnostics(healDeck, store, { refRounds: 10 }).economy;
assert.strictEqual(healEcon.deckHealDmgTotal, 3);
assert.strictEqual(healEcon.deckHealHorTotal, 5);

// Slot occupancy fallback for cards missing Chinese slot (e.g. 60308 Lucky Cigarette Case real_slot='Accessory')
const cigDiag = rules.computeDeckDiagnostics({
  investigator_code: '01001',
  slots: { '60308': 2 },
  meta: {}
}, store);
assert.strictEqual(cigDiag.slotCounts.accessory, 2);

// Short deck codes (AL1:...): round trip, size, import paths, damage detection.
{
  const deck = {
    name: '罗兰 · 速攻',
    investigator_code: '01001',
    slots: { '01006': 1, '01007': 1, '01016': 2, '01017': 1, '01018': 2, '01020': 2, '01021': 2,
             '01022': 2, '01023': 2, '01025': 2, '01086': 2, '01088': 2, '01089': 2, '01091': 2,
             '01093': 2, '01101': 1, '60106': 1, '60110': 1, '60111': 1, '60115': 2 },
    sideSlots: { '01030': 1 },
    ignoreDeckLimitSlots: { '01088': 1 },
    taboo_id: d.taboo.versions[0].id,
    xp_spent: 5,
    xp_adjustment: -2,
    meta: { card_pool: 'core,rcore' }
  };
  const code = storeLib.toDeckCode(deck, store);
  assert(code.startsWith('AL1:') && /^AL1:[A-Za-z0-9_-]+$/.test(code), code);
  const back = storeLib.fromDeckCode(code);
  assert.deepStrictEqual(back.slots, deck.slots);
  assert.deepStrictEqual(back.sideSlots, deck.sideSlots);
  assert.deepStrictEqual(back.ignoreDeckLimitSlots, deck.ignoreDeckLimitSlots);
  assert.strictEqual(back.name, deck.name);
  assert.strictEqual(back.taboo_id, deck.taboo_id);
  assert.strictEqual(back.xp_spent, 5);
  assert.strictEqual(back.xp_adjustment, -2);
  assert.deepStrictEqual(JSON.parse(back.meta), deck.meta);

  // Default name and no extras: a full 30-card deck stays short.
  const plain = storeLib.toDeckCode({ investigator_code: '01001', name: `${cardByCode.get('01001').name} · 构筑`, slots: deck.slots }, store);
  assert(plain.length <= 60, `deck code too long: ${plain.length} ${plain}`);
  assert.strictEqual(storeLib.fromDeckCode(plain).name, undefined);

  // Codes with letters and odd quantities survive too.
  const odd = storeLib.fromDeckCode(storeLib.toDeckCode({ investigator_code: '01001', slots: { '03009b': 1, '01000': 5 } }, store));
  assert.deepStrictEqual(odd.slots, { '01000': 5, '03009b': 1 });

  // Truncated or altered codes are refused instead of importing a wrong deck.
  assert.throws(() => storeLib.fromDeckCode(code.slice(0, -2)), /校验失败|不完整|太短/);
  const flipped = code.slice(0, 8) + (code[8] === 'A' ? 'B' : 'A') + code.slice(9);
  assert.throws(() => storeLib.fromDeckCode(flipped), /校验失败|不完整/);

  // Import accepts codes inside chat text, several at once, and share links.
  const other = storeLib.toDeckCode({ investigator_code: '01002', slots: { '01008': 1, '01009': 1, '01000': 1, '01030': 2 } }, store);
  const pasted = `来试试这副：${code}\n还有一副 https://example.org/web/index.html#deck=${encodeURIComponent(other)}`;
  const imported = storeLib.parseImportedDecks(pasted, store);
  assert.strictEqual(imported.decks.length, 2);
  assert.strictEqual(imported.decks[0].name, deck.name);
  assert.strictEqual(imported.decks[0].taboo_version, d.taboo.versions[0].name);
  assert.deepStrictEqual(imported.decks[0].meta, deck.meta);
  assert.strictEqual(imported.decks[1].investigator_code, '01002');
  assert(/黛西|构筑/.test(imported.decks[1].name));

  // Exported client JSON round-trips through a code unchanged.
  const norm = storeLib.normalizeDeckRecord(deck, store);
  const viaCode = storeLib.parseImportedDecks(storeLib.toDeckCode(norm, store), store).decks[0];
  assert.deepStrictEqual(storeLib.toClientDeckJson(viaCode, store, false), storeLib.toClientDeckJson(norm, store, false));

  assert.throws(() => storeLib.parseImportedDecks('hello', store), /卡组代码/);
}

console.log('PASS: All Node unit tests (filters, deck_rules, deck_store) passed.');
"""
    proc = subprocess.run(
        ["node", "-e", js_test],
        cwd=str(LIB_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    if proc.returncode != 0:
        raise AssertionError(f"Node unit tests failed:\n{proc.stdout}\n{proc.stderr}")
    print(proc.stdout.strip())


def http_json(url: str, method: str = "GET", body: dict | None = None) -> tuple[int, dict]:
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def run_server_api_tests() -> None:
    user_decks_path = LIB_ROOT / "data" / "user_decks.json"
    backup_bytes = user_decks_path.read_bytes() if user_decks_path.exists() else None

    port = find_free_port()
    proc = subprocess.Popen(
        [sys.executable, "-X", "utf8", "tools/serve.py", "--port", str(port), "--no-open"],
        cwd=str(LIB_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        base_url = f"http://127.0.0.1:{port}"
        deadline = time.monotonic() + 10
        health = None
        while time.monotonic() < deadline:
            try:
                status, health = http_json(f"{base_url}/api/health")
                if status == 200:
                    break
            except Exception:
                time.sleep(0.15)
        assert health and health.get("ok"), f"Health check failed: {health}"
        assert isinstance(health.get("local_art_pack"), bool), health
        assert isinstance(health.get("apk_available"), bool), health
        engine_ok = health.get("engine_available") is True

        # PUT + GET round-trip
        sample_deck = {
            "id": "test_deck_1",
            "lineage_id": "test_lin_1",
            "name": "API Test Roland",
            "investigator_code": "01001",
            "slots": {
                "01016": 2, "01020": 2, "01030": 2, "01033": 2, "01034": 2,
                "01037": 2, "01039": 2, "01022": 2, "01023": 2, "01025": 2,
                "01088": 2, "01089": 2, "01090": 2, "01091": 2, "01093": 2,
                "01006": 1, "01007": 1, "01101": 1
            },
            "sideSlots": {},
            "meta": {"card_pool": "core,rcore,nat,har,win,jac,ste"}
        }
        s_put, r_put = http_json(f"{base_url}/api/decks", "PUT", {"version": 1, "decks": [sample_deck]})
        assert s_put == 200 and r_put.get("ok") and r_put.get("count") == 1, r_put

        s_get, r_get = http_json(f"{base_url}/api/decks")
        assert s_get == 200 and len(r_get.get("decks", [])) == 1, r_get

        if not engine_ok:
            print(
                "PASS: serve.py HTTP API deck persistence tests passed.\n"
                "SKIP: BuildEngine validate/upgrade tests (client engine not found; "
                "set ARKHAM_CLIENT_ASSETS to ArkhamUI-New-win64/game/assets to run them)."
            )
            return

        # POST /api/decks/validate (valid + invalid)
        s_val, r_val = http_json(f"{base_url}/api/decks/validate", "POST", {"deck": sample_deck})
        assert s_val == 200 and r_val.get("validation", {}).get("valid") is True, r_val

        bad_deck = {**sample_deck, "slots": {"01016": 3, "01060": 2}}
        s_bad, r_bad = http_json(f"{base_url}/api/decks/validate", "POST", {"deck": bad_deck})
        assert s_bad == 200 and r_bad.get("validation", {}).get("valid") is False, r_bad

        # POST /api/decks/upgrade
        next_deck = {**sample_deck, "slots": {**sample_deck["slots"], "60123": 2}}
        del next_deck["slots"]["01016"]
        s_up, r_up = http_json(f"{base_url}/api/decks/upgrade", "POST", {"prev": sample_deck, "next": next_deck})
        assert s_up == 200 and r_up.get("upgrade", {}).get("xpSpent") == 4, r_up

        print("PASS: serve.py HTTP API + BuildEngine validate/upgrade tests passed.")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        if backup_bytes is None:
            user_decks_path.unlink(missing_ok=True)
        else:
            user_decks_path.write_bytes(backup_bytes)


def ms_pick(page, key: str, value: str) -> None:
    """Tick one option in a multi-select filter dropdown of the card explorer."""
    page.click(f'[data-ms-toggle="{key}"]')
    page.check(f'input.ms-checkbox[data-ms-opt="{key}"][value="{value}"]')
    page.click(f'[data-ms-toggle="{key}"]')


# Set ARKHAM_TEST_OFFLINE=1 where the image host cannot be reached: the checks that card
# images actually finish loading are skipped, everything else still runs.
ART_REACHABLE = os.environ.get("ARKHAM_TEST_OFFLINE") != "1"


def wait_images_loaded(page, timeout: int) -> None:
    if not ART_REACHABLE:
        return
    page.wait_for_function(
        """() => Array.from(document.querySelectorAll('.hs-book-card-img')).every(i => i.complete && i.naturalWidth > 0)""",
        timeout=timeout,
    )


def watch_errors(page, errs: list) -> None:
    """Collect script errors and failed non-image requests.

    Card art is optional: without the local art pack the page first tries the local path
    and then the image host, so failed image loads are expected and not errors here.
    """
    page.on("pageerror", lambda err: errs.append(str(err)))
    page.on(
        "console",
        lambda msg: errs.append(msg.text)
        if msg.type == "error" and not msg.text.startswith("Failed to load resource")
        else None,
    )
    page.on(
        "requestfailed",
        lambda req: errs.append(f"request failed: {req.url}") if req.resource_type != "image" else None,
    )


def launch_test_browser(p):
    """Installed Chrome or Edge first, then a Chromium binary named by
    ARKHAM_TEST_CHROMIUM, then Playwright's own Chromium (`playwright install chromium`)."""
    for channel in ("chrome", "msedge"):
        try:
            return p.chromium.launch(channel=channel, headless=True)
        except Exception:
            pass
    custom = os.environ.get("ARKHAM_TEST_CHROMIUM")
    if custom:
        return p.chromium.launch(executable_path=custom, headless=True)
    return p.chromium.launch(headless=True)


def run_browser_qa() -> None:
    from playwright.sync_api import sync_playwright

    user_decks_path = LIB_ROOT / "data" / "user_decks.json"
    backup_bytes = user_decks_path.read_bytes() if user_decks_path.exists() else None
    if user_decks_path.exists():
        user_decks_path.unlink()

    port = find_free_port()
    proc = subprocess.Popen(
        [sys.executable, "-X", "utf8", "tools/serve.py", "--port", str(port), "--no-open"],
        cwd=str(LIB_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        base_url = f"http://127.0.0.1:{port}"
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            try:
                st, hl = http_json(f"{base_url}/api/health")
                if st == 200 and hl.get("ok"):
                    break
            except Exception:
                time.sleep(0.15)

        with sync_playwright() as p:
            browser = launch_test_browser(p)
            try:
                # 1. file:// offline check (Deck Builder must be active default tab #1)
                file_page = browser.new_page(viewport={"width": 1440, "height": 900})
                file_errs = []
                watch_errors(file_page, file_errs)
                file_url = (LIB_ROOT / "web" / "index.html").resolve().as_uri()
                file_page.goto(file_url, wait_until="domcontentloaded")
                file_page.wait_for_selector("#view-decks .hs-book-card")
                assert "is-active" in (file_page.locator('.nav-tab[data-tab="decks"]').get_attribute("class") or "")
                assert file_page.locator("#view-decks").is_visible()
                assert file_page.locator("#strength-toggle-slot").is_hidden(), "Strength slot must default hidden"
                assert file_page.locator("#db-export-json-btn").is_visible()
                assert file_page.locator("#db-export-json-btn").is_disabled()
                assert file_page.locator(".hs-book-card").count() == 8, "Expected 8 cards in 2-page spread"

                # Verify filters dock sits above cards, wide page arrows, compact preview mode, and multi-select cycle buttons
                filter_box = file_page.locator(".hs-filter-dock").bounding_box()
                spread_box = file_page.locator(".hs-spread-shell").bounding_box()
                assert filter_box and spread_box and filter_box["y"] < spread_box["y"], "Filters must sit at top above cards"
                arrow_box = file_page.locator(".hs-page-arrow.is-next").bounding_box()
                assert arrow_box and arrow_box["width"] >= 50, f"Expected wide page arrow >=50px, got {arrow_box}"

                # The cycle chips are hidden until the 循环筛选 button opens them.
                assert file_page.locator("#db-cycle-bar").count() == 0
                assert file_page.locator('[data-db-cycle="core"]').count() == 0
                file_page.click("#db-cycle-toggle")
                file_page.wait_for_selector("#db-cycle-bar")
                assert file_page.locator("#db-cycle-toggle").get_attribute("aria-expanded") == "true"
                assert file_page.locator('[data-db-cycle="core_ch2"]').inner_text().strip() == "基础游戏(第二季)"
                assert file_page.locator('[data-db-cycle="investigator"]').inner_text().strip() == "调查员包"
                assert file_page.locator('[data-db-cycle="investigator_decks_ch2"]').inner_text().strip() == "调查员包（第二季）"
                assert file_page.locator('[data-db-cycle="return"]').count() == 0

                file_page.click('[data-db-cycle="core"]')
                file_page.fill("#db-picker-search", "50001")
                assert file_page.locator('.hs-book-card[data-hs-card="50001"]').count() == 1
                file_page.check("#db-hide-return")
                assert file_page.locator('.hs-book-card[data-hs-card="50001"]').count() == 0
                file_page.uncheck("#db-hide-return")
                assert file_page.locator('.hs-book-card[data-hs-card="50001"]').count() == 1
                file_page.click('[data-db-cycle="dwl"]')
                file_page.fill("#db-picker-search", "51001")
                assert file_page.locator('.hs-book-card[data-hs-card="51001"]').count() == 1
                file_page.check("#db-hide-return")
                assert file_page.locator('.hs-book-card[data-hs-card="51001"]').count() == 0
                file_page.click("#db-picker-reset")

                file_page.click('[data-db-cycle="core"]')
                file_page.click('[data-db-cycle="investigator"]')
                assert "is-active" in (file_page.locator('[data-db-cycle="core"]').get_attribute("class") or "")
                assert "is-active" in (file_page.locator('[data-db-cycle="investigator"]').get_attribute("class") or "")
                assert file_page.locator(".hs-book-card").count() >= 1
                # Folding the chips keeps the chosen cycles and shows how many are on.
                file_page.click("#db-cycle-toggle")
                assert file_page.locator("#db-cycle-bar").count() == 0
                assert "(2)" in file_page.locator("#db-cycle-toggle").inner_text()
                file_page.click("#db-cycle-toggle")
                assert "is-active" in (file_page.locator('[data-db-cycle="core"]').get_attribute("class") or "")
                file_page.click('[data-db-cycle=""]')

                assert file_page.locator('[data-db-preview-mode="book"]').inner_text().strip() == "大卡牌"
                assert file_page.locator('[data-db-preview-mode="compact"]').inner_text().strip() == "小卡牌"
                xp_texts = [el.inner_text().strip() for el in file_page.locator(".hs-xp-gem").all()]
                assert xp_texts == ["全XP", "0XP", "1-5XP"], xp_texts
                mana_bg = file_page.evaluate("() => getComputedStyle(document.querySelector('.hs-mana-gem[data-hs-cost=\"0\"]')).backgroundImage")
                mana_active_bg = file_page.evaluate("() => getComputedStyle(document.querySelector('.hs-mana-gem.is-active')).backgroundImage")
                assert "181, 123, 69" in mana_bg and "79, 181, 255" not in mana_bg, mana_bg
                assert "224, 167, 99" in mana_active_bg, mana_active_bg

                # Taboo preview text renders on affected Collection card and carries over into Card Modal
                file_page.select_option("#db-browse-taboo-select", "2.5")
                file_page.fill("#db-picker-search", "01050")
                file_page.wait_for_selector('.hs-book-card[data-hs-card="01050"] .hs-taboo-card-patch')
                patch_txt = file_page.locator('.hs-book-card[data-hs-card="01050"] .hs-taboo-card-patch').inner_text()
                assert "连接地点" in patch_txt, patch_txt
                file_page.click('.hs-book-card[data-hs-card="01050"] .hs-card-inspect-btn')
                file_page.wait_for_selector("#card-modal:not([hidden])")
                assert file_page.locator("#modal-taboo-select").input_value() == "2.5"
                assert "连接地点" in file_page.locator("#card-modal-body").inner_text()
                file_page.click("#modal-close-btn")
                file_page.select_option("#db-browse-taboo-select", "off")
                file_page.fill("#db-picker-search", "")

                file_page.click('[data-db-preview-mode="compact"]')
                file_page.wait_for_selector(".hs-compact-grid .hs-book-card.is-compact")
                assert file_page.locator(".hs-compact-grid .hs-book-card.is-compact").count() >= 20
                assert file_page.locator(".hs-spread").count() == 0
                file_page.click('[data-db-preview-mode="book"]')
                file_page.wait_for_selector(".hs-spread")
                assert file_page.locator(".hs-book-card").count() == 8

                # Test Mana Crystal filter + Page arrow
                file_page.click('.hs-mana-gem[data-hs-cost="2"]')
                assert "is-active" in (file_page.locator('.hs-mana-gem[data-hs-cost="2"]').get_attribute("class") or "")
                file_page.click('.hs-mana-gem[data-hs-cost="2"]')
                file_page.click(".hs-page-arrow.is-next")
                assert "第 2 /" in file_page.locator(".hs-book-page-num").inner_text()

                # Hero Picker: verify no pool preset or scope toggle, search+close horizontal alignment, cycle filter, parallel front/back & taboo
                file_page.click("#db-welcome-create-btn")
                file_page.wait_for_selector(".hs-hero-picker")
                assert file_page.locator("#db-hero-pool-preset").count() == 0
                assert file_page.locator("[data-hero-scope]").count() == 0
                search_box = file_page.locator("#db-hero-search").bounding_box()
                close_box = file_page.locator(".hs-hp-close").bounding_box()
                assert search_box and close_box
                assert close_box["x"] >= search_box["x"] + search_box["width"] - 2, f"Close button must sit right of search: {close_box} vs {search_box}"
                assert abs(close_box["y"] - search_box["y"]) < 20, f"Close button must share search row: {close_box} vs {search_box}"

                file_page.click('.hs-hp-cycles [data-hero-cycle="core"]')
                file_page.wait_for_selector('[data-hero-pick="01001"]')
                file_page.click('[data-hero-pick="01001"]')
                file_page.click('[data-hero-front="parallel"]')
                file_page.click('[data-hero-back="parallel"]')
                file_page.select_option("#db-hero-taboo-select", "2.5")
                file_page.click("#db-hero-confirm-btn")

                file_page.wait_for_selector("#db-hero-banner")
                banner_txt = file_page.locator("#db-hero-banner").inner_text()
                assert "平行正" in banner_txt and "平行背" in banner_txt, banner_txt
                assert file_page.locator("#db-taboo-select").input_value() == "2.5"
                assert file_page.locator("#db-engine-validate-btn").is_disabled()
                before_tiles = file_page.locator(".hs-deck-tile").count()
                file_page.click(".hs-book-card >> nth=0")
                assert file_page.locator(".hs-deck-tile").count() >= max(1, before_tiles)

                # Export JSON button in Edit mode (file://) opens export modal with client JSON
                assert file_page.locator("#db-export-json-btn").is_enabled()
                file_page.click("#db-export-json-btn")
                file_page.wait_for_selector("#deck-import-modal:not([hidden])")
                assert file_page.locator("#deck-import-file-label").is_hidden()
                assert file_page.locator("#deck-import-confirm-btn").is_hidden()
                assert file_page.locator("#deck-import-copy-btn").is_visible()
                assert file_page.locator("#deck-import-download-btn").is_visible()
                file_exported = json.loads(file_page.locator("#deck-import-textarea").input_value())
                assert file_exported["investigator_code"] == "01001"
                file_page.click("#deck-import-close-btn")
                assert file_page.locator("#deck-import-modal").is_hidden()

                # Test one-click Exit button (#db-exit-edit-btn)
                file_page.click("#db-exit-edit-btn")
                file_page.wait_for_selector(".hs-deck-banner")
                assert file_page.locator(".hs-deck-banner").count() >= 1

                # Switch to Cards tab and test explorer filters
                file_page.click('[data-tab="cards"]')
                file_page.wait_for_selector("#cards-container .ah-card")
                # Trait, slot, cost and icon filters sit in the collapsed "高级筛选" panel.
                file_page.click("#cards-adv-toggle-btn")
                file_page.wait_for_selector("#cards-advanced-filters:not([hidden])")
                file_page.fill("#cards-trait-input", "武器")
                file_page.click("#cards-trait-add-btn")
                ms_pick(file_page, "slot", "hand")
                ms_pick(file_page, "cost", "4+")
                file_page.select_option("#cards-icon-combat", "0")
                assert file_page.locator("#cards-container .ah-card").count() >= 1
                assert not file_errs, f"file:// console/page errors: {file_errs}"
                file_page.close()

                # 2. HTTP serve.py full E2E check
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                errs = []
                failed_reqs = []
                watch_errors(page, errs)
                # Without the local art pack every card image misses locally and is retried
                # on the image host, so art requests only count when the pack is installed.
                has_art_pack = (LIB_ROOT / "assets" / "cards").is_dir()

                def is_optional_art(url: str) -> bool:
                    return not has_art_pack and any(
                        f"/assets/{d}/" in url for d in ("cards", "portraits", "portraits-wide")
                    )

                page.on(
                    "response",
                    lambda res: failed_reqs.append(f"{res.status} {res.url}")
                    if res.status >= 400 and not is_optional_art(res.url)
                    else None,
                )
                page.on(
                    "requestfailed",
                    lambda req: failed_reqs.append(f"FAILED {req.url} ({req.failure})")
                    if not is_optional_art(req.url)
                    else None,
                )

                page.goto(f"{base_url}/web/index.html", wait_until="networkidle")
                page.wait_for_selector("#view-decks .hs-book-card")
                assert "is-active" in (page.locator('.nav-tab[data-tab="decks"]').get_attribute("class") or "")
                assert page.locator("#strength-toggle-slot").is_hidden()
                assert "本地文件保存" in page.locator(".db-storage-pill").inner_text()
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Horizontal overflow at 1440x900"
                assert page.locator('.hs-book-card[data-hs-card="01000"]').count() == 0, "Weakness 01000 must sort to last pages"
                page.select_option("#db-filter-sort", "name_zh")
                assert page.locator('.hs-book-card[data-hs-card="01000"]').count() == 0
                page.select_option("#db-filter-sort", "code_asc")

                # Dual-source art switcher: default auto (local-first) -> remote Cloudflare R2 -> reset -> simulated local miss fallback
                assert page.locator(".header-actions #art-source-btn").is_visible()
                assert page.locator("#art-source-btn-label").inner_text().strip() == "图源：自动 (本地优先)"
                page.click("#art-source-btn")
                page.wait_for_selector("#art-source-modal:not([hidden])")
                page.check('input[name="art-source-mode"][value="remote"]')
                page.click("#art-source-save-btn")
                assert page.locator("#art-source-modal").is_hidden()
                assert page.locator("#art-source-btn-label").inner_text().strip() == "图源：在线图床"
                remote_srcs = page.evaluate("""() => Array.from(document.querySelectorAll('.hs-book-card-img')).map(i => i.getAttribute('src') || '')""")
                assert len(remote_srcs) == 8 and all(s.startswith("https://") and ".r2.dev/assets/cards/" in s for s in remote_srcs), remote_srcs
                wait_images_loaded(page, 30000)

                page.click("#art-source-btn")
                page.wait_for_selector("#art-source-modal:not([hidden])")
                page.click("#art-source-reset-btn")
                # Save and read the sources in one script task. Without the art pack (as in CI) the
                # local files 404 and auto mode then correctly falls back to the image host, so a
                # read in a later task races those error events and sees a mix of both.
                local_srcs = page.evaluate("""() => {
                  document.getElementById('art-source-save-btn').click();
                  return Array.from(document.querySelectorAll('.hs-book-card-img')).map(i => i.getAttribute('src') || '');
                }""")
                assert page.locator("#art-source-btn-label").inner_text().strip() == "图源：自动 (本地优先)"
                assert len(local_srcs) == 8 and all(s.startswith("../assets/cards/") for s in local_srcs), local_srcs
                wait_images_loaded(page, 30000)

                fallback_res = page.evaluate("""() => new Promise((resolve) => {
                  const img = document.createElement('img');
                  img.dataset.artRel = 'assets/cards/01016.webp';
                  img.onload = () => {
                    const out = { src: img.src, tried: img.dataset.artTriedRemote || '', w: img.naturalWidth };
                    img.remove();
                    resolve(out);
                  };
                  document.body.appendChild(img);
                  img.dispatchEvent(new Event('error', { bubbles: false }));
                  img.onerror = () => {
                    const out = { src: img.src, tried: img.dataset.artTriedRemote || '', w: 0 };
                    img.remove();
                    resolve(out);
                  };
                })""")
                assert fallback_res["tried"] == "1" and ".r2.dev/assets/cards/01016.webp" in fallback_res["src"], fallback_res
                if ART_REACHABLE:
                    assert fallback_res["w"] > 0, fallback_res
                page.evaluate("() => window.ArkhamArt.resetPrefs()")

                # Verify #db-hero-search preserves its DOM node while typing
                page.click("#db-new-btn, #db-welcome-create-btn")
                page.wait_for_selector("#db-hero-search")
                page.evaluate("window.__heroSearchNode = document.getElementById('db-hero-search')")
                page.click("#db-hero-search")
                page.keyboard.type("罗兰")
                assert page.evaluate("document.getElementById('db-hero-search') === window.__heroSearchNode"), "#db-hero-search DOM node replaced while typing"
                assert page.locator("#db-hero-search").input_value() == "罗兰"
                assert page.locator('.hs-hero-tile[data-hero-pick="01001"]').is_visible()
                page.click(".hs-hp-close")

                # Verify #db-picker-search typing + Chinese IME composition preserves DOM node & finds Azure Flame
                page.evaluate("window.__pickerSearchNode = document.getElementById('db-picker-search')")
                page.click("#db-picker-search")
                page.keyboard.type("604")
                assert page.evaluate("document.getElementById('db-picker-search') === window.__pickerSearchNode"), "#db-picker-search DOM node replaced during typing"
                assert page.locator("#db-picker-search").input_value() == "604"
                page.fill("#db-picker-search", "")
                page.evaluate("""() => {
                  const el = document.getElementById('db-picker-search');
                  el.focus();
                  el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
                  el.value = 'lanyanshu';
                  el.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'lanyanshu', isComposing: true }));
                  el.value = '蓝焰术';
                  el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '蓝焰术' }));
                }""")
                assert page.evaluate("document.getElementById('db-picker-search') === window.__pickerSearchNode"), "#db-picker-search DOM node replaced during IME composition"
                assert page.locator("#db-picker-search").input_value() == "蓝焰术"
                page.wait_for_selector('.hs-book-card[data-hs-card="60407"]')
                assert page.locator('.hs-book-card[data-hs-card="60425"]').count() == 1
                assert page.locator('.hs-book-card[data-hs-card="60430"]').count() == 1

                # Verify Card Detail Modal renders upgrade links and jumps across levels cleanly
                page.click('.hs-book-card[data-hs-card="60407"] .hs-card-inspect-btn')
                page.wait_for_selector("#card-modal:not([hidden]) .modal-upgrades-box")
                assert "0 XP" in page.locator('.modal-upgrade-pill[data-code="60407"]').inner_text()
                assert "is-active" in (page.locator('.modal-upgrade-pill[data-code="60407"]').get_attribute("class") or "")
                assert "3 XP" in page.locator('.modal-upgrade-pill[data-code="60425"]').inner_text()
                assert "5 XP" in page.locator('.modal-upgrade-pill[data-code="60430"]').inner_text()

                page.click('.modal-upgrade-pill[data-code="60425"]')
                assert "#60425" in page.locator("#card-modal-body").inner_text()
                assert "is-active" in (page.locator('.modal-upgrade-pill[data-code="60425"]').get_attribute("class") or "")
                assert "is-active" not in (page.locator('.modal-upgrade-pill[data-code="60407"]').get_attribute("class") or "")

                page.click('.modal-upgrade-pill[data-code="60430"]')
                assert "#60430" in page.locator("#card-modal-body").inner_text()
                assert "is-active" in (page.locator('.modal-upgrade-pill[data-code="60430"]').get_attribute("class") or "")
                page.click("#modal-close-btn")
                page.fill("#db-picker-search", "")

                # Import legal Roland deck -> enters Edit mode cleanly
                sample_deck = {
                    "name": "Browser QA Roland",
                    "investigator_code": "01001",
                    "slots": {
                        "01016": 2, "01020": 2, "01030": 2, "01033": 2, "01034": 2,
                        "01037": 2, "01039": 2, "01022": 2, "01023": 2, "01025": 2,
                        "01088": 2, "01089": 2, "01090": 2, "01091": 2, "01093": 2,
                        "01006": 1, "01007": 1, "01101": 1
                    },
                    "sideSlots": {},
                    "meta": {"card_pool": "core,rcore,nat,har,win,jac,ste"}
                }
                page.click("#db-import-btn")
                page.fill("#deck-import-textarea", json.dumps(sample_deck, ensure_ascii=False))
                page.click("#deck-import-confirm-btn")
                page.wait_for_selector("#db-hero-banner")
                page.wait_for_selector(".hs-mini-curve")
                page.wait_for_selector(".db-validation-box.is-valid")
                assert "本地校验通过" in page.locator(".db-validation-box").inner_text()
                assert page.locator(".hs-deck-tile").count() >= 10

                # Export JSON button sits next to Import JSON and exports downloadable client JSON
                imp_box = page.locator("#db-import-btn").bounding_box()
                exp_box = page.locator("#db-export-json-btn").bounding_box()
                assert imp_box and exp_box and exp_box["x"] >= imp_box["x"] + imp_box["width"] - 2, f"Expected #db-export-json-btn right of #db-import-btn: {exp_box} vs {imp_box}"
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Horizontal overflow in Edit mode at 1440x900"
                page.click("#db-export-json-btn")
                page.wait_for_selector("#deck-import-modal:not([hidden])")
                exp_obj = json.loads(page.locator("#deck-import-textarea").input_value())
                assert exp_obj["investigator_code"] == "01001" and exp_obj["slots"].get("01016") == 2, exp_obj
                with page.expect_download() as dl_info:
                    page.click("#deck-import-download-btn")
                dl = dl_info.value
                assert dl.suggested_filename.endswith(".json"), dl.suggested_filename
                dl_path = dl.path()
                assert dl_path, "Missing downloaded temp path"
                dl_obj = json.loads(Path(dl_path).read_text(encoding="utf-8"))
                assert dl_obj["investigator_code"] == "01001" and dl_obj["slots"].get("01016") == 2, dl_obj
                page.click("#deck-import-copy-btn")
                assert page.locator("#deck-export-deck-select").is_visible()
                page.click("#deck-import-close-btn")
                assert page.locator("#deck-import-modal").is_hidden()

                # Run real game engine validation via /api/decks/validate (needs the game client)
                engine_ok = http_json(f"{base_url}/api/health")[1].get("engine_available") is True
                if engine_ok:
                    page.click("#db-engine-validate-btn")
                    page.wait_for_selector(".db-engine-res.is-ok")
                    assert "游戏本体引擎复核通过" in page.locator(".db-engine-res").inner_text()
                else:
                    assert page.locator("#db-engine-validate-btn").is_disabled()
                    print("SKIP: in-browser game engine checks (client engine not found).")

                # Inspect magnifying glass icon must open Card Modal without mutating deck
                tile_count_before = page.locator(".hs-deck-tile").count()
                page.click(".hs-card-inspect-btn >> nth=0")
                page.wait_for_selector("#card-modal:not([hidden])")
                page.click("#modal-close-btn")
                assert page.locator(".hs-deck-tile").count() == tile_count_before

                # Reset specials & weakness button restores signature/weakness without dropping main cards
                page.click('.hs-deck-tile[data-hs-tile="01006"] .hs-tile-body')
                page.wait_for_selector('.hs-deck-tile[data-hs-tile="01006"]', state="detached")
                page.click("#db-reset-specials-btn")
                page.wait_for_selector('.hs-deck-tile[data-hs-tile="01006"]')
                assert page.locator('.hs-deck-tile[data-hs-tile="01006"]').count() == 1
                assert page.locator('.hs-deck-tile[data-hs-tile="01007"]').count() == 1
                assert page.locator('.hs-deck-tile[data-hs-tile="01000"]').count() == 1
                assert page.locator('.hs-deck-tile[data-hs-tile="01020"]').count() == 1

                # Advanced filter drawer inside Collection Book
                page.click("#db-adv-filter-toggle")
                page.wait_for_selector("#hs-adv-drawer")
                adv_icons = page.evaluate("""() => Array.from(document.querySelectorAll('#hs-adv-drawer .ic-tag img.ah-skill-ico')).map(img => ({ src: img.getAttribute('src'), ok: img.complete && img.naturalWidth > 0, h: img.closest('.ic-tag').getBoundingClientRect().height }))""")
                assert len(adv_icons) == 5 and all(x["ok"] and x["h"] <= 28 for x in adv_icons), adv_icons
                page.fill("#db-trait-input", "武器")
                page.click("#db-trait-add-btn")
                assert page.locator(".hs-book-card").count() >= 1
                page.click("#db-picker-reset")
                page.click("#db-adv-filter-toggle")

                # Verify #db-picker-search also works cleanly in Edit mode
                page.evaluate("window.__editPickerSearchNode = document.getElementById('db-picker-search')")
                page.click("#db-picker-search")
                page.keyboard.type("大砍刀")
                assert page.evaluate("document.getElementById('db-picker-search') === window.__editPickerSearchNode")
                assert page.locator('.hs-book-card[data-hs-card="01020"]').count() == 1
                page.fill("#db-picker-search", "")

                # Sort mode toggle ([按费] / [按类] / [按名]), uniform tile heights, enlarged action buttons, faction-colored cost badges, Settings panel
                heights = page.evaluate("""() => Array.from(document.querySelectorAll('.hs-deck-tile')).map(el => el.getBoundingClientRect().height)""")
                assert heights and min(heights) >= 38 and (max(heights) - min(heights)) <= 2, f"Deck tiles squished or uneven: {heights}"
                page.hover('.hs-deck-tile[data-hs-tile="01016"]')
                btn_box = page.locator('.hs-deck-tile[data-hs-tile="01016"] .hs-tile-btn >> nth=0').bounding_box()
                assert btn_box and btn_box["width"] >= 38 and btn_box["height"] >= 28, f"Expected enlarged tile action button, got {btn_box}"

                cost_bgs = page.evaluate("""() => ({
                  guardian: getComputedStyle(document.querySelector('.hs-deck-tile[data-hs-tile="01016"] .hs-tile-cost')).backgroundImage,
                  seeker: getComputedStyle(document.querySelector('.hs-deck-tile[data-hs-tile="01030"] .hs-tile-cost')).backgroundImage,
                  neutral: getComputedStyle(document.querySelector('.hs-deck-tile[data-hs-tile="01088"] .hs-tile-cost')).backgroundImage
                })""")
                assert cost_bgs["guardian"] != cost_bgs["seeker"] and cost_bgs["seeker"] != cost_bgs["neutral"], f"Expected faction-colored cost badges: {cost_bgs}"

                page.click('[data-db-sort-mode="type"]')
                page.wait_for_selector(".hs-tile-group-head")
                page.click('[data-db-sort-mode="name"]')
                page.click('[data-db-sort-mode="cost"]')
                page.click("#db-settings-toggle-btn")
                page.wait_for_selector("#db-inv-select")
                assert page.locator("#db-pool-preset").is_visible()
                assert page.locator("[data-db-inv-scope]").count() == 0
                assert page.locator("#db-exit-edit-btn").is_visible()
                assert page.locator(".hs-filter-dock #db-taboo-select").is_visible()
                page.click("#db-settings-toggle-btn")

                # Diagnostics: Economy & Cycle estimator + Mulligan Simulator
                page.click('[data-db-rtab="diagnostics"]')
                page.wait_for_selector(".db-econ-card")
                econ_txt = page.locator(".db-econ-card").inner_text()
                for label in ("每轮抽牌量", "每轮资源数", "每轮线索数", "每轮伤害数", "每轮回血量", "每轮回san量", "回合内效果最多", "预计抽光一轮牌库", "27 轮"):
                    assert label in econ_txt, f"Missing '{label}' in {econ_txt}"
                assert "引擎" not in econ_txt, f"Unexpected '引擎' in {econ_txt}"
                assert page.locator(".db-econ-sub-line").count() >= 14
                rounds_lbl_box = page.locator(".db-econ-rounds-pick span").bounding_box()
                assert rounds_lbl_box and rounds_lbl_box["height"] <= 24, f"Rounds label wrapped onto 2 lines: {rounds_lbl_box}"
                page.select_option("#db-diag-rounds", "10")
                assert page.locator("#db-diag-rounds").input_value() == "10"

                page.wait_for_selector(".db-sim-hand .db-sim-card")
                page.click('.db-sim-hand .db-sim-card >> nth=0')
                page.click("#db-sim-mulligan-btn")
                assert "精确起手摸到率" in page.locator(".db-prob-box").inner_text()

                # Derive upgrade revision, check Upgrades tab & engine XP check
                page.click("#db-derive-btn")
                page.wait_for_selector("#db-engine-upgrade-btn")
                if engine_ok:
                    page.click("#db-engine-upgrade-btn")
                    page.wait_for_selector(".db-engine-res.is-ok")

                # Click Done -> returns to Hearthstone Deck Shelf (same-lineage revisions collapsed into dropdown)
                page.click("#db-done-btn")
                page.wait_for_selector(".hs-deck-banner")
                assert page.locator(".hs-deck-banner").count() == 1
                assert page.locator(".hs-shelf-rev-select option").count() == 2
                rev_vals = page.evaluate("() => Array.from(document.querySelectorAll('.hs-shelf-rev-select option')).map(o => o.value)")
                cur_rev = page.locator(".hs-shelf-rev-select").input_value()
                other_rev = [v for v in rev_vals if v != cur_rev][0]
                page.select_option(".hs-shelf-rev-select", other_rev)
                assert page.locator("#db-hero-banner").count() == 0, "Selecting shelf revision must not accidentally open edit mode"
                assert page.locator(".hs-shelf-rev-select").input_value() == other_rev

                # Shelf mode Export JSON lets user inspect & switch across saved decks
                page.click("#db-export-json-btn")
                page.wait_for_selector("#deck-import-modal:not([hidden])")
                assert page.locator("#deck-export-deck-select").is_visible()
                assert page.locator("#deck-export-deck-select option").count() == 2
                exp_sel_vals = page.evaluate("() => Array.from(document.querySelectorAll('#deck-export-deck-select option')).map(o => o.value)")
                cur_exp_val = page.locator("#deck-export-deck-select").input_value()
                other_exp_val = [v for v in exp_sel_vals if v != cur_exp_val][0]
                json_before_switch = page.locator("#deck-import-textarea").input_value()
                page.select_option("#deck-export-deck-select", other_exp_val)
                json_after_switch = page.locator("#deck-import-textarea").input_value()
                assert json_after_switch != json_before_switch
                assert json.loads(json_after_switch)["investigator_code"] == "01001"
                page.click("#deck-import-close-btn")
                assert page.locator("#deck-import-modal").is_hidden()

                # Verify usage badges on Cards view & Modal (01016 is in canonical revision)
                page.click('[data-tab="cards"]')
                page.fill("#card-search", "01016")
                page.wait_for_selector('#cards-container .ah-card[data-code="01016"] .badge-usage')
                page.click('#cards-container .ah-card[data-code="01016"]')
                page.wait_for_selector(".modal-usage-inline")
                assert "我的牌组采用率" in page.locator(".modal-usage-inline").inner_text()
                page.click("#modal-close-btn")

                # Chinese names match without their middle dot: 「罗兰班克斯」 finds 「罗兰·班克斯」.
                page.fill("#card-search", "罗兰班克斯")
                page.wait_for_selector('#cards-container .ah-card[data-code="01001"]')

                # Exercise Cards advanced filters (traits AND/OR/NOT, skill icons, wild-as-skill, usage_desc sort, reset)
                cards_icons = page.evaluate("""() => Array.from(document.querySelectorAll('#cards-advanced-filters .ic-tag')).map(tag => { const img = tag.querySelector('img.ah-skill-ico'); return { text: tag.innerText.trim(), hasImg: Boolean(img), imgOk: img ? (img.complete && img.naturalWidth > 0) : true, h: tag.getBoundingClientRect().height }; })""")
                assert sum(1 for x in cards_icons if x["hasImg"]) == 5, cards_icons
                assert all(x["imgOk"] and x["h"] <= 28 for x in cards_icons), f"Skill icon filter broken or wrapped onto 2 lines: {cards_icons}"
                page.click("#card-search-clear")
                if page.locator("#cards-advanced-filters").is_hidden():
                    page.click("#cards-adv-toggle-btn")
                page.fill("#cards-trait-input", "武器")
                page.click("#cards-trait-add-btn")
                page.wait_for_selector('[data-card-trait-toggle="武器"]')
                page.click("#cards-trait-mode-btn")
                page.click('[data-card-trait-toggle="武器"]')
                assert page.locator("#cards-container .ah-card").count() >= 1
                page.click('[data-card-trait-remove="武器"]')
                page.select_option("#cards-icon-willpower", "2")
                page.check("#cards-wild-counts-skill")
                assert page.locator("#cards-container .ah-card").count() >= 1
                page.select_option("#filter-sort", "usage_desc")
                assert page.locator("#cards-container .ah-card").count() >= 1
                page.click("#reset-filters-btn")
                assert page.locator("#cards-container .ah-card").count() > 10

                # Return cycle is folded into parent cycles & hidden when #cards-hide-return is checked
                assert page.locator('input.ms-checkbox[data-ms-opt="cycle"][value="return"]').count() == 0
                ms_pick(page, "cycle", "core")
                page.fill("#card-search", "50001")
                page.wait_for_selector('#cards-container .ah-card[data-code="50001"]')
                page.check("#cards-hide-return")
                assert page.locator('#cards-container .ah-card[data-code="50001"]').count() == 0
                page.click("#reset-filters-btn")
                assert not page.locator("#cards-hide-return").is_checked()

                # Verify Investigators -> "用此调查员组牌"
                page.click('[data-tab="investigators"]')
                page.wait_for_selector('[data-build-inv="01002"]')
                page.click('[data-build-inv="01002"]')
                page.wait_for_selector("#db-hero-banner")
                page.click("#db-settings-toggle-btn")
                page.wait_for_selector("#db-inv-select")
                assert page.locator("#db-inv-select").input_value() == "01002"

                assert not errs, f"HTTP console/page errors: {errs}"
                assert not failed_reqs, f"HTTP failed requests: {failed_reqs}"
                print("PASS: Playwright Browser QA passed (file:// + serve.py E2E, 0 console errors, 0 failed requests).")
                if not has_art_pack:
                    print("NOTE: no local art pack, so card image requests were not counted.")
            finally:
                browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        if backup_bytes is None:
            user_decks_path.unlink(missing_ok=True)
        else:
            user_decks_path.write_bytes(backup_bytes)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", action="store_true", help="Also run Playwright headless browser E2E QA")
    args = parser.parse_args()
    run_node_unit_tests()
    run_server_api_tests()
    if args.browser:
        run_browser_qa()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

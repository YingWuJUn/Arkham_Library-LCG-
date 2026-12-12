#!/usr/bin/env python3
"""The public static site (tools/build_static_site.py) works without any server API.

Builds the site into a temporary folder, serves it with a plain static file server,
and walks through it in a headless browser:
  - the site root forwards to web/index.html and the page renders all cards;
  - decks are stored in the browser, and survive a reload;
  - nothing is ever written to the server (no PUT/POST to /api/...);
  - card art points at the https image host, never at a local art pack;
  - the fan-content notice is on the page.

Needs Playwright (pip install playwright). Card art itself is not loaded here, so the
test also passes where the image host is unreachable.
"""

from __future__ import annotations

import re
import functools
import http.server
import socketserver
import sys
import tempfile
import threading
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS_DIR))
import build_static_site  # noqa: E402
from test_deck_builder import launch_test_browser  # noqa: E402

ART_BASE = "https://art.example.invalid"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args: object) -> None:
        pass


class StaticServer(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self) -> None:
        # Skip HTTPServer's host name lookup, which is slow on some machines.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "127.0.0.1", self.server_address[1]


def main() -> int:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("FAIL: Playwright is not installed (pip install playwright)")
        return 1

    with tempfile.TemporaryDirectory() as tmp:
        site = build_static_site.build(Path(tmp) / "site", ART_BASE)
        assert not (site / "data").exists() and not (site / "assets" / "cards").exists()

        handler = functools.partial(QuietHandler, directory=str(site))
        server = StaticServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_address[1]}"

        writes: list[str] = []
        failed: list[str] = []
        ready: list[str] = []
        errors: list[str] = []
        try:
            with sync_playwright() as p:
                browser = launch_test_browser(p)
                context = browser.new_context()
                context.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
                page = context.new_page()
                art_requests: list[str] = []

                def block_art(route) -> None:
                    art_requests.append(route.request.url)
                    route.abort()

                # Card art goes to the image host; it is not fetched here, only counted.
                page.route(f"{ART_BASE}/**", block_art)
                page.on("request", lambda r: writes.append(f"{r.method} {r.url}") if r.method not in ("GET", "HEAD") else None)
                page.on("console", lambda m: ready.append(m.text) if "[ArkhamLibrary] ready" in m.text else None)
                page.on("pageerror", lambda e: errors.append(str(e)))

                def on_response(resp) -> None:
                    url = resp.url
                    if resp.status >= 400 and url.startswith(base) and not url.endswith("/api/health"):
                        failed.append(f"{resp.status} {url}")

                page.on("response", on_response)
                page.on(
                    "requestfailed",
                    lambda r: failed.append(f"failed {r.url}") if r.url.startswith(base) else None,
                )

                page.goto(f"{base}/", wait_until="domcontentloaded")
                page.wait_for_url("**/web/index.html", timeout=15000)
                page.wait_for_function("() => window.ARKHAM_DATA && window.ARKHAM_DATA.cards.length > 0", timeout=30000)
                page.wait_for_timeout(2500)
                assert ready and "cards=6047" in ready[-1] and "storage=ok" in ready[-1], ready

                env = page.evaluate("() => window.ArkhamDeckStore.detectServerEnvironment()")
                assert env["mode"] == "localStorage", env
                art = page.evaluate("() => window.ArkhamArt.resolveUrl('assets/cards/01001.webp')")
                assert art == f"{ART_BASE}/assets/cards/01001.webp", art
                icon = page.evaluate("() => window.ArkhamArt.resolveUrl('assets/icons/skill_combat.svg')")
                assert icon == "../assets/icons/skill_combat.svg", icon
                assert "非官方粉丝作品" in page.locator(".site-notice").inner_text()
                assert art_requests, "the page asked the image host for no card art"

                # Build a deck through the page, the way a visitor would.
                page.click("#db-new-btn, #db-welcome-create-btn")
                page.wait_for_selector(".hs-hero-picker")
                page.click('.hs-hp-cycles [data-hero-cycle="core"]')
                page.wait_for_selector('[data-hero-pick="01001"]')
                page.click('[data-hero-pick="01001"]')
                page.click("#db-hero-confirm-btn")
                page.wait_for_selector("#db-hero-banner")
                page.click(".hs-book-card >> nth=0")
                page.wait_for_function(
                    "key => { try { const d = JSON.parse(localStorage.getItem(key) || 'null');"
                    " return d && Array.isArray(d.decks) && d.decks.length > 0; } catch { return false; } }",
                    arg="arkham_library_user_decks_v1",
                    timeout=10000,
                )
                saved = page.evaluate("() => JSON.parse(localStorage.getItem('arkham_library_user_decks_v1')).decks")
                deck_ids = sorted(d.get("id") for d in saved)

                # Share it as a short deck code. Over plain http there is no share-link button.
                assert page.locator("#db-share-link-btn").count() == 0
                page.click("#db-tray-code-btn")
                page.wait_for_timeout(300)
                code = page.evaluate("() => navigator.clipboard.readText()")
                assert code.startswith("AL1:") and len(code) < 80, code
                shared_slots = page.evaluate("c => window.ArkhamDeckStore.fromDeckCode(c).slots", code)
                assert shared_slots == saved[0]["slots"], (shared_slots, saved[0]["slots"])

                page.reload(wait_until="domcontentloaded")
                page.wait_for_function("() => window.ARKHAM_DATA && window.ArkhamDeckStore", timeout=30000)
                reloaded = page.evaluate(
                    "async () => (await window.ArkhamDeckStore.loadDecks('localStorage', window.ARKHAM_DATA)).map(d => d.id)"
                )
                assert sorted(reloaded) == deck_ids, (reloaded, deck_ids)

                # A friend opens a #deck= link: the import box comes up filled in, and confirming adds the deck.
                friend = context.new_page()
                friend.on("pageerror", lambda e: errors.append(str(e)))
                friend.goto(f"{base}/web/index.html#deck={code}", wait_until="domcontentloaded")
                friend.wait_for_selector("#deck-import-modal:not([hidden])", timeout=30000)
                assert friend.locator("#deck-import-textarea").input_value() == code
                friend.click("#deck-import-confirm-btn")
                friend.wait_for_selector("#deck-import-modal", state="hidden")
                after = friend.evaluate("() => JSON.parse(localStorage.getItem('arkham_library_user_decks_v1')).decks")
                assert len(after) == len(deck_ids) + 1, after
                assert after[0]["slots"] == saved[0]["slots"], after[0]
                assert "deck=" not in friend.url, friend.url

                # Decks live only in this browser: say so once, until the visitor dismisses it.
                assert page.locator(".hs-save-hint").is_visible()
                page.click("[data-dismiss-save-hint]")
                assert page.locator(".hs-save-hint").count() == 0
                page.reload(wait_until="domcontentloaded")
                page.wait_for_selector("#view-decks .hs-builder", timeout=30000)
                assert page.locator(".hs-save-hint").count() == 0

                # With spoilers hidden, a shared link to a scenario card asks before showing it.
                page.goto(f"{base}/web/index.html#tab=cards&card=01104", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-spoiler-veil", timeout=30000)
                page.click("#modal-spoiler-reveal")
                page.wait_for_selector("#card-modal .modal-spoiler-veil", state="detached")
                assert "01104" in page.locator("#card-modal-body").inner_text()
                page.click("#modal-close-btn")

                # Cards with FAQ get a FAQ section (entries come from card-faq.js on first use);
                # its card references open the named card. Cards without FAQ get none.
                page.goto(f"{base}/web/index.html#tab=cards&card=06004", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-faq-item", timeout=30000)
                faq_text = page.locator("#card-modal .modal-faq-box").inner_text()
                assert "FAQ 与裁定" in faq_text and "非官方译文" in faq_text, faq_text[:200]
                assert page.evaluate("() => !!window.ARKHAM_CARD_FAQ")
                link = page.locator("#card-modal .modal-faq-box .faq-card-link").first
                target = link.get_attribute("data-open-card")
                link.click()
                page.wait_for_function(
                    "code => document.querySelector('#card-modal .card-code')?.textContent.includes(code)",
                    arg=target, timeout=10000)
                page.goto(f"{base}/web/index.html#tab=cards&card=06004", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-faq-item", timeout=30000)
                official_badge = page.evaluate("""() => {
                    const b = document.querySelector('#card-modal .modal-faq-src');
                    const s = getComputedStyle(b);
                    return {text: b.textContent, cls: b.className, border: s.borderTopStyle, color: s.color};
                }""")
                assert official_badge["text"] == "官方 FAQ", official_badge
                # Entries ArkhamDB collected without an official source carry a separate
                # community label that does not look like the official one.
                page.goto(f"{base}/web/index.html#tab=cards&card=01001", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-faq-item", timeout=30000)
                community_badge = page.evaluate("""() => {
                    const b = document.querySelector('#card-modal .modal-faq-src');
                    const s = getComputedStyle(b);
                    return {text: b.textContent, cls: b.className, border: s.borderTopStyle, color: s.color};
                }""")
                assert community_badge["text"].startswith("社区整理"), community_badge
                assert "官方" not in community_badge["text"] and "is-arkhamdb" in community_badge["cls"], community_badge
                assert community_badge["border"] == "dashed" and official_badge["border"] != "dashed", (official_badge, community_badge)
                assert community_badge["color"] != official_badge["color"], (official_badge, community_badge)
                page.goto(f"{base}/web/index.html#tab=cards&card=01027", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-info-col", timeout=30000)
                assert page.locator("#card-modal .modal-faq-box").count() == 0
                page.click("#modal-close-btn")

                # A card the Arkham Grimoire rules on shows the Grimoire ruling first.
                page.goto(f"{base}/web/index.html#tab=cards&card=12001", wait_until="domcontentloaded")
                page.wait_for_selector("#card-modal:not([hidden]) .modal-faq-item", timeout=30000)
                assert page.locator("#card-modal .modal-faq-item .modal-faq-src").first.inner_text() == "阿卡姆魔典"
                assert "长柄大锤" in page.locator("#card-modal .modal-faq-box").inner_text()
                page.click("#modal-close-btn")

                # Rules follow the latest Grimoire. Where it changed a rule, the old Rules Reference
                # wording ("旧版：") and FAQ notes ("FAQ：") sit in a block that starts collapsed.
                page.goto(f"{base}/web/index.html#tab=rules&rule=blank", wait_until="domcontentloaded")
                page.wait_for_selector("#rules-content details.rule-legacy", state="attached", timeout=30000)
                legacy = page.locator("#rules-content details.rule-legacy").first
                assert legacy.get_attribute("open") is None
                assert not legacy.locator(".rule-legacy-item").first.is_visible()
                assert "阿卡姆魔典" in page.locator("#rules-content .rule-grimoire-src").first.inner_text()
                legacy.locator("summary").click()
                legacy_text = legacy.inner_text()
                assert "旧版：" in legacy_text and "FAQ：" in legacy_text, legacy_text[:200]
                # Rules with no conflict have no such block; rules the Grimoire added are listed.
                page.goto(f"{base}/web/index.html#tab=rules&rule=active-player", wait_until="domcontentloaded")
                page.wait_for_function("() => document.querySelector('#rules-content h2')?.textContent.includes('激活') || document.querySelector('#rules-content .rule-en-title')?.textContent.includes('Active Player')", timeout=10000)
                assert page.locator("#rules-content details.rule-legacy").count() == 0
                page.goto(f"{base}/web/index.html#tab=rules&rule=the-codex", wait_until="domcontentloaded")
                page.wait_for_function("() => document.querySelector('#rules-content h2')?.textContent.includes('法典')", timeout=10000)
                assert page.locator('#rules-toc .toc-item[data-rule-id="The_Codex"]').count() == 1

                # On a phone the card dialog and its close button stay inside the screen.
                phone = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
                mp = phone.new_page()
                mp.on("pageerror", lambda e: errors.append(str(e)))
                mp.goto(f"{base}/web/index.html", wait_until="domcontentloaded")
                mp.wait_for_selector('.hs-mpane-bar [data-db-new-deck]', timeout=30000)
                assert mp.locator('.hs-mpane-bar [data-db-new-deck]').is_visible()
                # The collapsed legacy block opens with a tap on a phone too.
                mp.goto(f"{base}/web/index.html#tab=rules&rule=blank", wait_until="domcontentloaded")
                mp.wait_for_selector("#rules-content details.rule-legacy", state="attached", timeout=30000)
                mlegacy = mp.locator("#rules-content details.rule-legacy").first
                assert mlegacy.get_attribute("open") is None
                mlegacy.locator("summary").tap()
                assert mlegacy.locator(".rule-legacy-item").first.is_visible()
                assert mp.evaluate("() => document.documentElement.scrollWidth") <= 390
                mp.goto(f"{base}/web/index.html", wait_until="domcontentloaded")
                mp.goto(f"{base}/web/index.html#tab=cards&card=01016", wait_until="domcontentloaded")
                mp.wait_for_selector("#card-modal:not([hidden])", timeout=30000)
                box = mp.evaluate(
                    "() => { const d = document.querySelector('#card-modal .modal-dialog').getBoundingClientRect();"
                    " const x = document.getElementById('modal-close-btn').getBoundingClientRect();"
                    " return { vw: innerWidth, left: d.left, right: d.right, closeRight: x.right }; }"
                )
                assert box["left"] >= 0 and box["right"] <= box["vw"], box
                assert box["closeRight"] <= box["right"], box

                # Editing a deck on a phone: nothing drags the page sideways, the header leaves
                # room for content, and the bottom bar switches between the card book and the deck.
                mp.close()
                mp = phone.new_page()
                mp.on("pageerror", lambda e: errors.append(str(e)))
                mp.goto(f"{base}/web/index.html#deck={code}", wait_until="domcontentloaded")
                mp.wait_for_selector("#deck-import-modal:not([hidden])", timeout=30000)
                mp.click("#deck-import-confirm-btn")
                mp.wait_for_selector(".hs-mpane-bar", timeout=10000)
                mp.wait_for_timeout(500)
                layout = mp.evaluate(
                    "() => ({ width: document.documentElement.scrollWidth,"
                    " header: document.querySelector('.site-header').getBoundingClientRect().height,"
                    " tome: !!document.querySelector('.hs-tome-col').offsetParent,"
                    " tray: !!document.querySelector('.hs-tray').offsetParent })"
                )
                assert layout["width"] <= 390, layout
                assert layout["header"] <= 110, layout
                assert layout["tome"] and not layout["tray"], layout
                assert re.search(r"\d+/\d+", mp.locator('[data-mobile-pane-go="tray"]').inner_text())
                mp.click('[data-mobile-pane-go="tray"]')
                assert mp.locator("#db-hero-banner").is_visible()
                assert mp.locator(".hs-tome-col").is_hidden()
                assert mp.evaluate("document.documentElement.scrollWidth") <= 390
                mp.click('[data-mobile-pane-go="tome"]')
                assert mp.locator(".hs-book-card >> nth=0").is_visible()
                # The header gets out of the way while scrolling down and returns on scroll up.
                header_bottom = "() => document.querySelector('.site-header').getBoundingClientRect().bottom"
                for y in (200, 600):
                    mp.evaluate("y => window.scrollTo(0, y)", y)
                    mp.wait_for_timeout(150)
                mp.wait_for_timeout(300)
                assert mp.evaluate(header_bottom) <= 1, mp.evaluate(header_bottom)
                mp.evaluate("() => window.scrollTo(0, 450)")
                mp.wait_for_timeout(400)
                assert mp.evaluate(header_bottom) > 40, mp.evaluate(header_bottom)

                # Slow connections: the page shows download progress, starts before the
                # encounter cards arrive, and offers a retry when a download fails.
                bundle_bytes = (site / "web" / "data-bundle.js").stat().st_size
                assert bundle_bytes < 4_500_000, f"first download is {bundle_bytes} bytes"
                assert "is_encounter\":true" not in (site / "web" / "data-bundle.js").read_text(encoding="utf-8")

                slow = context.new_page()
                slow.on("pageerror", lambda e: errors.append(str(e)))
                held: list = []

                def hold_encounter(route) -> None:
                    held.append(route)

                slow.route("**/data-encounter.js*", hold_encounter)
                slow.goto(f"{base}/web/index.html#tab=cards&card=01104", wait_until="domcontentloaded")
                slow.wait_for_function("() => window.ARKHAM_DATA && !document.getElementById('boot-loading')", timeout=30000)
                slow.wait_for_selector("#view-cards .card-tile, #view-cards [data-card-code], #view-cards .ah-card", timeout=30000)
                progress = slow.evaluate("() => window.ArkhamBoot.progressText")
                assert re.search(r"100%", progress), progress
                slow.wait_for_function("() => window.ARKHAM_DATA.meta.encounter_deferred", timeout=5000)
                assert slow.evaluate("() => window.ARKHAM_DATA.cards.length") < 6047
                assert slow.locator("#card-modal:not([hidden])").count() == 0
                slow.wait_for_timeout(300)
                assert held, "data-encounter.js was never requested"
                held[0].continue_()
                # The encounter card asked for in the link opens once its data is in.
                slow.wait_for_selector("#card-modal:not([hidden])", timeout=30000)
                assert "card=01104" in slow.evaluate("location.hash")
                assert slow.evaluate("() => window.ARKHAM_DATA.cards.length") == 6047
                assert slow.evaluate("() => window.ARKHAM_DATA.cards.map(c => c.code).join()") == page.evaluate(
                    "() => window.ARKHAM_DATA.cards.map(c => c.code).join()"
                ), "deferred cards came back in a different order"
                slow.close()

                broken = context.new_page()
                broken.on("pageerror", lambda e: errors.append(str(e)))
                attempts: list[str] = []

                def fail_encounter_once(route) -> None:
                    attempts.append(route.request.url)
                    if len(attempts) == 1:
                        route.abort()
                    else:
                        route.continue_()

                broken.route("**/data-encounter.js*", fail_encounter_once)
                broken.goto(f"{base}/web/index.html", wait_until="domcontentloaded")
                broken.wait_for_selector("#encounter-load-banner button", timeout=30000)
                assert broken.locator(".hs-book-card").count() > 0
                broken.click("#encounter-load-banner button")
                broken.wait_for_function("() => window.ARKHAM_DATA.cards.length === 6047", timeout=30000)
                assert broken.locator("#encounter-load-banner").count() == 0
                broken.close()

                nodata = context.new_page()
                nodata.route("**/data-bundle.js*", lambda route: route.abort())
                nodata.goto(f"{base}/web/index.html", wait_until="domcontentloaded")
                nodata.wait_for_selector("#boot-loading-error:not([hidden])", timeout=30000)
                assert nodata.locator("#boot-loading-retry").is_visible()
                nodata.close()
                browser.close()
        finally:
            server.shutdown()
            server.server_close()

        assert not writes, f"the page tried to write to the server: {writes}"
        assert not failed, f"requests to the site failed: {failed}"
        assert not errors, f"script errors: {errors}"

    print(f"PASS: static site renders 6047 cards, keeps {len(deck_ids)} deck(s) in the browser across a reload, "
          "shares a deck by code and #deck= link, never writes to the server, loads card art from the image host, "
          "and starts before the encounter cards arrive, with progress and retry on slow or failed downloads.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

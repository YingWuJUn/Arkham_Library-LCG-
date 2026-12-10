#!/usr/bin/env python3
"""Tests for tools/arkham_agent.py (library calls, spoiler guard, deck checks, MCP stdio server).

Run:  python -X utf8 tools/test_arkham_agent.py
Standard library only; deck checks need Node.js on PATH.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

LIB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LIB_ROOT / "tools"))

import arkham_agent as aa  # noqa: E402

ROLAND_DECK = {
    "name": "Test Roland",
    "investigator_code": "01001",
    "slots": {
        "01016": 2, "01020": 2, "01030": 2, "01033": 2, "01034": 2,
        "01037": 2, "01039": 2, "01022": 2, "01023": 2, "01025": 2,
        "01088": 2, "01089": 2, "01090": 2, "01091": 2, "01093": 2,
        "01006": 1, "01007": 1, "01101": 1,
    },
}
LITA = "01117"  # 丽塔·钱德勒: a story asset that lives in the encounter partition


def expect_error(fn, *args, **kwargs) -> str:
    try:
        fn(*args, **kwargs)
    except aa.LookupError_ as exc:
        return str(exc)
    raise AssertionError(f"{fn.__name__} should have refused {args} {kwargs}")


def test_cards() -> None:
    lib = aa.Library()
    card = lib.card("01016")["card"]
    assert card["name"] == ".45自动手枪" and card["cost"] == 4 and card["xp"] == 0, card
    assert card["slot"] == "手部" and card["icons"] == {"敏捷": 1}, card
    assert "攻击" in card["text"] and "{{" not in card["text"] and "<b>" not in card["text"], card["text"]
    assert card["keywords"] == ["使用", "攻击"], card

    both = lib.card(".45 automatic")["cards"]  # English name, any case: level 0 and level 2
    assert [(c["code"], c["xp"]) for c in both] == [("01016", 0), ("03190", 2)], both
    assert lib.card("dr. milan christopher")["card"]["code"] == "01033"
    assert lib.card("#01016")["card"]["code"] == "01016"

    dodge = lib.card("闪躲")["cards"]  # level 0 and level 2, reprints folded away
    assert [c["code"] for c in dodge] == ["01023", "08026"], dodge

    roland = lib.card("01001")["card"]
    assert roland["skills"] == {"意志": 3, "智力": 3, "战力": 4, "敏捷": 2}, roland
    assert roland["health"] == 9 and roland["sanity"] == 5 and "牌库构建选项" in roland["back_text"], roland

    many = lib.card("手枪")
    assert "matches" in many and len(many["matches"]) > 3, many

    tabooed = lib.card("01033", taboo="2.5")["card"]  # 米尔顿博士 has no entry; shape must still hold
    assert tabooed["code"] == "01033"

    assert "没有找到" in expect_error(lib.card, "不存在的卡名xyz")
    lib.close()
    print("PASS: card lookups")


def test_spoiler_guard() -> None:
    lib = aa.Library()
    assert "防剧透" in expect_error(lib.card, LITA)
    assert lib.cards(["01016", LITA, "99999x"]) == {
        "cards": {"01016": lib.card("01016")["card"]},
        "hidden": [LITA],
        "missing": ["99999x"],
    }
    # A name that also matches a hidden card must not reveal that the hidden card exists.
    by_name = lib.card("丽塔")
    assert by_name["card"]["code"] == "05005", by_name
    hits = lib.search_cards("丽塔", limit=100)["results"]
    assert hits and all(h["code"] != LITA for h in hits), hits
    # Enemy weaknesses are player cards; scenario enemies are not.
    weakness_enemies = lib.search_cards(type="enemy", limit=100)
    assert 0 < weakness_enemies["total"] < 60, weakness_enemies["total"]
    assert aa.Library(spoilers=True).search_cards(type="enemy", limit=100)["total"] > 300
    assert lib.search_cards(type="location", text="书房")["total"] == 0
    assert lib.search_cards(keyword="猎手", limit=100)["total"] < aa.Library(spoilers=True).search_cards(
        keyword="猎手", limit=100
    )["total"]
    lib.close()

    assert aa.Library(allow_codes=[LITA]).card(LITA)["card"]["name"] == "丽塔·钱德勒"
    assert aa.Library(spoilers=True).card(LITA)["card"]["encounter_set"]

    with tempfile.TemporaryDirectory() as tmp:
        allow = Path(tmp) / "revealed.json"
        lib = aa.Library(allow_file=allow)
        assert "防剧透" in expect_error(lib.card, LITA)  # file does not exist yet
        allow.write_text(json.dumps([LITA]), encoding="utf-8")
        assert lib.card(LITA)["card"]["code"] == LITA  # picked up without restarting
        time.sleep(0.05)
        allow.write_text("# plain list also works\n01116 01118\n", encoding="utf-8")
        os.utime(allow, (time.time() + 5, time.time() + 5))
        assert "防剧透" in expect_error(lib.card, LITA)  # revoked again
        assert lib.card("01116")["card"]["code"] == "01116"
        lib.close()
    print("PASS: spoiler guard (default hidden, allow list, allow file reload)")


def test_search_rules_keywords() -> None:
    lib = aa.Library()
    res = lib.search_cards("子弹", investigator="罗兰", pool="phase1", xp_max=0)
    assert [r["code"] for r in res["results"]] == ["01016"], res

    guardian = lib.search_cards(faction="守护者", type="支援", xp_max=0, pool="core_only", limit=100)
    assert guardian["total"] >= 5 and all(r["faction"] == "守护者" and r["xp"] == 0 for r in guardian["results"])
    assert len({r["name"] for r in guardian["results"]}) == len(guardian["results"]), "reprints must be folded"

    legal = lib.search_cards(investigator="01001", pool="phase1", limit=100)
    assert legal["total"] > 100, legal["total"]
    seeker_high = lib.search_cards(investigator="01001", faction="seeker", xp_min=3, limit=100)
    # Roland takes seeker cards only up to level 2, so anything higher must also be a guardian card.
    assert all("守护者" in r["faction"] for r in seeker_high["results"]), seeker_high
    assert lib.search_cards(faction="seeker", xp_min=3, limit=100)["total"] > 0

    capped = lib.search_cards(limit=5)
    assert len(capped["results"]) == 5 and capped["total"] > 5 and "note" in capped

    rule = lib.rule("借机攻击")["rule"]
    assert rule["id"] == "attack-of-opportunity" and "借机攻击" in rule["text"], rule
    assert lib.rule("Attack of Opportunity")["rule"]["id"] == "attack-of-opportunity"
    assert lib.rule("技能检定")["rule"]["title"], "partial title match"
    assert "没有找到" in expect_error(lib.rule, "zzz不存在的规则zzz")

    kw = lib.keyword("猎手")["keyword"]
    assert kw["slug"] == "hunter" and kw["summary"], kw
    assert lib.keyword("fast")["keyword"]["name"] == "快速"
    assert "没有找到" in expect_error(lib.keyword, "zzz不存在zzz")
    lib.close()
    print("PASS: card search, rules and keyword lookups")


def test_decks() -> None:
    lib = aa.Library()
    ok = lib.validate_deck(ROLAND_DECK, pool="phase1", engine="offline")
    assert ok["engine"] == "offline" and ok["valid"] is True, ok
    assert ok["validation"]["stats"]["countedSize"] == 30, ok

    bad = {**ROLAND_DECK, "slots": {"01016": 3, "01060": 2}}  # too many copies, mystic card, wrong size
    res = lib.validate_deck(bad, engine="offline")
    assert res["valid"] is False and res["validation"]["errors"], res

    out_of_pool = {**ROLAND_DECK, "slots": {**ROLAND_DECK["slots"], "02016": 2}}
    del out_of_pool["slots"]["01016"]
    assert lib.validate_deck(out_of_pool, engine="offline")["valid"] is True
    assert lib.validate_deck(out_of_pool, pool="phase1", engine="offline")["valid"] is False

    upgraded = {**ROLAND_DECK, "slots": {**ROLAND_DECK["slots"], "60123": 2}}
    del upgraded["slots"]["01016"]
    cost = lib.upgrade_cost(ROLAND_DECK, upgraded, engine="offline")
    assert cost["upgrade"]["netXpSpent"] == 4, cost

    auto = lib.validate_deck(ROLAND_DECK, pool="phase1")
    assert auto["valid"] is True and auto["engine"] in ("client", "offline"), auto
    if not aa.client_engine_available():
        assert "ARKHAM_CLIENT_ASSETS" in expect_error(lib.validate_deck, ROLAND_DECK, engine="client")
    lib.close()
    print(f"PASS: deck validation and upgrade cost (auto engine = {auto['engine']})")


class McpClient:
    def __init__(self, *extra: str) -> None:
        self.proc = subprocess.Popen(
            [sys.executable, "-X", "utf8", str(LIB_ROOT / "tools" / "arkham_agent.py"), *extra, "mcp"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(LIB_ROOT),
        )
        self._id = 0

    def send_raw(self, text: str) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write((text + "\n").encode("utf-8"))
        self.proc.stdin.flush()

    def read(self) -> dict:
        assert self.proc.stdout is not None
        line = self.proc.stdout.readline()
        assert line, f"server closed stdout; stderr: {self.proc.stderr.read().decode('utf-8', 'replace')}"
        return json.loads(line.decode("utf-8"))

    def request(self, method: str, params: dict | None = None) -> dict:
        self._id += 1
        msg = {"jsonrpc": "2.0", "id": self._id, "method": method}
        if params is not None:
            msg["params"] = params
        self.send_raw(json.dumps(msg, ensure_ascii=False))
        resp = self.read()
        assert resp["id"] == self._id, resp
        return resp

    def call(self, name: str, arguments: dict) -> tuple[dict, bool]:
        res = self.request("tools/call", {"name": name, "arguments": arguments})["result"]
        assert res["content"][0]["type"] == "text", res
        return json.loads(res["content"][0]["text"]), res["isError"]

    def close(self) -> int:
        assert self.proc.stdin is not None
        self.proc.stdin.close()
        return self.proc.wait(timeout=10)


def test_mcp_server() -> None:
    cli = McpClient()
    try:
        init = cli.request(
            "initialize",
            {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}},
        )["result"]
        assert init["protocolVersion"] == "2025-06-18" and init["serverInfo"]["name"] == "arkham-library", init
        assert "tools" in init["capabilities"], init

        cli.send_raw(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}))  # no reply expected
        assert cli.request("ping")["result"] == {}

        tools = cli.request("tools/list")["result"]["tools"]
        names = [t["name"] for t in tools]
        assert names == [
            "card_lookup", "card_search", "rules_lookup", "keyword_lookup", "deck_validate", "deck_upgrade_cost",
        ], names
        assert all(t["description"] and t["inputSchema"]["type"] == "object" for t in tools)

        body, is_err = cli.call("card_lookup", {"query": "01016"})
        assert not is_err and body["card"]["name"] == ".45自动手枪", body
        body, is_err = cli.call("card_lookup", {"query": LITA})
        assert is_err and "防剧透" in body["error"], body
        body, is_err = cli.call("card_lookup", {})
        assert is_err and "query" in body["error"], body

        body, is_err = cli.call("card_search", {"investigator": "罗兰", "pool": "phase1", "trait": "武器", "xp_max": 0})
        assert not is_err and any(r["code"] == "01016" for r in body["results"]), body
        body, is_err = cli.call("rules_lookup", {"query": "借机攻击"})
        assert not is_err and body["rule"]["id"] == "attack-of-opportunity", body
        body, is_err = cli.call("keyword_lookup", {"query": "快速"})
        assert not is_err and body["keyword"]["slug"] == "fast", body
        body, is_err = cli.call("deck_validate", {"deck": ROLAND_DECK, "pool": "phase1"})
        assert not is_err and body["valid"] is True, body
        upgraded = {**ROLAND_DECK, "slots": {**ROLAND_DECK["slots"], "60123": 2}}
        del upgraded["slots"]["01016"]
        body, is_err = cli.call("deck_upgrade_cost", {"prev": ROLAND_DECK, "next": upgraded})
        assert not is_err and body["upgrade"], body

        resp = cli.request("tools/call", {"name": "no_such_tool", "arguments": {}})
        assert resp["error"]["code"] == -32602, resp
        resp = cli.request("no/such/method")
        assert resp["error"]["code"] == -32601, resp
        cli.send_raw("{ this is not json")
        assert cli.read()["error"]["code"] == -32700

        # A client asking for a protocol version this server does not know gets the newest one it does.
        init2 = cli.request("initialize", {"protocolVersion": "2999-01-01", "capabilities": {}})["result"]
        assert init2["protocolVersion"] == aa.MCP_PROTOCOL_VERSIONS[0], init2
    finally:
        assert cli.close() == 0

    revealed = McpClient("--allow", LITA)
    try:
        revealed.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}})
        body, is_err = revealed.call("card_lookup", {"query": LITA})
        assert not is_err and body["card"]["name"] == "丽塔·钱德勒", body
    finally:
        assert revealed.close() == 0
    print("PASS: MCP stdio server (handshake, tools/list, tools/call, errors, allow list)")


def main() -> int:
    test_cards()
    test_spoiler_guard()
    test_search_rules_keywords()
    test_decks()
    test_mcp_server()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

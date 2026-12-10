# 给 AI 玩家用的查询接口 (`tools/arkham_agent.py`)

把查卡、查规则、牌组校验做成大模型能直接用的接口。只用 Python 标准库；牌组校验另外需要 Node.js。
输出是紧凑的 JSON，适合直接贴进提示词，和给人看的 `tools/arkham_cli.py` 不同。

同一套核心，三种用法：

| 用法 | 适合谁 | 入口 |
| --- | --- | --- |
| Python 调用 | 对局编排程序在出题前把卡面文字塞进提示词 | `from arkham_agent import Library` |
| 命令行 | 脚本、临时查询 | `python -X utf8 tools/arkham_agent.py card 01016` |
| MCP 服务 | 让大模型席位自己按需调用工具 | `python -X utf8 tools/arkham_agent.py mcp` |

> 选哪种：席位是「一问一答」式调用时，优先用 Python 调用由程序注入卡面，不增加对话轮次，也不多花钱。
> 只有席位本身支持多轮工具调用，并且确实需要它自己决定查什么（例如组牌、升级）时，再接 MCP。

## 公平：默认不给看遭遇卡

遭遇卡和剧本卡（敌人、地点、场景、密谋、剧情支援等）默认查不到，搜索结果里也不会出现，
按名字查时不会透露被隐藏的卡是否存在。放开的办法有三个：

- `--allow-file <文件>`：文件里列出本局已经公开的卡牌编号（JSON 数组，或用空白分隔的纯文本）。
  每次查询前检查文件是否变化，所以裁判程序可以随着对局推进往里追加编号，不用重启服务。
- `--allow <编号>`：启动时放开单张，可重复。
- `--spoilers`（或环境变量 `ARKHAM_AGENT_SPOILERS=1`）：全部放开，只适合复盘和调试。

玩家卡分区里的弱点敌人（如黑帮打手）属于玩家卡，始终可查。

## 工具一览（MCP 工具名与命令行子命令）

| MCP 工具 | 命令行 | 作用 |
| --- | --- | --- |
| `card_lookup` | `card <编号或卡名> [--taboo 2.5]` | 一张卡的完整信息。同名多张（如 0 级和 2 级）时一起返回，太多时返回简表让你挑编号 |
| （无） | `cards <编号> <编号> ...` | 按编号批量查，返回 `cards`、`hidden`（未公开）、`missing`（不存在） |
| `card_search` | `search [文字] --faction --type --trait --slot --keyword --xp-min --xp-max --cost-max --pool --investigator --limit` | 按条件搜索，返回简表。给出 `investigator` 时只列该调查员能放进牌组的卡 |
| `rules_lookup` | `rule <规则名>` | 官方规则参考的条目，附其他候选条目的标题 |
| `keyword_lookup` | `keyword <关键词>` | 关键词或行动、触发标识的规则、易错点 |
| `deck_validate` | `deck-validate <JSON 或 @文件 或 -> [--pool] [--engine]` | 牌组是否合法 |
| `deck_upgrade_cost` | `deck-upgrade <旧牌组> <新牌组> [--engine]` | 升级要花多少经验 |

卡池 `pool` 可以写预设名 `phase1`（基础游戏加五个调查员起始牌组）、`core_only`、`all`，
或逗号分隔的扩充包代码（如 `core,rcore,nat`）。在 `deck_validate` 里给了 `pool`，
卡池外的卡会让牌组判为不合法并列在 `outside_pool` 里（网页卡组工坊里这只是警告）。

牌组格式与游戏的 `decks.json` 一致：`{"investigator_code": "01001", "slots": {"01016": 2, ...}}`。

### 牌组校验用哪个引擎

- `client`：游戏客户端自带的牌组引擎，结论以它为准。需要客户端放在本库旁边
  （`../ArkhamUI-New-win64/game/assets`），或用环境变量 `ARKHAM_CLIENT_ASSETS` 指定。
- `offline`：本库自带的规则（与网页卡组工坊相同，`web/deck_rules.js`），不需要客户端。
- `auto`（默认）：找得到客户端就用 `client`，否则用 `offline`。返回值里的 `engine` 字段说明实际用的是哪个。

两个引擎返回的 `validation`、`upgrade` 字段结构不同，原样透传；`valid` 字段两边含义一致。

## Python 调用示例

```python
import sys
sys.path.insert(0, r"E:\AI\ArkhamOnline\ArkhamLibrary\tools")
from arkham_agent import Library, LookupError_

lib = Library(allow_file="runs-llm/本局/revealed.json")   # 裁判程序维护这份已公开编号

hand = lib.cards(["01016", "01023", "01117"])   # 批量取卡面，未公开的进 hidden
check = lib.validate_deck(deck, pool="phase1")  # {"engine": ..., "valid": ..., "validation": ...}
try:
    lib.card("某张卡")
except LookupError_ as exc:                      # 查不到、未公开等，消息可以直接给模型看
    print(exc)
```

## MCP 服务

标准输入输出（stdio）传输，每行一条 JSON-RPC 消息。支持的协议版本：
`2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`；客户端要求别的版本时回答 `2025-11-25`。

大多数命令行客户端都接受下面这种配置（具体放在哪个文件，以各家当前文档为准）：

```json
{
  "mcpServers": {
    "arkham-library": {
      "command": "python",
      "args": [
        "-X", "utf8",
        "E:/AI/ArkhamOnline/ArkhamLibrary/tools/arkham_agent.py",
        "--allow-file", "E:/AI/ArkhamOnline/bench/rulebot/runs-llm/本局/revealed.json",
        "mcp"
      ]
    }
  }
}
```

注意全局选项（`--allow-file`、`--spoilers` 等）要写在 `mcp` 前面。

## 测试

```bash
python -X utf8 tools/test_arkham_agent.py
```

覆盖查卡、防剧透（默认隐藏、放开名单、名单文件热更新）、搜索、规则与关键词、牌组校验与升级、MCP 握手与工具调用。

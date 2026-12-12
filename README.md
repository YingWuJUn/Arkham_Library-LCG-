# 阿卡姆图书馆 · 《诡镇奇谈：卡牌版》中文卡牌图鉴与卡组工坊

**阿卡姆图书馆（Arkham Library）** 是《诡镇奇谈：卡牌版》（*Arkham Horror: The Card Game*）的中文资料库和组牌工具：收录 6,047 张卡牌的中文资料（含第二季已发布卡池；少数剧本卡正文暂为英文）、调查员档案、关键词百科、规则参考（以《阿卡姆魔典》v1.1 为准，附旧版与 FAQ v2.5 勘误）和全部 10 版禁限表，并带一个能检查构筑合法性、诊断牌组、规划升级的卡组工坊。

网页版打开即用；也有 Windows、macOS、Android、iOS 安装包，以及给开发者和 AI 用的命令行、SQLite 数据库和查询接口。

> **非官方粉丝作品**：与 Fantasy Flight Games、Asmodee 无关。只收录官方正式卡牌与规则资料，不含同人卡，也不含预设牌组。遭遇卡和剧本卡默认隐藏，防止剧透。
>
> **协议与版权**：程序代码以 [MIT License](LICENSE) 开源；卡图、立绘、图标和官方卡牌、规则文本的版权归 Fantasy Flight Games / Asmodee 及各位原作者所有，仅供个人学习和非商业的同好交流，详见文末「开源协议与版权声明」。

---

## 一、快速开始

| 用法 | 怎么做 |
| --- | --- |
| **在线使用（推荐）** | 打开 <https://yingwujun.github.io/Arkham_Library-LCG-/>，电脑、手机都能用。卡组保存在你自己的浏览器里。 |
| **安装到电脑或手机** | 到 [Releases](https://github.com/YingWuJUn/Arkham_Library-LCG-/releases/latest) 下载：Windows（安装版 / 免安装版）、macOS（Apple 芯片 / Intel）、Android APK、iOS（未签名 ipa）。安装包没有付费签名，首次打开的提示见「[八、各平台安装包](#八各平台安装包)」。 |
| **完全离线** | 克隆仓库后双击 `web/index.html`（装了 Python 的 Windows 也可双击 `StartLibrary.cmd`），再按「[卡图从哪里来](#卡图从哪里来)」下载本地卡图包。 |

> github.io 在中国大陆可以打开但不稳定，卡图能否显示取决于图床在当地能否访问。打不开时请用安装包或离线方式。

---

## 二、主要功能

- **卡组工坊**：挑调查员开新牌组，按职阶、费用、经验、循环、特性、关键词筛卡；实时检查张数、专属卡、弱点、职阶与等级限制是否合法，可切换禁卡表；桌面版和本地服务在指定游戏客户端后，还能用客户端自带的组牌引擎复核。附「构筑诊断 & 起手」（资源、线索、伤害来源统计，起手抽牌模拟与摸到率）、「升级路线」（衍生升级版本并计算经验）、卡牌在本地牌组中的使用率。
- **卡组代码与分享**：「复制卡组代码」把一副牌压成一串以 `AL1:` 开头的短代码（30 张的牌约 45–55 个字符，自定义名称、禁卡表、经验和卡池设置会一起带上），发给别人粘贴到「导入」即可还原；一次可以贴多个代码，夹在聊天文字里也能认出来。在线网站上还有「分享链接」，对方点开会直接弹出导入框，确认后才保存。代码带校验位，复制不完整会提示，不会导入错牌。这是阿卡姆图书馆自己的格式，arkham.build、ArkhamDB 和游戏客户端不认，和它们交换请用「导出 JSON」（与游戏客户端的牌组 JSON 互通）。
- **卡牌图鉴**：网格、图鉴墙、列表三种视图；详情弹窗左图右文，双面卡可切换正面、背面或并排（快捷键 `F`），点图看大图；中文、英文原文、双语对照三种文本，以及各版禁卡表的文字与经验变化。
- **调查员库**：79 位核心调查员、111 种形态（平行、异画、重印、剧本形态），附立绘横幅、构筑要求、专属卡与专属弱点。
- **关键词与规则**：卡牌文本里的关键词可点开，在右侧抽屉看规则详情、历代译名和第二季补充，还能一键筛出带这个关键词的所有卡；规则参考 319 条（ArkhamDB 规则参考 285 条 + 《阿卡姆魔典》新增 34 条），带目录、A–Z 跳转、附录 I–V、全文检索和条目内链。规则冲突时以官方《阿卡姆魔典》（Arkham Grimoire）最新版为准：正文按魔典写，原来《规则参考》的写法（「旧版：」）和 FAQ v2.5 的说法（「FAQ：」）收在词条下方默认收起的「规则勘误」里。
- **卡牌 FAQ**：有官方 FAQ、勘误或设计师裁定的卡牌（约 950 张，重印版共用原卡的条目），详情弹窗底部多一栏「FAQ 与裁定」，标明出处（官方 FAQ 版本 / 官方裁定 / 社区整理）和更新日期，文中提到的卡牌可以直接点开。条目取自 ArkhamDB 的卡牌 FAQ；《阿卡姆魔典》里的卡牌问答和卡牌勘误排在最前，规则冲突时以魔典为准。中文是本站翻译，非官方译文，可切换英文原文或双语对照。
- **禁限表**：`v1.5`–`v2.5` 共 10 版，可切换版本并预览卡图。
- **剧透保护**：默认隐藏全部遭遇与剧本卡，顶部状态栏一键切换。
- **全局速查**：`Ctrl K`（Mac 为 `⌘K`）随时搜卡、搜规则、搜关键词。

---

## 三、收录数据

| 项目 | 数量 | 说明 |
| --- | ---: | --- |
| 官方基础卡牌总计 | 6,047 | 来自 `cards-zh-cn.json`（`taboo_set_id` 为空） |
| 玩家卡牌 (Player) | 1,983 | 归档于 `data/cards/player/<cycle>.jsonl` |
| 遭遇与剧本卡牌 (Encounter) | 4,064 | 归档于 `data/cards/encounter/<cycle>.jsonl` |
| 调查员卡牌 | 111 | 含 **79** 位核心调查员 + 平行 / 异画 / 重印 / 剧本形态 |
| 卡图 | 6,047 正面 / 2,344 背面引用 | 100% 覆盖全部基础卡牌，含 **107** 头像与 **87** 张横幅立绘 |
| 官方关键词与标识 | 61 | 核心 / 构筑 / 循环扩展 / 第二季 / 行动标识 / 触发标识 |
| 规则条目 | 319 | ArkhamDB 规则参考 285 条（导论、A–Z 词汇表、附录 I–IV）+ 《阿卡姆魔典》v1.1 新增 34 条（8 个词汇表词条与附录 V）；与魔典冲突的 27 条和魔典补充了规则点的 49 条已按魔典改写 |
| 卡牌 FAQ | 952 条 / 949 张卡 + 魔典 12 条 | 取自 [ArkhamDB 卡牌 FAQ](https://arkhamdb.com/faqs)，存于 `data/card_faq.json`；《阿卡姆魔典》卡牌问答与勘误存于 `data/grimoire_card_rulings.json`；网页按需加载 `web/card-faq.js` |
| 官方禁限表记录 | 559 | 覆盖 `v1.5` 至 `v2.5` 全部 10 个版本 |
| 归档维度 | 19 循环 / 114 扩充包 / 387 遭遇组 | 涵盖第一季全部周期及第二季已发布卡池 |

Markdown 版的百科也在仓库里，适合直接在 GitHub 上浏览：

- [🔑 关键词与标识百科 (`docs/keywords/README.md`)](docs/keywords/README.md) — 61 个官方关键词、行动标识与触发标识的权威中文规则、历代译名对照、第二季差异与关联卡牌列表（遭遇卡默认 `<details>` 折叠）
- [📖 规则参考手册 (`docs/rules/README.md`)](docs/rules/README.md) — ArkhamDB Rules Reference 285 条中文译本（冲突处按《阿卡姆魔典》改写）+ 魔典新增 34 条，含交叉引用（[词汇表 A–Z 总目](docs/rules/glossary-index.md)）
- [🕵️ 调查员档案库 (`docs/investigators/README.md`)](docs/investigators/README.md) — 111 张官方调查员面板、背面构筑规则、专属卡与专属弱点、禁限表历史
- [🃏 玩家卡牌图鉴 (`docs/cards/player/README.md`)](docs/cards/player/README.md) — 按循环与扩充包归档的全部 1,983 张官方玩家卡牌
- [⚠️ 遭遇与剧本卡牌图鉴 (`docs/cards/encounter/README.md`)](docs/cards/encounter/README.md) — **剧透警告**：按循环与遭遇组归档的全部 4,064 张遭遇、地点、敌人、场景与密谋卡
- [⚖️ 官方禁限表档案 (`docs/taboo/README.md`)](docs/taboo/README.md) — `v1.5` 至 `v2.5` 共 10 版禁限表变更详情与文本勘误对照

---

## 四、本地运行网页与服务

### 方式一：直接打开网页文件（无需启动服务）

克隆或下载仓库后，直接双击 `web/index.html`。数据都在打包好的 `web/data-bundle.js` 里，不需要联网（卡图除外）；卡组保存在浏览器的 localStorage。

### 方式二：启动 Node 服务（`server.ts`）

```bash
npm install        # 或 bun install
npm run dev        # 等价于 tsx server.ts
```

默认监听 `http://0.0.0.0:3000`（可用环境变量 `PORT` 修改，见 [.env.example](.env.example)）。除静态文件外还提供：

- `/api/decks`：卡组工坊自动保存到 `data/user_decks.json`（已被 `.gitignore` 排除）。
- `/api/decks/validate`、`/api/decks/upgrade`、`/api/decks/access`：通过 `tools/deck_validator.mjs` 调用游戏客户端自带的牌组引擎做权威校验。需要本机有客户端，默认查找 `../ArkhamUI-New-win64/game/assets`，也可用环境变量 `ARKHAM_CLIENT_ASSETS` 指定；找不到时这三个接口不可用，其余功能不受影响。
- 未解压本地卡图包时，`/assets/cards/` 等路径会 302 跳转到 `ARKHAM_REMOTE_ART_BASE` 指向的图床。
- `/api/apk/download`：下载已构建的 Android APK（见下文「Android APK」）。

### 方式三：启动 Python 轻量 HTTP 服务（零依赖）

```bash
python -X utf8 tools/serve.py      # Windows 下也可直接双击 StartLibrary.cmd
```

只用 Python 标准库，提供与 Node 服务相同的 `/api/health`、`/api/decks*` 与 `/api/apk/download` 接口（不含图床跳转与 Gzip）。默认监听 `http://127.0.0.1:8765` 并自动在浏览器打开 `/web/index.html`（访问 `/` 也会自动重定向至 `/web/index.html`，同时提供 `/data/` 与 `/docs/` 静态目录）。可用参数：

- `--port <端口>`：指定监听端口（默认 `8765`）。端口已被别的程序占用时会自动改用后面第一个空闲端口，并在窗口里提示，浏览器打开的就是实际端口
- `--host <地址>`：指定绑定地址（默认 `127.0.0.1`）
- `--no-open`：仅启动服务，不自动弹出浏览器

### 卡图从哪里来

安装包和仓库都不含卡图（体积太大）。在线网站和各平台安装包直接从图床加载，需要联网；本地打开网页时按下面的规则取图：

- 默认采用**「自动（本地优先）」**：如果将本地卡图包（如从百度网盘下载的 `assets/`）解压到仓库根目录 `assets/` 下，网页优先零延迟离线读取本地图包；若未下载本地图包（例如直接克隆轻量 GitHub 仓库），卡片图片缺失时自动无缝回退至 Cloudflare R2 图床加载。
- 本地卡图包下载（百度网盘）：`ArkhamLibrary-assets-2026.12.10.zip`，链接 <https://pan.baidu.com/s/1VfEaej4xK_tfL2Qj6Qn3_w?pwd=grdc>，提取码 `grdc`。解压后确认仓库根目录下是 `assets/cards/`、`assets/portraits/`、`assets/portraits-wide/` 三个目录。
- 点击网页右上角 **「图源」** 按钮可随时切换 **`自动 (本地优先)` / `仅在线图床` / `仅本地`**，并可填写自定义图床 Base URL（默认配置也可直接在 [web/art_config.js](web/art_config.js) 修改）。
- 维护者同步全部官方卡图至 R2 的命令（需在环境变量 `Cloudflare_API` 中提供 Token，支持断点续传与并发校对）：
  ```bash
  python -X utf8 tools/upload_art_r2.py
  ```

---

## 五、命令行、数据库与 AI 接口

`tools/arkham_cli.py` 完全使用 Python 标准库（`sqlite3`、`json`、`argparse`），直接查询本地 `data/arkham_library.sqlite` 与 `data/manifest.json`，不依赖网络或外部包。所有子命令均支持 `--format table|md|json`。

### 常用查询示例

```bash
# 查看库统计概览（支持 json / md / table）
python -X utf8 tools/arkham_cli.py stats
python -X utf8 tools/arkham_cli.py stats --format json

# 查询单张卡牌详情（含 Markdown 关键词标注文本、英文原文与禁限表差异）
python -X utf8 tools/arkham_cli.py card 01016
python -X utf8 tools/arkham_cli.py card 01020 --taboo 1.5
python -X utf8 tools/arkham_cli.py card 09077 --taboo 2.5
python -X utf8 tools/arkham_cli.py card 12181 --format md

# 多条件检索卡牌（默认隐藏遭遇/剧本卡；精确编号或加 --spoilers 可显示遭遇卡）
python -X utf8 tools/arkham_cli.py cards --faction seeker --xp 0-2 --trait 书籍
python -X utf8 tools/arkham_cli.py cards --keyword hunter
python -X utf8 tools/arkham_cli.py cards --keyword hunter --spoilers --limit 30
python -X utf8 tools/arkham_cli.py cards "保护" --keyword seal --format json

# 浏览调查员与查看完整档案（含四维、构筑选项/需求、专属卡与专属弱点）
python -X utf8 tools/arkham_cli.py investigators --main-only
python -X utf8 tools/arkham_cli.py investigator 01001
python -X utf8 tools/arkham_cli.py investigator 黛西·沃克

# 查阅关键词规则与关联卡牌（遭遇卡默认隐藏，加 --spoilers 展开）
python -X utf8 tools/arkham_cli.py keywords --category season2
python -X utf8 tools/arkham_cli.py keyword 封印
python -X utf8 tools/arkham_cli.py keyword 隐匿 --spoilers

# 检索与阅读 ArkhamDB Rules Reference 中文条目
python -X utf8 tools/arkham_cli.py rules 技能检定
python -X utf8 tools/arkham_cli.py rule 借机攻击

# 浏览遭遇组列表与遭遇卡详情（详情默认剧透保护，需 --spoilers）
python -X utf8 tools/arkham_cli.py encounters --cycle core
python -X utf8 tools/arkham_cli.py encounter torch --spoilers

# 查看官方禁限表版本与条目
python -X utf8 tools/arkham_cli.py taboo
python -X utf8 tools/arkham_cli.py taboo 2.5 --format json
```

### 直接写 SQL 查询时的注意事项

数据库里的 `cards_fts`、`keywords_fts`、`rules_fts` 是 FTS5 全文索引，用的是默认分词。它适合按卡牌编号和英文单词查（`MATCH '01016'`），**不适合中文**：中文没有空格，整段文字被当成一个词，`MATCH '手枪'` 一条也查不到。查中文请对 `cards` 等原表用 `LIKE '%手枪%'`，6,047 张卡全表扫描只要几毫秒；命令行工具和 `tools/arkham_agent.py` 本来就是这么做的。

换成 trigram 分词也解决不了：它要求查询词至少 3 个字，而大量卡名和特性只有 2 个字，同时数据库会从 50 MB 涨到约 68 MB。

### 给 AI 玩家用的接口 (`tools/arkham_agent.py`)

面向大模型的紧凑 JSON 查询接口，可作为 Python 模块、命令行或 MCP 服务使用，提供查卡、查规则、查关键词、牌组校验和升级经验计算。遭遇卡默认不可见，由对局裁判程序按进度逐张放开。详见 [tools/AGENT_API.md](tools/AGENT_API.md)。

```bash
python -X utf8 tools/arkham_agent.py card 闪躲
python -X utf8 tools/arkham_agent.py search --investigator 罗兰 --pool phase1 --trait 武器 --xp-max 0
python -X utf8 tools/arkham_agent.py mcp        # 以 MCP 服务方式运行（标准输入输出）
```

---

## 六、Markdown 关键词标注规范

为确保阅读任意卡牌或规则页时能够一键跳转查阅对应机制，`build_library.py` 与 `markdown_markup.py` 在渲染所有 Markdown 页面时遵循统一标注规范：

1. **关键词与标识加粗超链接**：卡牌文本中的真实关键词、声明式行动标识（如粗体 `<b>攻击</b>`）及触发结构标识（如 `<b>强制</b>`、`<b>显现</b>`）均渲染为 `[**词条**](...)` 相对路径链接：
   - 关键词示例：[**猎手**](docs/keywords/hunter.md)、[**快速**](docs/keywords/fast.md)、[**使用**](docs/keywords/uses.md)、[**封印**](docs/keywords/seal.md)
   - 行动标识示例：[**攻击**](docs/keywords/fight.md)、[**躲避**](docs/keywords/evade.md)、[**调查**](docs/keywords/investigate.md)
   - 触发标识示例：[**强制**](docs/keywords/forced.md)、[**显现**](docs/keywords/revelation.md)
2. **语义消歧与零误标**：
   - 仅标注真正的关键词语句、带点号/括号的关键词或粗体行动/触发标识；叙事性描述（例如“该敌人攻击你”）**不会**误标为行动标识。
   - **“隐匿 / 隐藏 / 掩藏”严格消歧**：《卡尔克萨之路》与《幻梦追凶》中的 *Hidden* 归入 [**隐藏 / 隐私**](docs/keywords/hidden.md)；《幻梦追凶》`06xxx` 地点上的 *Veiled*（旧指南亦称“隐匿”）归入 [**掩藏**](docs/keywords/veiled.md)；《猩红钥匙》`09xxx` 敌人上的 *Concealed X*（“隐匿 X”）归入 [**隐匿 X**](docs/keywords/concealed.md)，互不混同。
3. **统一图标徽章与特性格式**：
   - 特性标记 `[[...]]` 转换为斜体 `*特性*`。
   - 卡牌与规则图标统一规范为中文内联代码徽章，例如 `` `[行动]` ``、`` `[反应]` ``、`` `[免费]` ``、`` `[意志]` ``、`` `[智力]` ``、`` `[战力]` ``、`` `[敏捷]` ``、`` `[狂野]` ``、`` `[旧印]` ``、`` `[自动失败]` ``、`` `[每位调查员]` `` 等，并已修正上游源文本中的拼写错字。

---

## 七、目录结构

```text
ArkhamLibrary/
├── README.md                    # 本总览与使用手册
├── assets/                      # 官方高清卡图与调查员立绘（零同人素材）
│   ├── cards/                   # 6,047 张官方卡牌正面 + 双面背面 WebP
│   ├── portraits/               # 107 位调查员正反头像立绘
│   └── portraits-wide/          # 87 张调查员横幅立绘 PNG
├── data/
│   ├── manifest.json            # 构建版本、计数与分区清单
│   ├── card_images.json         # 卡牌代码与正反卡图/立绘尺寸索引
│   ├── arkham_library.sqlite    # SQLite 数据库（含 FTS5 全文检索表；中文请用 LIKE，见下方说明）
│   ├── cycles.json              # 19 个官方循环元数据
│   ├── packs.json               # 114 个官方扩充包元数据
│   ├── encounter_sets.json      # 387 个官方遭遇组元数据
│   ├── campaigns.json           # 官方战役与独立冒险目录
│   ├── keywords_spec.json       # 61 个关键词与标识的权威定义及检测规则
│   ├── keywords.json            # 富化后的关键词数据与关联卡牌代码列表
│   ├── rules_parts/             # 分卷整理的规则中文源数据（285 条规则参考 + 34 条魔典新增）
│   ├── rules_reference.json     # 合并后的完整规则 JSON（319 条）
│   ├── taboo.json               # 全部 10 版禁限表（559 条记录）
│   └── cards/
│       ├── player/*.jsonl       # 1,983 张玩家卡（按循环分文件）
│       └── encounter/*.jsonl    # 4,064 张遭遇卡（按循环分文件）
├── docs/                        # 完整 Markdown 百科页面
│   ├── keywords/
│   ├── rules/
│   ├── investigators/
│   ├── cards/player/
│   ├── cards/encounter/
│   └── taboo/
├── web/                         # 零依赖离线 Web 单页应用
│   ├── index.html
│   ├── styles.css
│   ├── app.js                   # 图鉴、调查员、关键词、规则、禁限表
│   ├── filters.js               # 卡牌筛选逻辑（浏览器与 Node 测试共用）
│   ├── deck_builder.js          # 卡组工坊界面
│   ├── deck_rules.js            # 离线构筑规则校验
│   ├── deck_store.js            # 卡组存取与客户端 decks.json 导入导出
│   ├── art_config.js            # 本地图包 / R2 图床双图源解析器与默认地址配置
│   ├── package.json             # 仅声明 CommonJS，供 Node 测试 require
│   └── data-bundle.js
├── server.ts                    # Express 服务（静态文件 + 卡组 API + 图床回退 + APK 下载）
├── tests/library.test.ts        # Node 端到端测试（npm test）
├── android/                     # Android WebView 外壳（清单、资源、MainActivity.java）
├── desktop/                     # Windows / macOS 桌面外壳（Electron 主进程与打包配置）
├── ios/                         # iOS 外壳（SwiftUI + WKWebView，XcodeGen 工程描述）
├── scripts/
│   ├── build-apk.sh             # 不依赖 Gradle 的 APK 构建与签名脚本
│   ├── build-ios.sh             # iOS 模拟器包与未签名 ipa 的构建脚本（需要 Mac）
│   ├── bundle-desktop-server.mjs # 把 server.ts 打成桌面版内置服务
│   ├── smoke-test-*.sh          # 各平台的启动测试（桌面 / 安卓模拟器 / iOS 模拟器）
│   └── generate-android-icons.py # 应用图标生成（安卓各尺寸、桌面与 iOS 的 1024 图标）
├── sources/                     # 源数据探测与解析缓存
└── tools/
    ├── arkham_agent.py          # 给 AI 玩家用的查询接口（Python 模块 / 命令行 / MCP 服务）
    ├── AGENT_API.md             # 上述接口的说明
    ├── test_arkham_agent.py     # 上述接口的测试
    ├── deck_rules_cli.mjs       # 离线牌组规则桥（复用 web/deck_rules.js，不需要客户端）
    ├── deck_validator.mjs       # 只读调用客户端 build-engine/engine.js 的牌组校验器
    ├── test_deck_builder.py     # 卡组工坊单元测试 + serve.py 接口测试（--browser 追加浏览器测试）
    ├── bootstrap_sources.py     # 解析 ArkhamDB 规则 HTML 与客户端卡牌信号
    ├── build_skill_icons.py     # 从客户端字体导出技能图标 SVG
    ├── markdown_markup.py       # HTML 清洗、图标徽章规范化与双语关键词标记引擎
    ├── build_card_art.py        # 官方卡图导出与索引器（artstore 硬链接 + .pck 解包）
    ├── upload_art_r2.py         # Cloudflare R2 卡图增量同步与公网地址验证脚本
    ├── build_library.py         # 主构建脚本（生成 assets/、data/*、SQLite 与 docs/**）
    ├── build_web_bundle.py      # 打包 web/data-bundle.js 与 web/card-faq.js
    ├── card_faq.py              # 卡牌 FAQ：从 ArkhamDB 同步、导入中文翻译、写入 SQLite
    ├── arkham_cli.py            # 离线命令行查询工具
    ├── serve.py                 # 本地静态 HTTP 服务
    ├── test_serve_port.py       # serve.py 端口被占用时的行为测试
    ├── build_static_site.py     # 生成公开静态网站（dist/site/）
    ├── test_static_site.py      # 静态网站的浏览器测试
    ├── source_fingerprint.py    # 客户端源文件指纹（构建时记录、验收时比对）
    ├── test_source_fingerprint.py # 指纹比对的测试
    └── verify_library.py        # 8 项硬门槛自动化验收测试脚本
```

---

## 八、各平台安装包

### Android APK

`android/` 是一个把 `web/` 打包进 WebView 的轻量外壳，卡图在 App 内直接走图床。构建不依赖 Gradle：

```bash
# 需要 JDK 11+、Python 3、Android SDK（build-tools 与任一 platforms/android-NN）
export ANDROID_SDK_ROOT=/path/to/android-sdk     # 也认 ANDROID_HOME；都没有时用 /opt/android-sdk
bash scripts/build-apk.sh --check                # 只检查会用到哪些 SDK 工具，不构建
npm run build:apk                                # 产物：dist/arkham-library-v1.0.0.apk
```

脚本优先使用 build-tools 34.0.0 和 android-34，没有时自动选已安装的最新版本（可用 `ANDROID_BUILD_TOOLS_VERSION`、`ANDROID_PLATFORM` 指定），在 Windows 的 Git Bash 下也能识别 `.exe` / `.bat` 形式的 SDK 工具。服务端只有在 `dist/` 里确实有 APK 时，网页底部才显示下载链接。

每次 PR，GitHub Actions（`.github/workflows/ci.yml`）都会跑测试、构建 APK，并在安卓模拟器里装上启动一遍（`scripts/smoke-test-android.sh`，确认页面真的渲染出来了），产物在该次运行的 Artifacts 里。仓库没有配置签名密钥时，CI 用当次临时生成的密钥签名，只适合试装；要让 CI 产出可覆盖升级的安装包，请在仓库 Secrets 里设置 `ARKHAM_KEYSTORE_B64`（密钥文件的 base64）和 `ARKHAM_KEYSTORE_PASS`。

**签名密钥不进仓库。** 首次构建时脚本会在本机生成 `android/arkham-release.keystore` 和随机密码文件 `android/arkham-release.keystore.pass`（两者都已被 `.gitignore` 排除），之后的构建自动复用。也可以用环境变量 `ARKHAM_KEYSTORE`、`ARKHAM_KEYSTORE_PASS` 指定自己的密钥。请自行备份这两个文件：换了签名密钥的 APK 无法覆盖安装旧版本，需要先卸载。

**给 CI 配固定密钥（建议做一次）。** 在自己的电脑上执行：

```bash
bash scripts/setup-android-signing.sh --repo YingWuJUn/Arkham_Library-LCG-
```

它会在 `~/arkham-library-signing/` 生成密钥和随机密码（已有就复用，密码不会显示在屏幕上），再用 `gh` 把两者存成仓库的 Secrets。之后每次发布的 APK 都用同一把密钥签名，可以直接覆盖安装。请备份那个文件夹，密钥丢了就没法再给已安装的版本推送升级。只想在本机用、不上传时加 `--no-upload`。

> 注意：2026-12-10 之前仓库里曾提交过一份签名密钥及其明文密码，该密钥已作废，请勿信任用它签名的安装包。

### Windows 与 macOS 桌面版

`desktop/` 是一个 Electron 外壳：启动时在本机固定端口 38917 起内置服务（就是 `server.ts`，打包成 `desktop/build/server.cjs`；端口被占用时才改用随机端口），窗口里打开的是同一套 `web/` 页面。牌组保存在系统的用户数据目录（Windows 是 `%APPDATA%\arkham-library\user_decks.json`，macOS 是 `~/Library/Application Support/arkham-library/user_decks.json`，菜单里的「打开存档文件夹」可以直接打开），卸载重装不会丢。卡图同样走图床，需要联网。

```bash
npm install
npm run desktop          # 开发模式直接运行
npm run build:desktop    # 打包当前系统的安装包，产物在 dist/desktop/
bash scripts/smoke-test-desktop.sh   # 启动打包好的程序，确认页面渲染成功
```

- Windows 产物：`arkham-library-v1.0.0-win-x64.exe`（安装版）和 `arkham-library-v1.0.0-win-x64-portable.exe`（免安装）。
- macOS 产物：`arkham-library-v1.0.0-mac-arm64.dmg`（Apple 芯片）和 `arkham-library-v1.0.0-mac-x64.dmg`（Intel）。macOS 安装包只能在 Mac 上打。
- 想离线看卡图：把卡图包解压到任意位置，在菜单「文件 → 选择本地卡图包目录…」里选它（里面应有 `cards`、`portraits`、`portraits-wide`），之后卡图优先从本机读，缺的才联网。用 Node 服务（`npm run dev`）时对应的是环境变量 `ARKHAM_ART_DIR`。
- 想用客户端自带的牌组引擎校验牌组，在菜单「文件 → 选择游戏客户端目录…」里选 `ArkhamUI-New-win64/game/assets`；不选就用内置的离线规则。

**安装包没有付费的代码签名**，第一次打开会被系统拦一下：

- Windows：SmartScreen 提示「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」。
- macOS：提示无法验证开发者。到「系统设置 → 隐私与安全性」底部点「仍要打开」；或在终端执行 `xattr -dr com.apple.quarantine "/Applications/Arkham Library.app"`。

### iOS 版

`ios/` 是一个 SwiftUI + WKWebView 外壳（`ios/App/ArkhamLibraryApp.swift`），和安卓版一样把 `web/` 打进 App，牌组存在本机，卡图走图床。Xcode 工程由 [XcodeGen](https://github.com/yonaskolb/XcodeGen) 按 `ios/project.yml` 生成，不进仓库。

```bash
# 需要 macOS + Xcode，以及 brew install xcodegen
bash scripts/build-ios.sh        # 产物在 dist/
bash scripts/smoke-test-ios.sh   # 装进 iOS 模拟器启动一遍，确认页面渲染成功
```

- `arkham-library-v1.0.0-ios-unsigned.ipa`：真机用，**未签名**。苹果不允许直接安装未签名的 App，需要用 AltStore、Sideloadly 这类工具拿自己的 Apple ID 重新签名后安装（免费账号签的 App 每 7 天要重签一次），或者用付费开发者账号签名。
- `arkham-library-v1.0.0-ios-simulator.zip`：模拟器用。解压后 `xcrun simctl install booted ArkhamLibrary.app`。

没有 Mac 也没关系：每次 PR，GitHub Actions 会在它的 Mac 机器上编译并在 iOS 模拟器里跑启动测试。

### 发布新版本 (GitHub Release)

版本号只写在 `package.json` 的 `version` 里，安卓、iOS、桌面版的安装包名字和包内版本号都从这里读。发新版时改这一处，再发布对应标签的 Release。

在 GitHub 上发布一个 Release（例如标签 `v1.0.0`）后，`.github/workflows/ci.yml` 会重新跑测试、构建四个平台的安装包、在安卓模拟器和 iOS 模拟器里各启动一遍，全部通过后把安装包挂到这个 Release 上：安卓 APK、Windows 安装版与免安装版、macOS 两种芯片的 dmg、iOS 未签名 ipa 和模拟器包。发布时如果没写说明，工作流会用 `.github/release-notes/<标签>.md` 的内容补上。

某个平台没构建出来时（比如 GitHub 的 Mac 机器排不上队），其余平台的安装包照常挂上去，这次运行显示为失败；等机器空出来后点「Re-run failed jobs」补齐。也可以在 Actions 页面手动运行 CI 工作流并填入标签（如 `v1.0.0`），对已有的 Release 重新构建并上传。

---

## 九、公开网站 (GitHub Pages)

网址：<https://yingwujun.github.io/Arkham_Library-LCG-/>。每次合并进 `main` 后由单独的工作流 `.github/workflows/pages.yml` 跑完测试即重建发布，不等各平台安装包构建（首次需要在仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**）。

- 只发布静态网页（`web/` 与技能图标，约 8.5 MB），不带任何服务端接口：卡组保存在每位访客自己的浏览器里，互不影响；卡图一律从图床加载。
- 本地生成同样的网站：`python -X utf8 tools/build_static_site.py`（输出到 `dist/site/`，可放到任何静态托管）。图床换成自己的地址：加 `--art-base https://你的图床` 或设环境变量 `ARKHAM_SITE_ART_BASE`。
- 不要把 `server.ts` 或 `tools/serve.py` 直接开到公网：它们的 `/api/decks` 没有账号，所有访客共用一份存档，任何人都能整体覆盖。
- 页面底部带有「非官方粉丝作品」声明。
- github.io 在中国大陆可以访问但不稳定；卡图能否显示取决于图床在当地是否可达。要在大陆稳定访问，需要境内服务器与 ICP 备案。
- 测试：`python -X utf8 tools/test_static_site.py`（用普通静态文件服务器起站，在无头浏览器里检查渲染、建卡组、刷新后卡组仍在、从不向服务器写入）。

---

## 十、重新构建与全量验收

修改 `data/keywords_spec.json` 或 `data/rules_parts/*.json` 后，按以下顺序重新生成数据、Web 离线包并运行全量检查。源数据来自《诡镇奇谈》游戏客户端目录。脚本里的默认路径是维护者电脑上的 `E:\AI\ArkhamOnline\ArkhamUI-New-win64`，请用环境变量 `ARKHAM_CLIENT_ROOT` 指向你自己的客户端；构建过程只读，不会修改客户端：

```bash
# 1. 重建 assets/ 卡图（可选 --skip-art 复用已有卡图，--copy-art 改用独立拷贝）、data/、SQLite 与 docs/
python -X utf8 tools/build_library.py

# 2. 重新打包离线 Web 数据包 (web/data-bundle.js、web/card-faq.js)
python -X utf8 tools/build_web_bundle.py

# 3. 运行 8 项独立自动化验收门禁（完整性、死链、HTML 清洗、关键词审计、规则、CLI、Web、卡图）
python -X utf8 tools/verify_library.py --strict

# 4. 卡组工坊与服务端测试
python -X utf8 tools/test_deck_builder.py            # 单元测试 + 服务端接口
python -X utf8 tools/test_deck_builder.py --browser  # 再加一遍无头浏览器走查（需 pip install playwright）
python -X utf8 tools/test_arkham_agent.py
npm test
```

卡牌 FAQ 不来自客户端，单独更新：

```bash
python -X utf8 tools/card_faq.py sync            # 重新抓取 arkhamdb.com/faqs；英文没变的条目保留中文翻译
python -X utf8 tools/card_faq.py untranslated    # 列出新增或改动、还没有中文的条目（网页上先显示英文原文）
python -X utf8 tools/card_faq.py import-zh 目录  # 导入翻译文件：每个 JSON 数组的元素是 {"id": 条目号, "md_zh": "译文"}
python -X utf8 tools/card_faq.py sqlite          # 只刷新 SQLite 里的 card_faq 表（build_library.py 重建时也会写）
```

《阿卡姆魔典》的卡牌问答与卡牌勘误手工整理在 `data/grimoire_card_rulings.json`（英文原文 + 本站中文翻译，`codes` 为涉及的卡号）；某条魔典说法取代了 ArkhamDB 的 FAQ 条目时，在该条的 `supersedes` 里写上 FAQ 条目号，网页会把被取代的 FAQ 收进默认收起的「FAQ：」块。规则正文的魔典改写记录在 `data/rules_parts/*.json` 每条的 `grimoire`（魔典出处）、`legacy_rr_md`（旧版）和 `legacy_faq_md`（FAQ）字段里。

```bash
python -X utf8 tools/build_web_bundle.py
```

浏览器走查会用本机的 Chrome 或 Edge；都没有时用 `ARKHAM_TEST_CHROMIUM` 指定一个 Chromium，或先执行 `playwright install chromium`。连不上图床的环境设 `ARKHAM_TEST_OFFLINE=1`，只跳过「卡图确实加载出来」这几项检查。

关于验收结果的读法：

- 门禁 1、4 需要客户端源数据，门禁 8 与门禁 2 的图片链接检查需要本地卡图包。只克隆了轻量仓库、缺少这些资源时，对应门禁显示 `SKIP`，不算通过也不算失败；加 `--strict` 时 `SKIP` 按失败处理，发布前的完整验收请在资源齐全的机器上带 `--strict` 运行。
- 门禁 1 还会核对客户端的卡牌数据有没有变：构建时 `tools/build_library.py` 把所用客户端文件（`cards-zh-cn.json`、`metadata-zh-cn.json`、`campaigns-catalog.json`）的 SHA-256 记进 `data/manifest.json` 的 `source_files`，验收时重新计算比对。只比内容不看文件时间，所以客户端自己升级但卡牌没变时不会误报；内容变了就会提示重新构建。
- `tools/test_deck_builder.py` 和 `npm test` 中依赖客户端牌组引擎或已构建 APK 的部分，在资源缺失时同样会明确打印跳过。

---

## 十一、开源协议与版权声明 (License & Copyright)

### 1. 开源代码本体（MIT License）

本仓库中的原创程序代码与工程内容（包括但不限于 `web/` 离线图鉴与卡组工坊前端、`tools/` 数据构建/校验/CLI/本地服务脚本及项目文档框架）均依据 [MIT License](LICENSE) 开源（Copyright © 2026 YingWuJUn），允许自由使用、复制、修改与再分发（须保留原始版权声明与许可声明）。

### 2. 图片资源与第三方内容版权（归属原作者 / 原版权方）

- 《诡镇奇谈：卡牌版》（*Arkham Horror: The Card Game*）的全部**卡牌插画、调查员立绘、技能与游戏符号图标、卡牌名称与效果文本、官方规则参考（Rules Reference / FAQ）及禁限表**，其完整著作权、美术版权与商标权均归原版权方 **Fantasy Flight Games (FFG)**、**Asmodee** 及各自**插画师 / 美术原作者**所有；所涉 ArkhamDB 及中文社区整理与译文内容之权益同样归属各自原作者。
- **上述 [MIT License](LICENSE) 仅适用于本项目开源代码本体，不涵盖、亦不授权任何受版权保护的图片资源、美术素材、图标与官方游戏文本内容。**
- 本仓库已通过 `.gitignore` 排除大体积官方卡图资源目录（`assets/cards/`、`assets/portraits/`、`assets/portraits-wide/`）。若用户自行从客户端解包，或通过配套本地图包 / 外部图床加载卡图资源，相关图片仅供个人学习、桌面辅助查阅与非商业同好交流使用，严禁用于任何商业用途。如有版权或署名问题需要调整或撤除，请联系仓库维护者及时处理。

> *Notice: The source code of this project is licensed under the MIT License. All card artwork, portraits, game icons, card texts, rules, and trademarks of Arkham Horror: The Card Game are the property of Fantasy Flight Games / Asmodee and their respective original artists and authors. Provided solely for non-commercial personal fan reference.*

<a id="Ability"></a>
<a id="ability"></a>
# 能力

*Ability* · `#Ability` (条目 #8)

[← 返回规则参考](README.md) ｜ [词汇表 A–Z](glossary-index.md) ｜ [图书馆首页](../../README.md)

> 定义卡牌如何影响游戏的专门文本，分为持续、强制、显现、触发、关键词及敌人指令六大类。

能力是指明某张卡牌如何影响游戏的专门游戏文本。

- 除非该能力（或该卡牌类型的规则）明确提及可从场外区域使用，否则只有当承载该能力的卡牌**在场**时，卡牌能力才能与游戏产生交互。
- 除非该能力明确提及与场外区域的卡牌交互，否则卡牌能力只能与其他**在场**卡牌产生交互。
- 如果场上有多个相同的能力实例同时存在，每个实例各自独立地与游戏状态交互（或可以独立交互）。

卡牌能力的各种类型包括：持续能力（Constant abilities）、强制能力（Forced abilities）、显现能力（Revelation abilities）、触发能力（Triggered abilities）、关键词（Keywords）以及敌人指令（生成与猎物）。各类能力详见下文各子条目。

另见：[费用](costs.md#Costs)、[效果](effects.md#Effects)、[修饰限定词](qualifiers.md#Qualifiers)、[自指文本](self-referential-text.md#Self_Referential_Text)。

**关联关键词**：[**强制**](../keywords/forced.md) · [**显现**](../keywords/revelation.md) · [**生成**](../keywords/spawn.md) · [**猎物**](../keywords/prey.md) · [**激活**](../keywords/activate.md)

---

<a id="Abilities_Constant"></a>
<a id="abilities-constant"></a>
## 持续能力

*Constant Abilities* · `#Abilities_Constant` (条目 #9)

> 无特殊触发格式、只要卡牌在场（或满足特定状态条件）便始终自动生效的能力。

持续能力在牌面上以普通文本直接陈述，没有任何特殊格式前缀。只要承载该能力的卡牌在场，持续能力便始终与游戏状态交互。（部分持续能力会持续检测特定条件，通常带有“期间（during）”或“当……时/在……时（while）”等字眼；每当指定条件满足时，这类能力的效果即生效。）持续能力没有发动时点。

<a id="Abilities_Forced"></a>
<a id="abilities-forced"></a>
## 强制能力

*Forced Abilities* · `#Abilities_Forced` (条目 #10)

> 以粗体“强制 – ”标识，在满足指定时机点且能改变游戏状态时必须自动发动。

强制能力以粗体的“**强制** – ”（Forced – ）指令标识。强制能力会在指定时机点自动发动并与游戏状态交互。这类时机点通常以“当……时（when）”、“在……之后（after）”、“如果（if）”或“在……（at）”等词标明。

- 如果某项强制能力**没有可能改变游戏状态**，则该能力不会发动。
- 只要强制能力有可能改变游戏状态，每次到达其指定时机点时都**必须**发动。
- 时机点以“当……时（when...）”开头的强制能力，在到达指定时机点后、但其对游戏状态的影响尚未结算之前自动发动。
- 时机点以“在……之后（after...）”开头的强制能力，在指定时机点对游戏状态的影响结算完毕后立即自动发动。
- 对于任意给定的时机点，所有以相同方式引用该时机点的强制能力，必须先于任何以相同方式引用该时机点的 `[反应]` 能力（见下文）结算。

参见：[同时结算优先级](priority-of-simultaneous-resolution.md#Priority_of_Simultaneous_Resolution)。

**关联关键词**：[**强制**](../keywords/forced.md)

<a id="Abilities_Revelation"></a>
<a id="abilities-revelation"></a>
## 显现能力

*Revelation Abilities* · `#Abilities_Revelation` (条目 #11)

> 以粗体“显现 – ”标识，在调查员抽到遭遇卡、弱点或困境卡时结算。

显现能力见于遭遇卡或弱点卡上（以及《猩红钥匙》的“困境（Dilemma）”玩家卡），以粗体的“**显现** – ”（Revelation – ）指令标识，并在调查员抽取（或将卡牌加入手牌）时发动并结算（详见[显现](revelation.md#Revelation)）。

**关联关键词**：[**显现**](../keywords/revelation.md)

<a id="Abilities_Triggered"></a>
<a id="abilities-triggered"></a>
## 触发能力

*Triggered Abilities* · `#Abilities_Triggered` (条目 #12)

> 以 [免费]、[反应] 或 [行动] 图标开头的玩家可选发动能力，及其合法发动来源范围。

触发能力是指任何以 `[免费]` 图标、`[反应]` 图标或 `[行动]` 图标开头的能力。如果该能力包含一项或多项前置要求（费用和/或条件），这些要求会列于图标紧后方的文本中。玩家必须始终满足触发能力的前置要求，才能触发该能力。触发能力共有三种类型：

- **自由触发能力（`[免费]`）**：可在任意玩家窗口（Player Window）作为玩家能力触发（完整玩家窗口列表见[附录 II：时机与游戏流程](appendices/appendix-ii-timing-and-gameplay.md#Appendix_II_Timing_and_Gameplay)）。
- **反应触发能力（`[反应]`）**：带有特定触发条件，每当该触发条件满足时即可触发。例如：`[反应] 在你击败一个敌人后：`
  - 触发条件以“当……时（when...）”开头的 `[反应]` 能力，可在指定触发条件开始后、但其对游戏状态的影响结算之前使用。
  - 触发条件以“在……之后（after...）”开头的 `[反应]` 能力，可在指定触发条件对游戏状态的影响结算完毕后立即使用。
  - 每个 `[反应]` 能力在每次满足其指定条件时**只能触发一次**。例如，“在 X 发生后”触发的能力，在每次“X”发生时只能使用一次。
- **行动触发能力（`[行动]`）**：可在调查阶段中轮到玩家回合时，通过执行“启动（Activate）”行动来触发，且玩家必须为能力费用中的每个 `[行动]` 图标花费 1 个行动。

所有触发能力均遵循以下通则：
- 玩家控制卡牌上的触发能力，由该玩家在能力所指明的适当时机点自主选择是否触发。
- 只有当触发能力的效果**有可能改变游戏状态**，且其费用（如有）在计入生效的费用修正后**有可能全额支付**时，才能发动该能力。评估此可能性时，不考虑支付费用本身产生的后果或其他能力的联动。
- 一旦能力发动，玩家必须尽可能完整地结算其效果，除非效果文本使用了“可以（may）”一词（参见[可以](may.md#May)）。

*(FAQ 新增，游戏流程第 1.2 条)* 调查员被允许从以下来源使用触发能力（`[免费]`、`[反应]` 和 `[行动]` 能力）：
- 在场且由其控制的卡牌（包括其调查员卡本身）。
- 在场且与该调查员位于同一地点的冒险/场景卡牌（包括该地点本身、放置在该地点的遭遇卡，以及位于该地点的任意调查员威胁区中的所有遭遇卡）。
- 当前场景卡或当前密谋卡。
- 任何明确允许该调查员启动其能力的卡牌。

**第二季 / FAQ 补充**：FAQ 第 1.2 条补充了触发能力（包括 `[免费]` 和 `[反应]`）与“启动行动”适用完全一致的来源范围。

**关联关键词**：[**激活**](../keywords/activate.md)

<a id="Abilities_Keywords"></a>
<a id="abilities-keywords"></a>
## 关键词

*Keywords* · `#Abilities_Keywords` (条目 #13)

> 赋予卡牌特定规则机制的简写词条能力。

关键词是一种为其所在卡牌赋予特定游戏规则的卡牌能力（详见[关键词](keywords.md#Keywords)）。

<a id="Spawn_Instructions_and_Prey_Instructions"></a>
<a id="spawn-instructions-and-prey-instructions"></a>
## 生成指令与猎物指令

*Spawn Instructions and Prey Instructions* · `#Spawn_Instructions_and_Prey_Instructions` (条目 #14)

> 指示敌人入场时的生成地点以及追猎、交战时的目标调查员。

- **生成指令（Spawn instructions）** 指示敌人在入场时应生成在何处（详见[生成](spawn.md#Spawn)）。
- **猎物指令（Prey instructions）** 指示敌人在面临选择时应追逐和/或与哪位调查员交战（详见[猎物](prey.md#Prey)）。

**关联关键词**：[**生成**](../keywords/spawn.md) · [**猎物**](../keywords/prey.md)

<a id="Action_Designators"></a>
<a id="action-designators"></a>
## 行动标识

*Action Designators* · `#Action_Designators` (条目 #15)

> 以粗体标示的基础行动类型（如攻击、躲避、调查、移动），按能力文本修正后执行该类行动。

部分能力带有粗体的行动标识（例如 **攻击**（Fight）、**躲避**（Evade）、**调查**（Investigate）或 **移动**（Move））。启动此类能力时，按规则正常执行对应的指定行动，但依据该能力文本所述的方式进行修正。

**关联关键词**：[**攻击**](../keywords/fight.md) · [**躲避**](../keywords/evade.md) · [**调查**](../keywords/investigate.md) · [**移动**](../keywords/move.md) · [**交战**](../keywords/engage.md) · [**谈判**](../keywords/parley.md) · [**撤退**](../keywords/resign.md) · [**探索**](../keywords/explore.md)

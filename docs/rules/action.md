<a id="Action"></a>
<a id="action"></a>
# 行动

*Action* · `#Action` (条目 #18)

[← 返回规则参考](README.md) ｜ [词汇表 A–Z](glossary-index.md) ｜ [图书馆首页](../../README.md)

默认情况下，调查员在其回合开始时获得 3 个行动。这些行动可以花费来执行基本行动或非基本行动、启动行动触发的能力，或作为其他能力与效果的额外费用。执行行动时，先支付该行动的所有费用，然后结算该行动的后果。
- 调查员回合结束时，放弃所有未花费的行动。
- 如果调查员被指示在自己回合之外失去 1 个或多个行动，则其下一个回合中可执行的行动相应减少同等数量。
- 如果调查员被指示在自己回合之外获得 1 个或多个行动，则其下一个回合中可以额外执行同等数量的行动。

部分卡牌能力会指示调查员立即“执行（take）”一个行动。结算此类能力时，该调查员视为立即获得并花费一个行动，以执行一个符合条件的行动类型（通常由该能力本身决定）。即使发生在该调查员回合之外，这些效果也立即结算。
- 如果与 1 个或多个敌人交战的调查员结算了使其“执行”一个行动的能力，则会触发这些敌人的借机攻击。

另见“基本行动”与“触发能力”。

*出处：《阿卡姆魔典》v1.1 “Action”（第 2 页）*

<details>
<summary>规则勘误（旧版 / FAQ）</summary>

**旧版：**

在调查阶段轮到调查员的回合时，每位调查员允许执行至多 **3** 个行动。执行行动时，先支付该行动的所有费用，然后结算该行动的后果。

- 如果调查员被指示失去 1 个或多个行动，其在该轮内可执行的行动数相应减少同等数量。

*(FAQ 新增，游戏流程第 1.10 条)* 部分卡牌能力会赋予调查员“额外行动（additional actions）”。如果调查员在自己回合中拥有一项或多项额外行动，其执行的第一个符合该额外行动限定条件的行动，会自动优先消耗该额外行动。

*示例：黛西·沃克（Daisy Walker）的文本为：“你在你的回合中可以执行一个额外行动，但只能用于启动[[书籍]]的 `[行动]` 能力。”黛西每回合第一次启动[[书籍]]的 `[行动]` 能力时，会自动消耗这个额外行动，而非消耗她 3 个标准行动中的 1 个。*

- 如果某个行动同时符合调查员拥有的多项额外行动的条件，由该调查员选择消耗哪一项额外行动。
- 如果某项效果使调查员失去 1 个或多个行动，调查员在该回合可执行的标准行动先减少同等数量（**先失去标准行动**）。如果调查员仅剩额外行动，则随后以调查员选择的顺序失去这些额外行动。

*示例：某个效果使黛西失去 2 个行动。她在自己回合中可执行的标准行动减少 2 个。她不能选择“失去”自己的额外行动，除非那是她唯一剩余的行动。*

完整可用行动列表参见[2.2.1 调查员执行行动（若可行）](appendices/framework-event-details.md#2_2_1_Investigator_takes_an_action_if_able)。

**FAQ：**

FAQ 第 1.10 条明确了额外行动自动优先消耗，失去行动先扣除标准行动。

</details>

**关联关键词**：[**激活**](../keywords/activate.md)

---

<a id="Only_As_Your_First_Action"></a>
<a id="only-as-your-first-action"></a>
## “……仅作为你的第一个行动”（FAQ 新增，第 2.18 条）

*"...only as your first action" (added in FAQ, section 'Card Ability Interpretation', point 2.18)* · `#Only_As_Your_First_Action` (条目 #19)

> 限定为“第一个行动”的卡牌或能力必须实际花费回合的第一个行动，快速或免行动效果不可使用。

如果某张卡牌只能作为你的“第一个行动”打出，或其能力只能作为你的“第一个行动”触发，则它必须实际花费你的 1 个行动，且该行动必须是你在本回合中执行的第一个行动。如果它是快速牌、自由触发能力、忽略行动费用或发生在你的回合之外，则不能以此方式打出或触发。

**补充说明**：由 FAQ 第 2.18 条增补，澄清“第一个行动”不得用快速打出或免费用效果绕过。

**关联关键词**：[**快速**](../keywords/fast.md)

<a id="Take_An_Action_Vs_Perform_An_Action"></a>
<a id="take-an-action-vs-perform-an-action"></a>
## “获得/执行一个行动（Take an action）”与“执行/结算一个行动（Perform/resolve an action）”（FAQ 新增，第 2.19 条）

*"Take an action" vs "Perform/resolve an action" (added in FAQ, section 'Card Ability Interpretation', point 2.19)* · `#Take_An_Action_Vs_Perform_An_Action` (条目 #20)

> 区分允许“进行一个行动”（等价于获得并立即花费 1 行动，会触发借机攻击）与“结算一个行动（忽略行动费用）”。

- **进行/获得一个行动（Take an action）**：部分效果允许调查员“进行”特定类型的行动——例如厄休拉·唐斯（Ursula Downs）或“快手”（Haste）的能力。当效果允许调查员“进行”一个行动时，相当于其**先获得 1 个行动，然后立即花费该行动**去执行相应操作，因此需遵循正常执行行动的全部规则：可能会触发借机攻击、会计入统计已执行行动数的卡牌效果等。
- **执行/结算一个行动（Perform / resolve an action）**：另一些效果（例如“快拔枪套” Quickdraw Holster）允许调查员“执行”或“结算”一个行动。这类效果通常会指明忽略该行动的 `[行动]` 费用。在此情况下，并没有获得或花费任何行动，而是直接按文本规定结算该行动本身。

**补充说明**：由 FAQ 第 2.19 条增补（在中文卡面中两者有时均译作“执行”，判断核心在于是否花费/获得了行动还是“忽略其`[行动]`费用”）。

<a id="Basic_Action_Types"></a>
<a id="basic-action-types"></a>
## 基本行动类型（FAQ 新增，第 1.30 条）

*Basic Action Types (added in FAQ, section 'Game Play', point 1.30)* · `#Basic_Action_Types` (条目 #21)

> 列明 7 种基本行动（抽牌、资源、移动、调查、战斗、交战、躲避），启动、打出、撤退、谈判不属于基本行动。

**基本行动（Basic action）** 是指玩家无需任何其他修正或卡牌能力（包括粗体行动标识）即可完整执行并结算的行动。以下 7 项属于基本行动：**抽牌（Draw）**、**资源（Resource）**、**移动（Move）**、**调查（Investigate）**、**战斗/攻击（Fight）**、**交战（Engage）** 以及 **躲避（Evade）**。

**启动（Activate）**、**打出（Play）**、**撤退（Resign）** 和 **谈判（Parley）** **不属于**基本行动。

*示例：调查员可以使用“闭环”（Close the Circle）的能力来执行一次基本战斗（Fight）行动，但不能用它来**打出**一张带有战斗（Fight）行动标识的事件卡，因为“打出事件”不属于基本行动。*

*出处：《阿卡姆魔典》v1.1 “Basic Actions”（第 3 页）*

**补充说明**：由 FAQ 第 1.30 条新增，明确区分“基本行动”与卡牌能力/事件。

**关联关键词**：[**攻击**](../keywords/fight.md) · [**躲避**](../keywords/evade.md) · [**调查**](../keywords/investigate.md) · [**移动**](../keywords/move.md) · [**交战**](../keywords/engage.md) · [**谈判**](../keywords/parley.md) · [**撤退**](../keywords/resign.md) · [**激活**](../keywords/activate.md)

<a id="Gaining_Spending_And_Forfeiting_Actions"></a>
<a id="gaining-spending-and-forfeiting-actions"></a>
## 获得、花费与放弃行动（FAQ 新增第 1.31 条，v2.5 更新）

*Gaining, Spending, and Forfeiting Actions (added in FAQ, section 'Game Play', point 1.31, updated FAQ v2.5)* · `#Gaining_Spending_And_Forfeiting_Actions` (条目 #22)

> 说明行动在整备阶段 4.2 重置、回合结束时未用行动弃权，以及调查员开局固定拥有 3 个行动。

调查员在整备阶段（Upkeep phase）的步骤 4.2[重置行动](appendices/framework-event-details.md#4_2_Reset_actions)时获得行动。在调查员回合结束时（调查阶段步骤 2.2.2），所有未使用的行动均会放弃。调查员可能在自己的回合之外因卡牌效果而失去行动，但除非卡牌效果明确授予，否则不得在自己回合之外自愿花费行动。

*注意：调查员开局时**始终**拥有 3 个行动。*

**补充说明**：FAQ v2.5 明确增补“调查员开局时始终拥有 3 个行动”，防止部分效果在第一轮无神话阶段时对行动数产生歧义。

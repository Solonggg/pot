# 做装通货行为模块化重构 · 设计定稿

> 日期:2026-07-14。作者:wangjie。
> 定位:把 `craft-solver/mdp/` 里按「阶段」横切的通货语义,重构为按「通货」纵切的行为模块,
> 并给每个动作补上**结构化效果记录**。这是一次**无损重构**——公共 API 与全部数值零变化,
> 现有测试不改任何断言全绿。

---

## 0. 动机

单个通货的语义此前按"阶段"切散在四处:
- `actions.ts` —— 合法性判定 + 变体维度枚举;
- `transition.ts` —— 随机通货概率转移;
- `macro.ts` —— 确定性宏边转移;
- `cost.ts` —— 成本分解(通货英文名×期望数量)。

微调一个通货(例如给崇高加一个变体维度)要跨 3~4 个文件对照,心智负担大。用户诉求:
1. **每个通货的用途单独抽取方法**,更容易微调;
2. **类似的通货用同一接口/抽象实现**;
3. **效果要结构化记录**——删除的词缀是前缀/后缀/随机、增加的词缀在哪侧、增加的条目与数值
   (不同物品类型可能不同)。

---

## 1. 目录与接口

新增 `src/shared/craft-solver/mdp/behaviors/`:

```
types.ts        — CurrencyBehavior 接口 + StructuredEffect + EnumerateCtx/CostItemsCtx + MdpCostItem
shared.ts       — 共性助手:池聚合(poolAgg/aggCache 缓存原样保留)、加词/删词分布、填充分层、
                  lock 预知折叠(foldLock)、命中写入、成本横切(lockItems/targetById)、
                  池覆盖判定(essence/desecrate/socketCoversTarget)、MDP_CURRENCY、MACRO_KINDS
transmute / augment / regal / alchemy / essence / exalt / chaos / annul /
perfect-essence / desecrate / fracture / socket / serle / astrid  ← 每通货一个文件
registry.ts     — REGISTRY(kind→behavior)+ REGISTRY_ORDER(枚举遍历序)
```

接口(项目无 class 先例,用 TS interface + 普通对象模块实现,共性走 shared.ts 助手函数而非继承,
与既有函数式风格一致——刻意选择):

```ts
interface CurrencyBehavior {
  kind: MdpActionKind
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[]         // 合法动作变体(含预兆维度笛卡尔积)
  transitions(s: AbstractState, a: MdpAction, ctx: MdpContext): Transition[]  // 原始转移分布(预知折叠由上层统一施加)
  costItems(a: MdpAction, ctx: CostItemsCtx): MdpCostItem[]           // 通货英文名×期望数量
  effect(a: MdpAction): StructuredEffect                              // 结构化效果记录
}
```

`EnumerateCtx` 由 `enumerateActions` 从抽象状态**预算一次**(missing/use/openPrefix/openSuffix/total/
missGen/anchored 等),各 behavior 直接取用不重算。

---

## 2. StructuredEffect(承力,非装饰)

```ts
interface StructuredEffect {
  setRarity?: 'magic' | 'rare'
  removed?: { side: 'prefix' | 'suffix' | 'random' | 'whittle'; count: number }
  added?: { side: 'prefix' | 'suffix' | 'random' | 'both'; count: number;
            minFloor?: number; homogenising?: boolean; guaranteedTargetId?: string }
  slots?: string[]  // crafted/desecrated/fracture/socket/capSuffix/capCrafted
}
```

**为什么它不是死数据(两处承力)**:

a) **UI 消费**:`MdpPlanStep` 增加 `effect: StructuredEffect` 字段,由 `behavior.effect(action)` 在 `plan.ts`
   的 `walkPolicy`/`extractTopPlans` 填充;`CraftSimView` 步骤行用它渲染一行小字效果说明
   (如「转为稀有 · 加1条前缀词(≥ilvl50池) · 占工艺槽」),中文文案在视图层 `effectText()` 拼,
   遵守金色纪律(仅取 `--faint` 文字系颜色)。

b) **一致性测试**:`test/shared/craft-solver/mdp/behaviors/effect-consistency.test.ts` 对每个 behavior 的
   每类枚举变体断言 effect() 与 transitions() 吻合:
   - `setRarity` → 全部后继 rarity 一致;
   - `added.guaranteedTargetId`(精髓/亵渎/镶嵌保证词)→ 全部后继该目标命中;
   - `removed.side=prefix|suffix`(定向删)→ 全部后继该侧占用单调不增;
   - `added.side=prefix|suffix` 且非保证词(定向随机加)→ 存在后继该侧占用 +1;
   - `slots-only`(fracture/serle/astrid)→ effect 至少声明占槽。
   并断言 14 个 kind 全部覆盖。

**关于"不同物品类型不同条目/数值"**:具体条目与数值由「物品类型对应的词缀池」(`CraftRoutePools`,
按基底从 craft_mod/craft_weight 查得)在求解期决定;StructuredEffect 记录的是**池过滤器**
(minFloor 缩池 / homogenising 同 tag / guaranteedTargetId 锁定条目),同一通货对不同物品类型自然给出
不同条目/数值。

---

## 3. 薄壳分发(公共 API 与数值零变化,硬门槛)

`actions.ts` / `transition.ts` / `macro.ts` / `cost.ts` 保留全部导出签名,内部改为按 registry 分发;
`step.ts` / `solve.ts` **零改动**。各分支代码**原样搬移**为主,只做归拢所需的最小整形,不"优化"概率公式
或数值路径。

- **`enumerateActions`**:保留签名 `(s, targets, pools, homogenisingOk=false, boneFloors=[0])`,
  内部预算 `EnumerateCtx` 后按 `REGISTRY_ORDER` 逐 behavior 调 `enumerate` 拼接。
- **`applyAction`**:`MACRO_KINDS.has(kind) ? [] : foldLock(s, a, REGISTRY[kind].transitions(...))`。
- **`applyMacro`**:`MACRO_KINDS.has(kind) ? REGISTRY[kind].transitions(...) : []`。
- **`mdpCostItems`**:`REGISTRY[kind].costItems(a, { targets, pools, baseCode })`。
- 预知(lock)折叠 `foldLock`、`mergeTransitions`、`MdpContext/Transition/PoolAgg` 类型仍从
  `transition.ts` 对外可见(`MdpContext/Transition/PoolAgg` 定义留在 transition.ts,
  helpers 移入 shared.ts 再由 transition.ts 转出),兼容既有 import。

### 3.1 枚举序决策(关键)

旧 `enumerateActions` 的枚举序是**按稀有度分段**的:
- normal:transmute → alchemy(×3 gen)
- magic:augment → regal(×) → alchemy(×3) → essence
- rare:exalt → chaos → annul → perfect-essence → desecrate → fracture
- 全稀有度殿后:socket → serle → astrid

枚举序影响 `startPlans` 并列排序与 policy 粘性(浮点并列时 argmin/stable-sort 取枚举先者),
**必须逐条一致**。

**决策:扁平 registry 单次遍历即可复现,无需按稀有度分支。**
因为 augment/regal/essence 是 magic 专属、alchemy 是 normal|magic 专属,只要每个 behavior 自身
按稀有度门控(不适用返回 `[]`),用固定扁平序

```
transmute, augment, regal, alchemy, essence, exalt, chaos, annul,
perfect-essence, desecrate, fracture, socket, serle, astrid
```

遍历,normal 自然产出 `transmute, alchemy`、magic 产出 `augment, regal, alchemy, essence`、
rare 产出 `exalt … fracture`,与旧实现逐条等价(已用 actions.test.ts / warstaff 对拍验证)。

### 3.2 模块依赖(避免运行时循环)

`MDP_CURRENCY`(值)从 actions.ts 移入 shared.ts,使 behaviors 只**类型** import actions(erased),
不产生 `actions ↔ behaviors` 运行时环。值依赖图为 DAG:
`actions/transition/macro/cost → registry → behaviors → shared → state`;
behaviors 对 `../actions`、`../transition` 均为 type-only import。

---

## 4. craft-model 死代码清理(顺带)

`src/shared/craft-model/`(catalog.ts + index.ts 的 canApply/apply 引擎)在产品链路零消费。处理:
- `Rarity` 唯一消费点 `craft-solver/types.ts` 内联为 `'normal' | 'magic' | 'rare'`(去 `Extract`);
- `ItemTag` 唯一消费点 `renderer/modifier/craft.ts` 内联本地 `type ItemTag`;
- 删除 `src/shared/craft-model/` 与 `test/shared/craft-model/`,全仓 grep 确认无代码残留
  (`pipeline/build-craft/data/craft-currency/README.md` 有一处历史性 prose 提及,非 import,保留)。

---

## 5. 验收(全部通过)

1. **数值无损**:`test/shared/craft-solver/` 全部测试不改任何数值断言全绿;warstaff-6T1 基线对拍
   `states=16412 transitions=1720386`、真实价格 `V0=166626.51` 重构前后逐位一致。
2. 新增 effect↔transitions 一致性测试全绿(8 用例,14 kind 全覆盖)。
3. `npm run typecheck` / `npm test`(850 passed,4 skipped)/ `npm run check:data` 通过。
4. UI 自验:electron-vite build 后 POT_SHOT 截图 craftsim 页无回归;效果小字数据流由一致性测试 +
   plan.test + worker 纯数据序列化覆盖。

---

## 6. 风格约束

- 外科手术式:behavior 文件不加防御性代码、不写"未来可能用"的钩子。
- 每个 behavior 文件头注释一句话说明该通货机制与官方出处(沿用旧分支注释,不新编内容)。

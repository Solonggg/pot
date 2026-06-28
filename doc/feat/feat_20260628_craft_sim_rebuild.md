# 模拟做装模块重构交付记录

作者：wangjie

日期：2026-06-28

## 背景

本次重构参考 `frankthetank001/POE2-PathOfCrafting` 与 `WladHD/pyoe2-craftpath` 的做装思路，将旧的“勾选目标后给出静态推荐”改成“从当前物品状态出发，围绕目标 T 级约束搜索可执行路线”。

## 核心思想

POE2 做装不是单步抽奖表，而是状态转移问题：

1. 先定义起始物品：基底、物品等级、稀有度、已有前后缀、是否有阻塞词。
2. 再定义目标：指定词缀 family/stat、前后缀、来源、T 级约束。
3. 每个通货动作都必须从当前状态合法传播到下一个状态。
4. 如果已有同 family 低 T 词缀，必须先标记为 unwanted，并搜索无效石、混沌石、完美精髓等清理路线。
5. 路线输出必须给出每步概率公式，而不是只给一个结论。

## 已落地功能

- 新增 tier-aware 状态模型与目标分析。
- 新增 normal/desecrated/essence/socket 词缀池命中概率计算。
- 新增路线搜索器，支持 Exalted Orb、Orb of Annulment、Chaos Orb、Essence、Perfect Essence、Desecration、Socket。
- 重构模拟做装页面：
  - 选择基底后添加目标词缀。
  - 每个目标可设置 `任意 T`、`至少 T`、`精确 T`。
  - 可添加已有低 T 同 family 词缀，页面会提示“需要清理”并给出清理路线。
  - 右侧展示候选路线、每步通货、成功率、概率公式、通货期望消耗。

## 验证

已通过：

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts test/renderer/views/CraftSimView.test.tsx
npm run typecheck
```

## 已知边界

- 粘贴物品目前仍主要用于识别基底、物等和占位数，尚未把每条粘贴词缀完整还原为显式 `CraftAffixInstance`。
- 当前页面先覆盖“指定 T 级目标 + 低 T 阻塞清理 + 路线公式”，后续可继续扩展锁前/锁后、裂界、腐化、显式 crafted 槽等高级状态输入。

## 追加修正

2026-06-28 继续修正：

- 目标词缀处只保留 T 阶数字输入，语义固定为“至少 Tn”，不再让用户选择 `任意 / 至少 / 精确`。
- 路线搜索新增 `Fracturing Orb` 传播：当稀有物品已有 4 条词缀且存在达标目标时，可按 `1 / 当前词缀数` 锁定该目标；后续优先展示 `分裂石 -> 混沌石` 这类保留低权重目标、再洗另一个目标的路线。
- 缺少 `statId` 的复合 family 词缀不再禁用，使用 family 作为目标身份参与点选和权重计算。

2026-06-28 再次修正：

- 去掉单独的“目标物品”区域，目标 T 阶直接在目标词缀 family 行内用按钮选择。
- 每个 family 行增加“已有 Tn”按钮，用于标记底材当前已经带有的词缀；低于目标 T 阶时会触发清理分析。
- UI 创建目标时使用 `source:any`，使普通池、精髓、亵渎、镶嵌等来源都能进入候选路线。
- 路线排序中提高“清理阻塞词缀”和 `Abyssal Bone` 的优先级，避免结果只展示崇高石随机填充。

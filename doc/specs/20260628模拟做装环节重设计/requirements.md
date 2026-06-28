# 模拟做装环节重构需求

## 背景

当前模拟做装页仍然是“目标 family 勾选 + 候选步骤拼装”。它不能表达一件真实物品从当前状态到目标状态的变化，也不能回答用户最关心的问题：

- 我要做指定 T 级词条，例如某前缀必须 T1，是否可达，概率是多少？
- 物品上已有同类低 T 词条时，是不是已经堵住了目标，需要先清掉？
- Chaos、Annul、Perfect Essence、Omen 到底是在降低风险，还是只是页面文案？
- 为什么某条路线不可用，是稀有度、槽位、已有词缀、物等、family 冲突、腐化，还是数据缺口？

这次重构目标不是继续给旧 `solvePaths()` 增加分支，而是把模块改为“真实状态模拟器”：用户先定义起始物品和目标物品，系统再基于通货动作搜索可行路径。

## 调研依据

参考项目：

- [WladHD/pyoe2-craftpath](https://github.com/WladHD/pyoe2-craftpath)
- [frankthetank001/POE2-PathOfCrafting](https://github.com/frankthetank001/POE2-PathOfCrafting)

从 `pyoe2-craftpath` 得到的关键结论：

1. 做装目标不是勾选 family，而是 `starting_item` 与 `target_item` 两个完整物品快照。
2. 每个目标词缀包含词缀 id、是否裂界、tier 约束。tier 约束分为 `Exact` 和 `Minimum`。
3. 当前物品上的词缀如果不在目标中，或同词缀但 tier 不满足目标，会被判定为 unwanted。
4. `target_proximity` 是搜索剪枝核心：只保留让物品更接近目标的动作；否则玩家应该停止或回退。
5. 每个通货是独立 propagator：Transmute、Augment、Regal、Exalt、Chaos、Annul、Essence、Desecration 等分别输出下一批可能状态与概率。
6. Exalt 类动作需要按可用词缀池总权重计算概率；`Minimum T2` 表示 T1/T2 都可命中，`Exact T2` 只命中 T2。
7. 已存在同 affix 时不能再 roll 同 affix。已有低 T 词缀不等于目标达成，应当成为待清理状态。
8. Chaos 是“删一条 + 加一条”，成功率是删中 unwanted 的概率乘以新增目标词缀的概率。
9. Annul 只应在可以删除 unwanted 时作为正向路径；裂界词不可删除。
10. Perfect Essence 的真实用法经常需要临时 filler 和 Crystallisation Omen 保护目标词，不应只显示 warning。

从 `POE2-PathOfCrafting` 得到的关键结论：

1. 页面应维护可回放的物品状态、历史、消耗、动作记录，而不是只输出一段推荐文案。
2. 通货必须先做合法性校验：稀有度、空位、腐化、可删除词缀、目标槽位都要给出明确原因。
3. `ItemModifier` 应包含 tier、required_ilvl、weight、mod_group、tags、essence/desecrated/fractured/crafted 标记。
4. `ModifierPool` 是核心基础设施：所有可用池过滤、权重命中、互斥组、精髓池、亵渎池都应集中处理。
5. Omen 不是说明文字，而是通货动作的规则变体，例如定向前/后缀、删除最低 item level、限制亵渎池。

## 核心思想

POE2 做装的核心不是“生成一条漂亮路径”，而是：

1. 定义目标：目标词缀必须明确到前后缀、stat/family、tier 模式、目标来源。
2. 识别状态：当前物品每条已有词缀都要知道身份、tier、来源、是否可删除。
3. 区分好坏：满足目标的是 wanted，不满足目标或阻塞目标的是 unwanted。
4. 只模拟正向动作：加法动作只保留命中目标的结果；删除动作只保留删掉 unwanted 或保护目标的结果。
5. 显示概率和失败原因：用户要知道这一步为什么合法、概率怎么算、失败后应停止还是继续。
6. 路径只是状态图上的排序结果：搜索与排序分离，先找可达状态，再按成功率、成本、步数、风险排序。

## 功能需求

### 1. 起始物品编辑

页面必须支持用户建立一件起始物品：

- 基底类别。
- 物品等级。
- 稀有度：普通、魔法、稀有。
- 腐化状态。
- 前缀列表、后缀列表。
- 每条已有词缀可选择：
  - 词缀 family/stat。
  - T 级。
  - 前缀或后缀。
  - 是否裂界。
  - 是否 crafted。
  - 是否 desecrated。
  - 是否未知词缀。

粘贴导入可以先作为辅助入口，但导入失败或识别不全时，用户必须能手动补齐每条词缀。

### 2. 目标物品编辑

页面必须支持定义目标词缀，而不是只勾选 family：

- 目标前缀或后缀。
- 目标 family/stat。
- 目标 tier 模式：
  - 任意 T。
  - 最低 T，即 T1 到指定 T 都接受。
  - 精确 T，只接受指定 T。
- 目标来源：
  - 普通词缀池。
  - 精髓保证词。
  - 亵渎词缀。
  - 孔位/符文。
- 是否必须保留已有目标词。

验收主线：用户必须能表达“我要某个前缀 T1”“我要某个后缀 T2 或更好”“我只接受精确 T3”。

### 3. 目标判定

系统必须能判断：

- 当前物品是否已经满足所有目标。
- 缺少哪些目标。
- 哪些已有词缀是 unwanted。
- 哪些已有词缀堵住了目标 family。
- 哪些槽位已满导致目标不可加入。
- 已有同 stat/family 但 tier 不满足时，应标记为需要清理或替换。

### 4. 词缀池与概率

系统必须基于当前 `craft.json` 提供：

- 按基底、前后缀、ilvl、family、tier 过滤可用池。
- 按 weight 计算命中概率。
- 支持 tier 模式：
  - 任意 T：同 stat/family 全部可用 tier 权重。
  - 最低 T：`tier <= targetTier` 的权重。
  - 精确 T：`tier === targetTier` 的权重。
- 排除已被当前物品占用的 family。
- 排除当前数据中无法支持的来源，并给出数据缺口提示。

当前数据缺口必须显式暴露：`craft.json` 目前没有完整官方 exclusion group 和完整 Omen 配置，第一版不能宣称与 CraftOfExile 完全一致。

### 5. 动作模拟

第一版必须覆盖这些动作：

- Orb of Transmutation：普通变魔法并添加目标词缀。
- Orb of Augmentation：魔法装补目标词缀。
- Regal Orb：魔法变稀有并添加目标词缀。
- Exalted Orb：稀有装添加目标词缀。
- Orb of Annulment：删除 unwanted，计算删中概率。
- Chaos Orb：删除 unwanted 后添加目标词缀，概率为删除概率乘新增概率。
- 普通/高阶精髓：魔法变稀有并保证目标。
- Perfect/Corrupted Essence：稀有装删除一条并保证目标，必须计算删除风险。
- Crystallisation Omen：对 Perfect Essence 的删除侧做限制。
- Dextral/Sinistral Exaltation：对 Exalt 的新增侧做限制。
- Dextral/Sinistral Annulment：对 Annul 的删除侧做限制。
- Dextral/Sinistral Erasure：对 Chaos 的删除侧做限制。
- Omen of Whittling：按最低 item level 删除候选，而不是按 tier 数字。
- Desecration：作为独立来源池，第一版按当前数据近似概率并标记近似。
- 孔位/符文：作为确定性收尾。

### 6. 路径搜索

系统必须从起始物品状态开始搜索：

- 每个状态有稳定签名，避免循环。
- 每个动作只保留正向结果。
- 每条边包含动作、通货组、概率、下一状态、解释、失败原因。
- 找到目标状态后生成候选路径。
- 排序维度：
  - 成功率高。
  - 成本低。
  - 步数少。
  - 风险提示少。
  - 数据近似少。

### 7. 页面功能

页面结构应改为可操作模拟器：

- 左侧：起始物品编辑。
- 中间：目标物品编辑和词缀池浏览。
- 右侧：路径推荐、当前候选步骤、概率、消耗、失败原因。
- 底部或抽屉：动作模拟历史、撤销/重做、状态对比。

用户必须能点开任一步看到：

- 当前状态。
- 选择该动作的原因。
- 命中目标。
- 概率公式。
- 失败分支建议：停止、回退、继续清理、换目标。

### 8. 兼容性

- 保留当前词缀库、价格、翻译、craft.json 管线。
- 可以替换 `CraftSimView` 的内部交互结构。
- 不要求兼容旧 `solvePaths()` 输出形态，但必须有迁移层避免其他测试和页面一次性崩坏。
- 不新增后端服务。
- 不直接移植 Rust/Python 代码。

## 非目标

- 不在第一版补齐完整 CraftOfExile 数据。
- 不在第一版实现所有 Omen。
- 不在第一版保证粘贴文本能 100% 还原所有词缀身份。
- 不做交易搜索、价格系统或词缀库页面的大重构。
- 不把近似概率包装成精确概率。

## 验收标准

### 指定 T 级主线

1. 用户能选择某个目标词缀并设置 T1。
2. 用户能选择某个目标词缀并设置 T2 或更好。
3. 用户能选择某个目标词缀并设置精确 T2。
4. 命中概率随 tier 模式改变。
5. 起始物品已有同 family 低 T 时，系统不判定达成，必须提示需要清理或替换。

### 起始物品状态

1. 能手动添加已有前缀/后缀。
2. 能标记未知词缀并让其占槽但不占 family。
3. 能标记裂界词，Annul/Chaos/Perfect Essence 不会删除它。
4. 腐化且目标未达成时，不继续扩展路径。

### 动作与概率

1. Exalt/Regal/Augment/Transmute 按权重池计算目标命中概率。
2. Annul 只把删除 unwanted 作为正向路径。
3. Chaos 概率为删除 unwanted 概率乘新增目标概率。
4. Perfect Essence 能显示删除目标风险。
5. 有 Crystallisation Omen 时，Perfect Essence 的删除池按前/后缀限制。
6. 必要时能产生“先垫 filler，再 Perfect Essence”的候选路径。

### 页面可用性

1. 不选目标时不给出伪路径。
2. 目标不可达时显示原因，而不是空白或错误方案。
3. 每条推荐路径可以查看完整步骤和每一步概率。
4. 用户能在页面上直接模拟“当前状态下一次通货动作”的结果。
5. 路径候选至少显示 Top 3，并可切换查看。

### 工程验证

实现完成后至少运行：

- `npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/renderer/views/CraftSimView.test.tsx`
- `npm run typecheck`
- `npm run dist`

如果 `npm run dist` 因 Windows 进程锁定失败，必须先定位并关闭占用 `dist/win-unpacked/Pot.exe` 的进程，不能把 EBUSY 当作构建通过。

## 交付记录要求

实现完成后补充交付记录：

- `/doc/feat/feat_20260628_craft_sim_rebuild.md`

记录内容至少包含：

- 目标 tier 模式。
- 起始物品状态模型。
- 通货动作覆盖范围。
- 数据近似边界。
- 测试与打包结果。

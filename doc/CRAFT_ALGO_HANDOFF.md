# 模拟做装 · 算法与设计交接文档（供后续 AI 模型继续优化）

> 读者：接手本模块的任何 AI 模型（如后续 fable5 等）或人类开发者。
> 目的：把"做装思路 / 推荐算法 / 架构 / 环境约束 / 已知边界 / 路线图 / 协作方式"一次讲清，
> 让你**无需重新摸索**即可继续优化。本文是单一事实来源，改动重大设计时请同步更新本文。

---

## 0. 一分钟速览

- 功能：PoE2（流放之路2）桌面工具里的「模拟做装」页——用户选基底/属性类别/物等，点选想要的词缀（带 T 阶），
  系统给出**做出这些词缀的方法 + 概率 + 期望花费**，并对不可做的组合给出原因。
- 两套求解器（都在 `src/shared/craft-solver/`，纯函数、可测、无 UI 依赖）：
  1. **精确路径搜索 `solveCraftRoutes`**（happy-path 状态搜索，参考 pyoe2-craftpath）——按真实词缀权重算每步精确概率，输出多条路线，UI 按"花费"排序作为"省钱备选"。
  2. **保底/确定性规划 `solveGuaranteedPlan`**（本项目核心思路）——"概率优先"，给每个目标分配最优获取方式（精髓保证 / 亵渎 / 定向预兆循环），给足通货即必成，输出每条目标的期望次数与期望通货。UI 作为**头部「最稳·保底方案」**。
- UI：`src/renderer/src/views/CraftSimView.tsx`（单文件）。
- 数据：`src/renderer/src/assets/craft.json`（按基底类别 × 前后缀 × family × tier）。
- 测试：因沙箱限制无法跑官方 vitest，用自建离线测试臺 `tools/`（见 §6）。**改动后务必跑通。**

---

## 1. 做装思路（领域知识 / 算法目标）

这些是与资深玩家确认过的做装哲学，必须体现在推荐算法里：

1. **高价值底材：确定性 > 成本。** 拿到好底材时，目标是"不计成本尽量 100% 做出毕业装"，
   所以概率优先级高于花费。便宜的烂底材才优先省钱。→ 我们提供「最稳·保底方案」与「省钱备选」两类。
2. **善用预兆做指定词缀 / 缩小词缀池。** 定向预兆（左/右手）让通货只作用于指定前/后缀侧，
   等价于"只在更小的池里 roll 目标"，单次命中率大幅提高。永远优先"缩池定向"而不是盲目拼概率。
3. **风险排序：先做不确定（低概率）的词缀，后做高概率/可保证的词缀**（除非成本倒挂）。
   原因：若早期失败，底材几乎是白板，弃掉重买代价小；若已做到 5-6 条只差最后一步低概率 roll 失败，
   前面所有投入全废。→ `solveGuaranteedPlan` 把期望次数高的目标排在前面。
4. **替换循环 → 100%。** 例：要 3 条后缀——用精髓保证 1 条、亵渎揭示 1 条、最后 1 条用
   右旋抹除/右旋混沌不断替换后缀直到命中。每步只动目标侧、不破坏已成型词缀，给足通货即必成。
   由此可引申大量精巧方案。
5. **卡基底等级屏蔽废词。** 选一个刚好的物品等级，可让高等级"废词缀"无法出现（mod 有出现等级下限），
   池子变小 → 目标命中率提高。（已支持物等过滤与按 family 重算权重；"自动建议最优物等"见路线图 §7。）
6. **通货机制随版本变。** 后续版本可能增删改通货/预兆/效果。设计必须**数据化、易兼容版本更新**（见 §7）。

参考资料（已并入上述思路；原始视频/文档因环境无法抓正文，仅取到主题）：
- POE 魔法学院"做装王朝 +5 项链"思维导图：蓝装满词 → 富豪石 → 遗存骸骨(亵渎)**不解密当垫词** → 破碎(分裂)不锁亵渎词（1/4→1/3）→ 混沌洗 → 预兆解密。**已实现**：见 `desecrateDecoyEdges` + `fractureEdges`（亵渎词不入分裂池）。
- B 站"公式化必出珠宝/无需削切毕业项链/GhazzyTV 进阶指南"：核心都是"确定性做装"（精髓保证 + 预兆定向 + 必要时分裂锁定 + 亵渎），已并入 `solveGuaranteedPlan` 与 `solveCraftRoutes`。

---

## 2. 架构总览

```
src/shared/craft-solver/        # 纯函数求解层（无 React 依赖，可单测）
  types.ts        # CraftItemState / CraftAffixInstance / TargetAffixSpec / CraftRoute* / SolMod...
  state.ts        # analyzeTargets()（已满足/缺失/unwanted/阻塞）、stateSignature()、tierMatches()、makeUnknownAffix()
  pool.ts         # evaluatePoolHit()：按基底/前后缀/ilvl/family/tier 过滤池，算精确命中概率 = 目标权重/可用总权重
  propagators.ts  # 每个通货 = 一个传播器，产出"下一状态 + 该步精确概率 + 公式 + 说明"（happy-path 剪枝）
  search.ts       # solveCraftRoutes()：beam search 找到目标态，路径概率=各步连乘，期望消耗=Σ 1/概率，排序
  feasibility.ts  # craftFeasibility()：合法性（前后缀≤3、同侧 family 不重复、词缀存在、目标 T 阶在物等可得）
  guaranteed.ts   # solveGuaranteedPlan()：保底/确定性规划（精髓+亵渎+定向预兆循环），概率优先
  index.ts        # 统一导出 + SolMod/SolEssence/SolSocket 等接口

src/renderer/src/modifier/craft.ts   # 读 craft.json → CraftClass[]；familyTitle()/currencyName()/modText() 三语；
                                    # CRAFT_GROUPS（基底分组）、classTags()、family 翻译 override
src/renderer/src/views/CraftSimView.tsx  # 唯一 UI：基底/类别/物等按钮、词缀选择、保底方案 + 省钱备选 + 推荐底材
src/renderer/src/assets/craft.json       # 词缀数据（见 §4）
src/renderer/src/i18n/locales/{cn,tw,en}.ts  # 文案（key 以 craftsim.* 为主）
src/renderer/src/styles/craftsim.css     # .cs2-* 样式
pipeline/build-craft/index.mjs           # 从 poe2db 抓词缀 → craft.json（需联网，见 §4/§7）
```

设计原则：**领域逻辑全在 `craft-solver`（纯函数、可测）**；UI 只做"组装输入 + 展示输出"。
新增/改算法时优先改 `craft-solver`，UI 尽量薄。

---

## 3. 推荐算法详解

### 3.1 精确路径搜索 `solveCraftRoutes`（省钱备选）
- 思路同 pyoe2-craftpath：从起始物品出发做 **happy-path 状态搜索**——加法通货只保留"命中某个缺失目标"的边，
  删除通货只保留"删掉 unwanted / 腾位"的边，避免状态爆炸。
- 每条边（通货）携带**精确概率**（`evaluatePoolHit` 按真实权重算 `目标权重/可用总权重`）+ 公式 + 说明。
- 路径概率 = 各步概率连乘（"一次干净序列"的成功率，对指定多 T1 通常很低，属正常）。
- **期望消耗 = Σ(1/各步概率)**，即"重复直到成功"的期望通货量（这是给玩家看的关键值）。
- 已建模通货/预兆（`propagators.ts`）：蜕变/增幅/富豪/点金（起手到稀有）、崇高（+高阶/完美崇高=按 mod 等级下限缩池）、
  混沌（删+加）、无效、分裂（亵渎词不入分裂池，支持"亵渎垫词 1/4→1/3"）、亵渎、精髓（魔→稀保证）、
  完美精髓（删 1+保证顶阶，配结晶预兆+垫词处理 pyoe2 提到的边界）、盛大崇高预兆（一次加两条）、左右手/磨损/抹除/结晶预兆。
- UI 调用：`{topN:6, maxDepth:8, beamWidth:160}`，再按"期望花费"排序作为「省钱备选」。

### 3.2 保底/确定性规划 `solveGuaranteedPlan`（最稳方案 = 本项目核心）
- 对每个目标，在"其余目标已就位"的竞争池下算：普通定向命中率、亵渎命中率、是否有完美精髓。
- **分配**：完美精髓制造槽只 1 个 → 给"最难（普通命中率最低）且可精髓"的目标（1 次必成）；
  其余目标在「普通定向预兆崇高/混沌循环」与「亵渎循环」中取期望次数更少者（缩池定向最大化单次命中率）。
- **风险排序**：期望次数多（最难）的排前面先做。
- **保底判定**：所有目标都有 chance>0 的获取方式 → "给足通货必成"。输出每条目标的期望次数 + 期望通货合计。
- 这正是思路 §1.1/§1.2/§1.3/§1.4 的落地。UI 作为头部「最稳·保底方案」，标"给足通货必成" + 期望花费。

### 3.3 还没做/可改进（见 §7 路线图）
- 替换循环目前用"omen-exalt 期望次数"近似；满位时应显式走"混沌定向抹除替换"，并精确建模"不破坏已成型词缀"。
- 风险排序只在保底规划里按期望次数；`solveCraftRoutes` 的"重排步序使风险前置"未做。
- 卡物等屏蔽废词只做了"按选定物等过滤"，未做"自动建议最优物等"。

---

## 4. 数据模型（craft.json）

- 由 `pipeline/build-craft/index.mjs` 从 poe2db 抓取生成（需联网）。结构：
  ```
  { version, builtAt, classes: { <ClassCode>: {
      label:{en,cn,tw},
      prefix: RawRow[], suffix: RawRow[],
      desecrated:{prefix:RawRow[], suffix:RawRow[]},
      corrupted: RawRow[], essence: RawEss[], socketable: RawSoc[]
  } } }
  RawRow = [family, name, tier, ilvl, weight, textEn, statId]   # statId 关联 modifier 取三语
  RawEss = [gen('p'/'s'), essenceName, textEn, statId, isPerfect(0/1), removes(0/1)]
  ```
- **关键坑 1（已修）：合并 family 导致 T 阶错。** 管线抓了护甲的 str/dex/int 变体但**合并去重**成一个池，
  于是"护甲/闪避/能量护盾"同属 `BaseLocalDefences` family，T 阶跨三种属性混编（T1 护甲/T2 闪避/T3 护盾…）。
  → 解决：UI 层 `filteredClass()` 先按**属性类别**过滤防御词条（按 textEn 是否含 Armour/Evasion/Energy Shield），
  再 `reTierMods()` **按 family 重新连续编号 T 阶**（同 family 按 ilvl 降序 = 真实游戏 T 阶）。
- **关键坑 2（已修）：完美精髓 statId 与池内不一致。** 完美精髓有自己的高阶 stat id，匹配不到池内词缀。
  → 解决：`solverPools()` 用"同名词根回推 family"（去掉 Lesser/Greater/Perfect 前缀，用普通精髓的 statId→family）。
- **每条词缀的 ilvl = 出现等级下限**；求解器按 `mod.ilvl <= 物等` 过滤，并在剩余池上重算权重（思路 §1.5 已部分落地）。
- **属性类别**目前靠 textEn 启发式拆分（offline）；最严谨要重跑管线按变体单独存池（需联网，见 §7）。

---

## 5. UI 约定（CraftSimView.tsx）

- 左栏：基底/类别/物等**按钮**点选（`.cs2-pick-btn`，物等含 70/75/80/81/82 + 自定义输入）；
  护甲类基底（`ARMOUR_CLASSES`）必须先选属性类别（力量/敏捷/智慧/力敏/力智/敏智）才列词缀。
- 词缀行：整块点击切换"目标"（无勾选框无圈）；第二行左=「底材词缀」开关、右=T1-T4 按钮（只展示 T1-T4，低阶仍入概率池）；
  悬停弹 tip 显示**各 T 阶 · 等级 · 数值范围**；超出当前物等的 T 阶/词缀**红色标记**。
- 右栏：①「最稳·保底方案」②「省钱备选方案」（含通货图标 + 实时物价 + 悬停作用说明）③「推荐底材」（买已带难做词缀的低价底材，可一键「带入」为底材词缀）④ 不可做则给原因。
- 三语：`t('craftsim.*')`；通货名 `currencyName()` 优先用 modifier 官方译名；词缀文本 `modText()` 按模板翻译，
  18 个无模板的 family 用 `FAMILY_LABEL_OVERRIDE` 兜底（已 0 个全英文）。

---

## 6. 开发环境约束与协作方式（**非常重要，避免踩坑**）

本项目常在受限沙箱（Linux）里被 AI 协作开发，与用户的 Windows 机器（仓库在 `E:\pot`）通过一个**会滞后的挂载镜像**交互。已验证的硬约束：

1. **npm registry 被限流/封**（`@rollup/*`、`@esbuild/*` 等原生包装不下来）→ 无法在沙箱跑官方 `vitest`/`electron-vite build`。
2. **挂载镜像读不一致**：用 Write/Edit 工具改**已存在文件**后，bash 端读到的内容会被旧文件大小**截断**；
   但**新建文件**和**bash 自身写入**都是完整一致的，且 bash 写入会回传到 `E:\pot`。
   → **协作铁律：要在测试臺验证的源码改动，务必用 bash 写进工作副本 `~/work/pot`，再 `cp` 回挂载 `E:\pot`；
      不要依赖 bash 读 Write/Edit 改过的已存在文件。** 验证 `E:\pot` 最终内容用 Read 工具（走真实路径）。
3. **沙箱网络封 GitHub（22/443 均 403）** → AI 无法 `git push`；提交在本地，**推送由用户在本机做**。
4. **无法在 Linux 出 Windows/mac 安装包** → `npm run dist:win`/`dist:mac` 由用户在本机做（曾尝试 GitHub Actions，用户要求不用 CI，已移除）。
5. **读不到 PoE2 客户端打包数据**（F:\Steam… 的 Oodle .bundle 需专用解析器，且沙箱看不到 F 盘）。

### 离线测试臺（`tools/`，仅调试用、不入库）
- `tools/test-loader.mjs`：用 `typescript` 即时转译 TS/TSX + 解析 `@shared`/`@`/`@main` 别名 + 把 `vitest` 重定向到垫片。
- `tools/vitest-shim.mjs`：`describe/it/expect/vi` 等最小实现（含 toMatchObject、skipIf 等）。
- `tools/run-tests.mjs`：起 jsdom 跑真实测试文件。用法：
  ```
  cd ~/work/pot
  node --import ./tools/register.mjs tools/run-tests.mjs test/shared/craft-solver test/renderer/views/CraftSimView.test.tsx
  ```
- 类型检查（纯 JS，可跑）：`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.web.json`（及 `tsconfig.node.json`）。
- **每次改完务必：跑做装相关测试全绿 + 两套 typecheck exit 0，再 `cp` 回 `E:\pot`，再 `git commit`。**（推送/打包用户做。）

### 提交规范
- Conventional Commits（中文正文可），例：`feat(craft-sim): ...` / `fix(craft-sim): ...`。
- 每次完成一组改动就提交一次。

---

## 7. 路线图 / 待优化（按价值排序）

1. **保底规划增强**：满位走"混沌定向抹除替换循环"的精确建模；精确区分"不破坏已成型词缀"的删除安全性；
   把多目标的精髓/亵渎/预兆**互相顶替**组合穷举到最优（当前是每目标独立取较优）。
2. **自动建议最优物等**：扫描物等，找"既能出全部目标、又最大化命中率（屏蔽高阶废词）"的物等并提示（思路 §1.5）。
3. **风险排序进 `solveCraftRoutes`**：让路线步序把高失败率步骤前置（失败弃材代价最小）。
4. **版本兼容数据化**：把通货/预兆/亵渎/精髓的**效果**抽成声明式 catalog（参考已有 `src/shared/craft-model/catalog.ts` 思路），
   propagators 改为读 catalog 而非硬编码分支；新版本增删改通货只动数据。**这是长期可维护性的关键。**
4. **属性类别数据化**：改 `pipeline/build-craft` 按 str/dex/int 变体**分别存池**（需联网），取代 UI 层文本启发式拆分。
5. **亵渎真实权重**：官方亡骨权重未公开，目前近似；拿到数据后替换。
6. **接本地 AI 兜底**（用户提过"实在没办法就对接本地 ai"）：对规则模糊/组合爆炸的边角，把"物品状态+目标+通货规则"
   喂给本地模型出建议。**前置条件**：先补齐上面 4/5 的数据，否则 AI 也缺准确输入。
7. **视频/文档思路导入**：B 站/腾讯文档正文沙箱抓不到；若用户提供文字版具体公式，可编码成"预设打法"供求解器对照。

---

## 8. 验证基线（截至本文）
- 做装相关测试：`craft-model + craft-sim + craft-solver(含 routes/feasibility/guaranteed) + CraftSimView` 共 **84 项全绿**。
- `tsc` web/node 两套配置 exit 0。
- 已知近似边界见 §4/§7，UI 会对"近似/不可做"显式提示，不把近似包装成精确。

> 维护提醒：任何改动核心算法/数据格式/环境结论，请回来更新本文对应章节，保持它是唯一事实来源。

---

## 附录 G：真实权重接入 + 概率模型校验（2026-06-28 goal）

### 数据来源调研结论
- **PoE2 官方游戏文件不含 spawn weight**（poe2db 原话「cannot be obtained from game files」）。F:\Steam 客户端数据在 `Bundles2/` Oodle 包内，即便解包 Mods.dat 也无权重。
- 社区用**重铸器逆向**出权重（Prohibited Library / Craft of Exile），覆盖 ~99% 词缀。
- 现成权威开源数据：`frankthetank001/POE2-PathOfCrafting` 的 `backend/source_data/`：`weights.csv`（53 基底 × 前后缀 × 模板 × T 阶权重，7745 格中 3592 真实）、`exclusion_groups.json`、`omens.json`、`currency_configs.json` 等，且有大量后端测试作为机制事实库。

### 概率模型校验（重要）
对照参考实现 `modifier_pool.py::_weighted_random_choice`：它把每个 **(词缀, T阶)** 作为带权条目，`total_weight=Σ权重`，`uniform(0,total)` 加权抽取——**与本项目 `targetWeight/totalWeight` 模型结构完全一致**。结论：本项目求解器的概率模型是对的，之前的问题只在**权重数据**（poe2db 占位 1000/0），现已用社区真实权重修正。

### 已接入
- `assets/craft-weights.json`（weights.csv 转换查表）+ `craft.ts` 的 `weightsBaseFor / weightFor / normWeightKey`。
- `solverPools` 与左栏权重显示：命中社区数据用真实权重，未命中回退占位。
- 完美崇高/必成方案的命中率随真实权重自动更准（顶阶池=各 family T1 权重之和）。

### 后续（未做，按价值）
1. `exclusion_groups.json` 替换 family 互斥启发式（参考 `exclusion_service.py` 的模式正则匹配）。
2. 用 weights.csv「每属性变体可 roll 集合」过滤左栏（敏智只显示混合防御词）——需先把文本归一化命中率从 ~70% 提到 ~95% 再开，否则会误隐藏。
3. 接 `omens.json`/`currency_configs.json` 做版本兼容 catalog；剑/斧/匕首/爪 暂无社区权重。

### 署名
权重/机制数据源自社区逆向（Prohibited Library / Craft of Exile）经 POE2-PathOfCrafting 整理；原始数据 gitignore（`.research/`），仅衍生 `craft-weights.json` 入库。

---

## 附录 I：MDP 求解器四维审计 + 核心修复（2026-07-02，poe2db 逐条核实）

> 注意：本文 §0–§3 的 beam/guaranteed 叙事已过时——UI 自 0a9946e 起只用 MDP（`src/shared/craft-solver/mdp/`），search/guaranteed/propagators 仍导出有测试但无 UI 消费者。

### 修复 1（最关键）：求解算法从 VI 换成策略迭代 + 稀疏消元精确解（solve.ts 重写）
- 实测旧 Value Iteration 在真实 poe2db 权重下**根本不收敛**（T1 目标 p~1e-3、重试环期望上万，V≈迭代数线性爬升，5000 轮截断后返回假值假策略且 solvable=true）。
- 新解法：贪心策略 → (I-P_π)V=c 按最小度序稀疏高斯消元(GTH 式)精确解 → 策略稳定即最优。真实 Ring 池 6 目标 943ms 精确收敛（原 80s 不收敛）。improper 环 → V=∞ 级联；反向不可达 goal 的死状态提前钉 ∞。
- 新增 `converged` 字段，未收敛时 `solvable` 必为 false（不再产出假方案）。

### 修复 2：成本模型（新增 mdp/cost.ts）
- 旧版 `costOf=prices[MDP_CURRENCY[kind]]??1` 三类系统性错误：崇高 4 个正交维度共享一个价（免费滥用完美崇高+定向+盛大+同化）；'Essence'/'Abyssal Bone' 泛名 poe2scout 查不到恒按 1E；亵渎按 1 次骨头计。
- `mdpCostItems(action,targets,pools,baseCode)` → 具体通货×期望数量：崇高变体名 + 定向/盛大/同化预兆价、精髓用 essenceName、骨头按类目(Preserved Jawbone/Rib/Collarbone/Cranium)×期望揭示轮数(3选1几何期望)、完美精髓附结晶预兆、镶嵌附具体符文。UI 手册步骤同时显示完整通货组合(不再只写"崇高石")。

### 修复 3：机制对齐 poe2db 0.5（逐条实页核实）
- **删除"制造槽"**（AbstractState.craftedUsed）：PoE2 无此概念，精髓加普通词且无次数限制；普通精髓天然一次性(仅 magic→rare)。
- **alchemy**：可用于 Normal 或 Magic；转移从"固定 2+2 纯填充"改为链式补到 4 词(每词可命中目标)。
- **fracture**：随机锁全物品任一词(含填充=浪费分支,概率 fills/N)，不再只在已命中目标间随机。
- **同化预兆不限戒指**（0.5 起），UI homogenisingOk 恒 true。
- walkPolicy 修复"非前进最优步(湮灭/分裂/点金)即截断手册"的 bug。

### 第二轮（2026-07-02 下午，用户 5 项指令全部落地）
1. **类目补全**：管线新增 Flails/Traps/Waystones×3/Tablets×8（13 类，poe2db 同构页；Waystone/Tablet 共享 ItemClassesCode 用 CLS_OVERRIDE 按页拆分）；管线加护栏（类目消失/条数跌幅>50% 拒绝写出 FORCE=1 跳过；子集运行合并既有产物不再覆盖丢类目）；UI 新分组「换界石·碑牌」三语。
2. **镶嵌 +1 通货（poe2db 核实）**：Serle's Triumph 瑟雷的凯旋=+1 后缀上限（全装备限1、Socket-bound 不可取出，**不存在+1前缀版**）；Astrid's Creativity 阿斯垂德的创造=工艺词缀上限 1→2。⚠ **0.5 补丁恢复了"工艺词缀上限 1"**（"items can only have 1 crafted modifier at a time"，写在补丁注记而非物品页）→ 撤销上一轮"删制造槽"，改为 craftedCount/craftedCap 建模，精髓保证词计入。两符文均为 MDP 宏边动作（serle/astrid），求解器自行决定是否值得镶。
3. **无权重类目降级**：craft-weights 未覆盖且 craft.json 权重无分布（匕首/爪/剑/斧/珠宝全 DC=1、药剂/护符/圣物全 0）→ UI 隐藏权重数字、求解按全词缀等权重（classHasWeightData/solverPools weighted）。
4. **预兆全集 + 发丝 + 削切（poe2db 逐条核实，三语在 omens.json）**：
   - 状态:填充按 ilvl 阈值分层(low=削切安全牺牲档/high=卡位,阈值=全目标最低需求 ilvl,lowThreshold);
   - 混沌维度:removal{抹除定向/whittle 削切}×minFloor(Greater/Perfect Chaos 35/50)×lock;削切=低档随机删(安全)、低档耗尽退化为风险删除(可删中目标,红线);
   - 湮灭:方向(废止)×数量(大幅=删2 链式);富豪:方向(加冕)×同化(均匀加冕);点金:方向(炼金=指定侧拉满);
   - 亵渎:方向(死灵术)×回响(重掷,轮数 1/(1-(1-p₃)²));领主/诸侯/黑血者=专属词(name 前缀 Ulaman's/Amanamu's/Kurgal's)保证→轮数1,仅武器/饰品;
   - **悉妮蔻拉的发丝(Hinekora's Lock,用户口中"辛格拉的发辫",tw 官方名"悉妮蔻拉的髮絲")**:lock 正交维度(exalt/chaos/fracture)——预知结果、只在前进分支才上通货、失败打品质重置;转移=前进分支归一,期望轮数回填 action.lockTries,成本=发丝×轮数+通货本体×1;
   - 不建模并标注:Catalysing Exaltation(提升幅度数值未公开)、Omen of Light(抽象无非目标亵渎词)、Putrefaction(全洗+腐化终局)、Blessed/Sanctification(数值层)、Recombination(poe2db 无效果文本)。
5. **求解器适配**:策略更新加粘性(变体 Q 值并列时浮点噪声导致策略震荡永不收敛→仅显著更优才切换);支配剪除(同转移分布成本更高的变体动作移除,无损,转移数 -60%);池聚合缓存(键=命中组合×侧×变体×同化,BFS 提速一倍)。真实 Ring 池 6 目标全维度 2.5s 精确收敛。
6. **catalog 接入(部分)**:CHAOS_FLOORS 从 orbs.json min_mod_level 派生(Greater/Perfect Chaos 35/50 已补进数据);全部预兆名从 omens.json 校验派生(one()/pair());Serle/Astrid 三语已入 runes.json。动作枚举核心逻辑仍为代码(维度组合语义无法纯数据表达),完整 catalog 驱动仍在路线图。

### 已知未修（按优先级，见本次审计报告）
1. 数据管线：缺 Flails/Traps/Waystones/Tablets 类目；护甲属性变体权重压平(str_int=500 被存 1000)；管线静默丢数据无护栏；socketable 重复行；tags 用 pob-data 而非 poe2db fossil_no。
2. socket 目标 UI 不可达（targets 恒 source:'any'，符文词缀选不了）。
3. solveMdp 仍同步跑渲染线程（现 <1s 可忍，目标数多时建议挪 worker）。
4. 亵渎宏边 prob=1 简化（成本已按期望轮数计，转移分叉未建模）；削切预兆/发辫(Hinekora's Lock)未建模（设计 §7A/§7.3）。
5. craft-model catalog 仍未接入 MDP（声明式扩展目标未达成，加新通货要改 5 层 7 处）。
6. 权重事实：poe2db 的 DropChance 本身就是社区逆向(Krakenbul/Prohibited Library)，且匕首/爪/剑/斧/珠宝全 DC=1、药剂/圣物全 0——这些类目期望不可信，UI 未提示。

---

## 附录 H：保底方案 solveGuaranteedPlan v2（2026-06-29，做装样例集驱动 + 双子agent评审）

### 背景
从「做装样例集」（`doc/specs/做装样例集/`，5 个 0.5 经典 case）反推决策逻辑，发现 v1 的锚定方式只有 {完美精髓, 亵渎, 崇高RNG}，缺 {普通精髓, 分裂锁定, 镶嵌, 该买别做}，且双槽分配是两步独立贪心会抢槽。设计见 `doc/specs/20260629做装推荐决策模型/design.md`。

### v2 变更（`src/shared/craft-solver/guaranteed.ts`）
- **锚定方式扩到 6 种**：`socket / essence(完美) / normal-essence(普通,蓝→金,仅不限T阶) / desecrate / fracture(分裂锁定) / exalt`。
- **双槽+分裂三维小范围穷举**（`allocate`）：枚举「制造槽 × 亵渎槽 × 分裂」所有合法组合，取「可达数最大→总期望最小」，替代两步贪心，避免抢槽把 desecrated-only 目标挤进 RNG。
- **desecrated-only 结构判据**：词在 normal 裸池不存在、仅在亵渎池（不用竞争池 p_ex===0，避免 family 占用假阳性）。灵魂(Spirit) 在 normal 池 → **不是** desecrated-only。
- **分裂锚与亵渎槽耦合**：亵渎槽空闲→分裂用垫词(1/3) 并占该槽；亵渎槽被占→分裂无垫词(1/4)，二者可共存。垫词成本按弃材次数计。
- **该买别做**：`GuaranteedPlan.buyAdvice` 独立字段（不进 steps），启发式（commodity 基底 + 弱确定性 + ≥2 RNG），`confidence:'heuristic'`，待接 prices 增强。
- **风险序**：分裂锚(弃材最重)→崇高RNG(p_ex升序)→亵渎→精髓/镶嵌。
- **0.5 勘误已并入**：完美精髓 Sorcery 为前缀+左结晶预兆、+5 限长杖；神圣石**未改**（范围内均匀重 roll）；method 字面量保留 `'essence'` 给完美精髓护回归。

### 测试环境（重要，本环境与旧沙箱不同）
- 官方 vitest 仍因缺 `@rollup/rollup-linux-arm64-gnu`（npm registry 403）跑不起来。
- **新建离线测试臺 `tools/`（已 gitignore，不入库）**：`tools/run.cjs` 用 `typescript.transpileModule` 即时转译 + 解析 `@shared/@main/@` 别名 + `vitest` 垫片。用法：`node tools/run.cjs test/shared/craft-solver`。
- **本环境挂载镜像一致**（已实测）：Edit/Write 改已存在文件后 bash 立即可见，旧交接 §6.2 的"截断"约束在此不适用，可直接改源码再 bash 跑测试。
- 基线：`craft-solver` 56 项（原 49 + 新 golden 9，`craft-guaranteed-v2.test.ts`）+ craft-sim/craft-model = **84 项全绿**，`tsc` web/node exit 0。

### 待续（下一步价值最高）
1. 用户填 `做装样例集/candidate-cases.md` 的 🔴 真实成本 → 把结构断言升级为成本断言。
2. UI（CraftSimView）渲染 `buyAdvice` + 新增的 fracture/normal-essence/socket 步骤文案与图标。
3. perfectEss 加"顶阶是否真满足 target.tier"校验；接 prices 做"真买vs真做"。

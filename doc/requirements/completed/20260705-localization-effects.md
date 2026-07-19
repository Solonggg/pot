# 汉化补丁 + 特效屏蔽（设计）

作者：wangjie

日期：2026-07-05

状态：T1 引擎已交付（2026-07-05，探针 P0 通过）；T2-T5 进行中

> **2026-07-19 T1/T2 分类路由修正**：全局 CSD 区间会被裹手专属词缀、单双手变体和首饰品质污染。现按当前客户端 BaseItemTypes tag + Mods SpawnWeight 构建具体基底词缀池，通过改写 `BaseItemTypes.InheritsFrom` 路由到新增分类 `.it`/差异 CSD；护甲区分属性子型，复合词缀逐维判断且只标一行，普通首饰按品质最终值保守消歧。标记改为 T1 `·`、T2 `··`，不使用剪贴板、OCR 或 overlay。完整设计见 [T1/T2 词缀游戏内标记设计](20260712-t1-affix-gold/design.md)。

> **2026-07-12 T1 金色修正**：旧实现把颜色标记写入 `Mods.datc64.Name`，补丁字节虽成功写回，但普通物品 tooltip 的数值属性行由 `data/statdescriptions/*.csd` 渲染，游戏内无可见效果。现改为从英文 Mods + Stats 按独立 stat 组合推导多阶梯度 T1 及 Min/Max 区间，再向 Traditional Chinese CSD 注入更具体的金色数值条件规则；只读真实客户端验证已通过，游戏内重新应用后的截图验收仍待执行。

> **T1 实施修正**（实测结论，覆盖下文原设计）：
> - sidecar 语言 C#→**Rust**：LibBundle3 依赖专有 oo2core DLL（`DllImport("oo2core")`，连解压 index 都需要），本机全盘无此 DLL（PoE2 静态链接）。改为 Rust + vendored ooz（cc 静态编译，crt-static 单文件 968KB `resources/bin/pot-bundle.exe`），对外 JSON CLI 契约不变（list/extract/apply）。
> - 路径修正：词缀/物品文本在 `data/balance/traditional chinese/{mods,baseitemtypes}.datc64`（非 `Data/Traditional Chinese/`）；词缀描述在 `data/statdescriptions/*.csd` 共 589 个（非 `Metadata/StatDescriptions/`）。
> - P0 探针通过：真实游戏 4,202,092 文件；no-op 替换→自建 `Pot/0.bundle.bin`→还原后 `_.index.bin` 与备份 SHA256 一致（字节级）。自建 bundle 走 `Pot/N` 子目录与外来补丁（Tiny.*/LibGGPK3/）隔离。
> - 游戏内启动验证（P0 收尾）与 P1/P2 探针在 T2 执行。

## 背景与调研结论

本机实证（F:\Steam\steamapps\common\Path of Exile 2）：

- Steam 版无 ggpk，`Bundles2/` 松散目录（`_.index.bin` 113MB + `*.bundle.bin`，Oodle 压缩）。
- **本机已有第三方补丁痕迹**：`Bundles2/Tiny.V*.bundle.bin`（tiny-poe2smoother 产物，encoder=9 Mermaid）与 `Bundles2/LibGGPK3/0.bundle.bin`（A大类词缀补丁工具产物）——两条写回路线均已在本机游戏中实际运行过，方案可行性实锤。
- 游戏根目录**无 oo2core DLL**（Oodle 静态链接进 exe）→ 写回压缩必须自备：开源 ooz 压缩（tiny/LibGGPK3 均用其产物，游戏接受）。
- 无 loose file 机制；写回 = 自建新 bundle + 改写 `_.index.bin` 指向（tiny-poe2smoother bundle.rs 为最佳参考，含原子写与备份）。
- 文本位置：`Data/Traditional Chinese/*.datc64`（表文本）+ `Metadata/StatDescriptions/*.csd`（词缀描述，per-stat）。读取端纯 TS 可行：pathofexile-dat（支持 PoE2）+ ooz-wasm（解压）。
- T1 判阶来自 per-mod `Mods.datc64`，但普通 tooltip 显色必须落在 CSD 数值条件规则；仅修改 `Mods.Name` 不会改变普通属性行。颜色标记语法使用游戏已有 `<rgb(...)>{...}`。
- datc64 重写：字符串是变长区偏移引用，重建变长区即可，不受原文长度限制（波兰补丁 rocky6777/poe2-polish-patch 用 Node 实现过同类改写）。
- 游戏更新覆盖补丁（需版本检测 + 重打）；游戏运行时文件锁（价格注入只能启动前）。
- 特效屏蔽全部工程事实来自 tiny-poe2smoother（开源 Rust，2026-07 仍更新）：文件类型（.pet/.trl/.epk/.ao/.aoc，UTF-16 LE+BOM 文本 DSL）、置空写法（.pet/.trl→BOM+"0"；.epk→纯 BOM，写"0"会崩；.ao/.aoc 剥 client 块保留 5 白名单块）、保护清单（characterselection 系 + 40+ 机制地面特效前缀）、16 类补丁分类。
- 风险如实：改客户端违反 GGG ToS；文本/特效补丁社区大规模使用多年未见封号案例，但理论风险非零；本地自用不分发。透雾类（minimap/atlas-fog）信息优势补丁**不做**。

## 目标

汉化补丁：① 繁中→简中全文本（OpenCC 预转换，本地缓存，非实时）② T1 词缀金色 ③ 通货名注入实时物价（如 `卡兰德魔镜[6356D]`，D=神圣石）。
特效屏蔽：④ 按技能定向屏蔽（常用技能清单，尽可能多）⑤ 大类统一屏蔽（粒子/技能特效/地面特效/环境天气/MTX/声音）。
共同：一键应用/一键还原、游戏版本更新检测、游戏运行中禁止操作、操作简单（默认推荐档）。

## 非目标

- 透雾/小地图类信息优势补丁。（2026-07-19 该项被"补丁工具"需求推翻：新增小地图去雾、异界去雾与视距补丁，取舍与实现见 `doc/research/game/patch-tools-defog-camera.md`。）
- 游戏运行中热更新价格（文件锁，物理不可行；价格随每次"应用补丁"刷新）。
- macOS（游戏路径探测本就 win32-only）。

## 架构

```
src/main/gamefiles/            # 补丁引擎（新模块）
  index-parser.ts              # _.index.bin 解析/序列化（bundle 记录、文件哈希表、路径段重建）
  bundle.ts                    # bundle 读（ooz-wasm 解压）+ 写（调 sidecar 压缩）
  patcher.ts                   # PatchPlan{path→newContent}[] → Pot.bundle.bin + 新 index；备份/还原/状态
  probe.ts                     # 探针与自检（见下）
tools/bundle-compress/         # sidecar：C# CLI（dotnet8 + LibBundle3 引用其 ooz 压缩），仅暴露
                               # compress(stdin raw → stdout oodle-mermaid blocks)；产物 exe 入 resources/bin/
src/main/l10n/                 # 汉化：提取→转换→缓存→PatchPlan 生成
src/main/fx/                   # 特效：分类规则 + 技能映射 + 保护白名单 → PatchPlan 生成
src/renderer/src/views/L10nView.tsx / FxView.tsx   # 替换 PlannedView 占位
```

写回机制（照抄 tiny 思路）：所有改动文件打进单一 `Bundles2/Pot.bundle.bin`，改写 index 中这些文件的指向；原始 `_.index.bin` 备份到 `userData/gamefiles-backup/<indexHash>/`；还原 = 写回备份 index + 删 Pot bundle。应用前校验：游戏进程未运行（tasklist 查 PathOfExile）、index hash 与上次一致（游戏更新检测）、检测到 Tiny*/LibGGPK3 外来补丁时提示"建议先 Steam 校验完整性获得干净基线"（不强制）。

sidecar 选 C# 的理由：LibBundle3 已封装 ooz 压缩且被 A大工具链验证；本机有 dotnet 8；C# CLI ~100 行。AGPL 对本地自用无义务（项目 UNLICENSED 私有不分发）。若引用受阻，降级方案：sidecar 直接用 LibBundle3 完成"替换文件集"全流程（Node 只编排），探针 P0 一并验证。

## 前置探针（实现的第一步，结论写回本文档）

- **P0 写回链路**：用 index-parser + sidecar 把一个无关紧要的小文件（如某 .txt）替换为原内容（内容不变的 no-op 替换），启动游戏验证可进登录界面；还原验证。这一步跑通 = 写回引擎可用。
- **P1 颜色标记语法**：提取繁中 `Mods.datc64` 相关文本列与若干 .csd，grep 游戏自带文本中的标记语法（`<rgb(...)>` / `<size:>` / named colours 引用）；若无样本，解包本机既有 `LibGGPK3/0.bundle.bin`（A大词缀补丁残留）diff 出其已验证的写法直接采用。
- **P2 通货 tooltip 名来源**：改繁中 `BaseItemTypes.datc64` 中"Chaos Orb"名称做单点验证（游戏内看背包/仓库悬停是否生效），确认物价注入落点。

## 功能设计

### 汉化（L10nView）

- main/l10n 流程：检测游戏路径（复用 settings.gamePath）→ pathofexile-dat 提取繁中文本表 + csd → OpenCC（opencc-js，已在依赖）繁→简 → 术语覆盖表（`resources/terms.json` 已有 + 用户校准）→ 结果缓存 `userData/l10n-cache/<gameVersion>/`（**预转换存储，应用时直接读缓存**；游戏版本变更自动重建）。
- T1 金色：解析英文 `Mods.datc64` + `Stats.datc64`，按 domain/generation/family/有序 stat 组合建立多阶梯度并取最高 required level；把 T1 stat Min/Max 转为 CSD 条件，在繁中属性描述的通配规则前插入金色规则。开关独立于简中化（可只开金色不开简中）。
- 物价注入：通货/可交易静态物品名 → 查 prices 缓存（poe2scout，divine 计价：≥1D 显示 `[N.ND]`，
  <1D 显示 `[NE]` exalted）→ 改名为 `原名[价格]`。应用补丁时取当次最新缓存；UI 明示"价格为应用时快照，重打补丁刷新"。
- UI：状态卡（当前状态：未应用/已应用@时间/游戏已更新需重打；游戏版本 hash；外来补丁警示）+ 三开关（简中化 / T1 金色 / 物价注入）+ 应用（进度条：提取→转换→打包→写回）+ 还原 + "游戏运行中"禁用态。

### 特效屏蔽（FxView）

- 大类开关（默认全关，推荐档一键选中"安全项"）：
  - 粒子特效（metadata/particles/**，带 tiny 粒子保护前缀白名单）
  - 技能特效（metadata/effects/spells/**.ao/.aoc 剥 client 块，40+ 保护前缀）
  - 地面特效（ground_effects*，**默认保留致命地板**：caustic/desecrated/chimera 烟等白名单硬编码）
  - 环境天气（.env 的 rain/clouds/fog 强度归零）
  - MTX 特效（microtransactions/**）
  - 声音三项（全部/技能/怪物）
- 技能定向屏蔽：`resources/fx-skills.json`（构建期整理：常用技能 内部名→三语显示名，源自 poe2db 技能列表 + spells/ 目录扫描比对；实现时生成，目标覆盖主流技能 50+）。UI 技能多选列表（搜索框 + 常用置顶），选中技能 → 该技能目录下 .pet/.trl 置空 + .ao/.aoc 剥块 + .epk 置纯 BOM。
- 与汉化共用 patcher：两个视图的启用项合并为一个 PatchPlan 一次写回（避免 index 反复重写互相覆盖）；任一侧"应用"都重算全量 plan。状态卡两页共享组件。

### IPC

`gamefiles:status / apply / restore / probe`（apply 参数 = 两模块开关集合；进度用 webContents.send 推送）。开关状态存 `userData/settings.json`（AppSettings 扩展）。

## 任务拆解（编码：opus，按序）

1. **T1 引擎**：index-parser（解析+序列化 roundtrip 单测，用真实 index 只读验证）→ bundle 读取（解压真实 bundle 抽样校验）→ sidecar 压缩 CLI → patcher（备份/还原/原子写）→ 探针 P0（no-op 替换 + 手动进游戏确认）。
2. **T2 汉化管线**：文本提取 + OpenCC 缓存 + datc64 重写器（roundtrip 单测）+ 探针 P1/P2 → 三开关 PatchPlan 生成。
3. **T3 特效规则**：大类变换器（置空/剥块/env 改写，单测用真实文件样本）+ 保护白名单移植 + fx-skills.json 构建 + 技能级 plan。
4. **T4 UI**：L10nView/FxView 替换占位 + 状态/进度/还原 + i18n 三语 + 导航图标。
5. **T5 验收**：真实游戏端到端（应用简中+金色+物价 → 进游戏截图验证；特效保守档 → 打图验证；还原 → Steam 校验通过）。

## 验收标准

- [ ] P0：no-op 替换后游戏正常启动进图；还原后 index 字节级等于备份。
- [ ] 简中化：游戏内主要界面/物品/词缀显示简体（预转换缓存，应用过程无网络依赖）。
- [ ] T1 金色：游戏内 T1 词缀行金色显示（截图为证）。
- [ ] 物价注入：卡兰德的魔镜等 ≥3 种通货悬停名含 `[价格]`，价格与物价页一致。
- [ ] 特效：保守档（粒子+MTX）应用后打图无崩溃；致命地面特效仍可见。
- [ ] 技能定向：屏蔽任选 2 个在用技能，游戏内该技能特效消失、其余正常。
- [ ] 游戏运行中点应用 → 明确报"请先关闭游戏"；游戏更新后状态卡提示重打。
- [ ] 单测：index roundtrip、datc64 重写 roundtrip、变换器规则、tier 推导。

## 风险（如实）

- ToS：修改客户端违反条款；社区文本/特效补丁多年无封号案例，但风险非零，仅本地自用。
- 游戏更新：补丁必失效；引擎有 hash 检测 + 一键重打；极端损坏兜底 = Steam 校验完整性（UI 提供指引）。
- P1 颜色语法若最终不可行（探针失败）→ T1 金色降级为"T1 词缀文本前加 ★ 标记"（纯文本，必可行），不阻塞其余功能。
- schema 漂移：datc64 列 schema 社区维护，新赛季初可能滞后几天 → 提取失败时明确报错不产出半成品。

# 设计：iOS 做装模拟器

## 方案

### 1. 具体物品状态（Swift）

```
CraftItem
  baseCode, itemLevel, rarity(normal/magic/rare), corrupted
  prefixes / suffixes: [AffixRoll]      // 每条：family、name、tier、ilvl、weight、gen、statId、tags
  crafted/desecrated/fractured 标记在 AffixRoll 上；unrevealed 亵渎位单独记
  sockets: [SocketRoll]; astridUsed, serleUsed
```

与桌面 `CraftItemState` 字段一一对应，方便 fixture 双向转换。

### 2. 执行内核

- 一个通货一个文件（`ios/Sources/Craft/Currencies/*.swift`），与桌面 `behaviors/*` 一一对应，接口：
  - `legality(item, variant) -> Result<Void, Reason>`：能不能用、不能用的原因；
  - `apply(item, variant, rng) -> Outcome`：返回新物品 + 本次掷出/删除了哪些词（给界面和日志）。
- 公共部分：词缀池过滤（同族排斥、`modifier_exclusion`、物等、`min_mod_level` 下限、同化按 `modifier_tag` 取交集、前后缀开放槽）、按权重抽取、删词（随机/左/右/削切）。
- 随机数用可设种子的生成器，测试与批量模拟可复现。
- 预兆作为动作变体的正交维度，与桌面 `MdpAction` 字段同名（gen、minFloor、greater、homogenising、removal、annulCount、lock、echoes）。
- 预知（悉妮蔻拉之锁）：执行时先掷结果，不前进则不消耗主通货、只计锁的成本，与桌面口径一致。

### 3. 数据

- `GameDataApi` 新增：`craftPools(classCode)`（normal/desecrated/corrupted 三池，含 tags）、`craftEssences(classCode)`、`craftSocketables(classCode)`、`craftExclusions()`；SQL 对照桌面 `desktop/src/shared/gamedb/load.ts` 的 `loadCraft`，按项目规则配 Node→Swift 基准 fixture。
- 遗骨档位与通货名表（`catalog.ts` 的 `BONE_VARIANTS`、`EXALT_FLOORS`、`CHAOS_FLOORS`）以 JSON 形式导出到 `shared/fixtures/craft/`，iOS 读同一份。

### 4. 对拍

- 单步：新增 `desktop/scripts/export-craft-fixtures.mjs`（esbuild 打包调用 `behaviors` 的 `transition()`），对 Warstaff 与另外 2 个基底（一件护甲、一件饰品）各抽样状态 × 全部合法动作，导出 `{abstractState, action, branches:[{abstractState, p}]}`。Swift 测试用"最小具体物品"实现该抽象状态（填充词按低档/高档从池里挑确定的一条），执行 20,000 次投影比对。
- 整套策略：桌面基准脚本追加导出 `policy-6t1.json`（packed 抽象状态 → 动作编码）；Swift 重型测试（环境变量 `POT_HEAVY=1` 才跑）按策略执行 2,000 次。
- 发现的偏差写进 `decisions.md`，分两类：Swift 错（修）；桌面模型简化（如近似 A、削切口径）——记录偏差量，交给自动方案 spec 决定是否改模型。

### 5. 批量模拟

- 用户在界面上定义一条"循环"：选一个操作（通货 + 预兆）+ 停止条件（目标全中 / 指定某条命中 / 次数上限）+ 失败处理（继续 / 用某操作补救，至多一层）。
- 在后台 `Task`（`Task.detached(priority: .utility)`）里跑，每 1,000 步检查取消并回报进度；只保留每次运行的"次数、花费、是否成功"三个数，内存与运行次数线性、与步数无关。

### 6. 界面（先原型后代码）

- 入口：底部标签栏新增第 5 个「做装」（原型里再对比"从词缀页进入"）。
- 页面三块：顶部物品卡（基底、物等、稀有度、6 个词缀位，前缀在上后缀在下，与词缀页配色一致，新掷出的词高亮一次）；中部通货托盘（按稀有度阶段分组的图标网格，不可用的置灰并可点看原因，长按选预兆）；底部操作条（撤销、重置、批量）。
- 批量用贴底卡：配置循环 → 跑 → 成功率、平均/P10/P50/P90 花费、次数分布条。
- 遵守 M1 原型定下的视觉规则（自绘控件、暗色、Fontin/Cinzel、贴底卡 62% 黑遮罩）。
- 原型放 `scratchpad/ios-craft-prototype/`（SwiftUI，假数据），用户真机或模拟器评审通过后再动 `ios/Sources`。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| Swift 直接写内核（本方案） | 用户要求 iOS 先行；内核小（估 1,500–2,000 行）；对拍用桌面导出 fixture 即可 | 桌面以后要用还得再写一份 TS | 采用（待 D1 拍板） |
| 先写 TS 参考实现再移植 Swift | 符合 ios-app.md"TS 为准"惯例；桌面也能用 | 工作量翻倍，iOS 界面晚一截 | 备选 |
| 复用旧 `propagators.ts` 移植 | 已有部分逻辑 | 用未知词缀占位、不掷具体词、已停止维护 | 放弃 |
| 批量模拟跑 MDP 策略表 | 能直接对拍 | iOS 无求解器，策略表只能来自桌面 fixture | 只在对拍测试里用 |

## 影响面

- 新增：`ios/Sources/Craft/`（内核）、`ios/Sources/Screens/CraftScreen.swift` 等界面文件、`ios/Tests/Craft*Tests.swift`、`shared/fixtures/craft/`、`desktop/scripts/export-craft-fixtures.mjs`。
- 修改：`ios/Sources/Data/GameDataApi.swift`（新增读取）、标签栏、`Strings`（三语文案）、`doc/product/ios-app.md`（做装一行改为"M2.5 模拟器"）。
- 不动：game.db 结构、桌面做装页、桌面求解器。
- 风险：① 桌面规则层自身口径（削切、亵渎权重）若有错，对拍只能证明两边一致，不能证明与游戏一致——需要进游戏实测的点单独列清单；② 20,000 次 × 200 组单步对拍在模拟器上约 4,000 万次执行，放进重型测试，默认测试只跑每组 2,000 次的快速版。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 覆盖 14 种动作与合法性 | Swift 单测 | 每种通货：可用/不可用各一例，执行后槽位、稀有度、标记正确 | `evidence/T2-ios-test.log` |
| 2 单步概率对拍 | Swift 单测（快速版进默认，完整版重型） | 读 `shared/fixtures/craft/steps-*.json`，按 4 倍标准误判定 | `evidence/T3-steps.log` |
| 3 整套策略对拍 | Swift 重型测试 | `POT_HEAVY=1 scripts/test.sh`，输出平均花费、标准误、与 40,680.78 的差 | `evidence/T3-policy.log` |
| 4 批量资源 | 模拟器实机 + 单测 | Instruments/`footprint` 看内存增量；单测验证取消在 1 秒内生效 | `evidence/T5-batch-mem.txt` |
| 5 做装页 | 模拟器截图 | `scripts/shot.sh`：空物品、逐步使用后、不可用原因、批量结果、三语 | `evidence/T5-shot-*.png` |
| 6 全量测试 | 单测 | `scripts/test.sh`；桌面 `npm run typecheck && npm test` | `evidence/T6-*.log` |

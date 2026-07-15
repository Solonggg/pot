# T1 词缀金色修复实现计划

> **给执行者：** 在当前会话内按 TDD 逐项执行；每轮先见到失败测试，再写最小实现。完成后先验证和评审，不直接提交 Git。

**目标：** 将 T1 高亮从不可见的 `Mods.Name` 改为普通 tooltip 实际使用的 CSD 数值属性行。

**架构：** 从 Mods + Stats 推导 T1 stat 数值区间，再把具体条件规则注入 Traditional Chinese CSD。现有简中化作为注入后的第二阶段转换。

**技术栈：** TypeScript、Vitest、PoE2 datc64、UTF-16LE CSD DSL。

### 任务 1：T1 stat 区间推导

- [x] 扩展 Mods fixture，写入 Stat1..4 foreign row 与 StatValue interval。
- [x] 写失败测试：相同 family 的不同 stat 梯度各自拥有 T1。
- [x] 实现 Stats row id 映射、区间读取与按 stat 组合分组。
- [x] 运行 `npx vitest run test/main/l10n/tier-gold.test.ts` 确认通过。

### 任务 2：CSD 金色条件注入

- [x] 写失败测试：火伤 T1 `43..68` 生成金色条件，T2 不匹配。
- [x] 实现 description/语言规则解析、条件覆盖判断、规则复制和去重。
- [x] 覆盖多 stat、既有范围规则、无繁中段和复杂分支跳过。
- [x] 运行新增 CSD 测试确认通过。

### 任务 3：接入 PatchPlan

- [x] 写失败测试：只开 tierGold 时 plan 替换 CSD，不改 Mods Name。
- [x] 修改提取清单，加入 Stats 与 tierGold 所需 CSD。
- [x] 按“注入金色→可选繁转简”顺序生成 CSD 产物。
- [x] 运行 `npx vitest run test/main/l10n` 确认通过。

### 任务 4：真实数据只读验证与文档

- [x] 用真实 Mods/Stats/CSD 只读生成计划，确认产生金色 CSD 规则且目标火伤描述命中。
- [x] 运行相关 main/gamefiles 测试与 `npm run typecheck`。
- [x] 更新 `doc/requirements/completed/20260705-localization-effects.md`，记录旧实现无效、修复结构与剩余游戏内截图验收。
- [x] 检查 `git diff`，确保没有覆盖用户现有数据同步改动。

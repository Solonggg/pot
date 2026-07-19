# 语言工坊与市场汉化（2026-07-19）

## 背景与需求

官方繁中翻译长期滞后版本数周，游戏更新后大量文本回退英文；官方交易站 API 的部分词缀也无繁中。用户明确产品归位（当初做词缀工坊的真实动机即校准游戏内文本）：

1. **市场汉化**（原词缀工坊更名迁移）：从工具组迁入交易组、紧跟市场搜索；修复用户校准只作用于搜索建议、不作用于搜索结果卡的缺口；结果卡英文词条旁提供校准快捷入口。
2. **语言工坊**（新菜单，工具组）：扫描游戏内未汉化（回退英文）的文本，用户手动校准为中文，经补丁管线写回游戏客户端。

调研结论（本次确认）：游戏文本封装在 bundle 虚拟文件系统内（Steam loose 在 `Bundles2/` 索引内、独立客户端在 Content.ggpk 内，磁盘无独立语言文件）；名词类在 `data/balance/traditional chinese/{mods,baseitemtypes,words}.datc64`（与英文表同 row 对齐，未翻译 cell 即英文原文），词缀描述在 `data/statdescriptions/*.csd` 的 `lang "Traditional Chinese"` 段；语言由 `Documents\My Games\Path of Exile 2\poe2_production_Config.ini` 的 `[LANGUAGE] language` 控制。

## 实现要点

**市场汉化**（commit `6bcae72`）：

- `src/renderer/src/modifier/effective.ts`：校准叠加词库的单槽引用缓存 + `useEffectiveStats()`，App 与 ItemCard 共享同一引用（保证 mods.ts 的 WeakMap 索引缓存命中）。
- `src/renderer/src/modifier/mods.ts`：`ModLineDisplay` 增 `statId`/`fallback`；ItemCard 四类词条行经校准词库渲染，fallback 行显示校准入口（`.mod-calib`，hover 显现）。
- 跳转定位：store `modifierFocus` → ModifierWorkbenchView 按去前缀 hash 定位条目并切页签、回填过滤。

**语言工坊**（commit `1ecb70b`，与补丁工具同车提交）：

- 扫描器 `src/main/l10n/scan.ts`：`scanDatPairs`（英繁六表同 row 相等且无 CJK）+ `collectCsdUntranslated`（繁中段无 CJK 且含 ≥3 连续拉丁字母，结构解析复用 csd.ts 导出）；patched 态从基线 index 提取；结果缓存 `userData/l10n-scan.json`（带 indexHash）。
- 用户覆盖 `src/main/l10n/user-overrides.ts`：`userData/l10n-user-overrides.json`，条目 `{en, tw, cn, source, updatedAt}` 以英文原文为键（跨游戏版本可重放，应用升级不覆盖）；IPC `l10n:user-list/save/remove`、`l10n:scan/scan-cached`。
- 应用链路：`Converter` 增用户覆盖层（优先级最高于 terms 与 OpenCC）；`L10nToggles.userText` 独立开关——简中化开启时用户 cn 生效，关闭时以恒等转换仅命中用户 tw（玩繁中也可单独补翻译）。plan.ts 各提取与处理条件同步 `|| userText`。
- 视图 `src/renderer/src/views/LangWorkshopView.tsx` + `langworkshop/LangCalibRow.tsx`：扫描/未翻译与已校准页签/来源筛选/文本过滤/分页/简中预览（opencc-js），底部跳补丁工具页应用。

## 验证记录

- `npm run typecheck` 通过；`npm test` 全量 1053 通过 / 0 失败（市场汉化阶段 983 通过；语言工坊新增 scan/user-overrides/convert 用户层/plan userText 组合/视图测试）。
- 真实客户端只读扫描验证（Steam loose）：589 个 csd + 英繁六表提取全部成功，1.6s 检出 150 条未翻译（dat 120 / csd 30）；当前繁中客户端覆盖度高，残留多为 GGG 内部 `[DNT]`/`TBD` 占位符，版本更新初期为本功能主要使用窗口。
- `POT_SHOT` 截图核验：市场汉化位于交易组市场搜索正下方（更名生效、数据真实）；语言工坊位于工具组（空态引导、统计条、跳转按钮正常）；补丁工具页"用户校准"开关渲染正常。
- 游戏内端到端（校准 → 应用 → 进游戏确认文本）待用户实际使用确认；写回走既有 gamefiles 应用纪律（恢复基线 → 合并计划 → 一次写回 Pot bundle），锚定英文原文，官方补翻后自然失配不产生错译。

## 同日后续收敛（用户反馈）

1. **市场汉化只保留市场相关信息**：攻击/召唤物/速度等词缀标签属做装域语义，与市场校准无关——移除页内标签筛选下拉与每行灰色标签徽章（`.tag-tags`/`.tag-label`），归属徽标（随机属性/破裂/附魔等官方分组）保留；三语 i18n 死键同步清理。
2. **市场搜索区紧凑化**：
   - 两栏断点 1500→1240：修复默认 1440 窗口即塌单栏、输入框被拉到整页宽的问题。
   - 顶行物品名/基底/卖家状态合并为一行定宽字段（220px），去掉各占 1/3 页宽的卡片；占位语精简避免截断。
   - 选项 ≤6 的选项型过滤器（稀有度、杂项是/否类、贩售型式等）由下拉改 chip 标签单选（`chipOptions` 剔除空 id 与显式 any，不选即任意，再点已选项取消）；道具分类/标示/直购价保留下拉但限宽 340px。
   - 词缀构建器收紧：min/max 收窄至 64px、组头/标题行降高、分区标题与字段栅格全局收紧（filter-section/filter-body 仅市场页使用）。

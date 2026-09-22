# 设计：物品详情词缀行修正

## 方案

### 1. 解析（`desktop/pipeline/lib/items.mjs`）

- 新增常量 `SECONDARY_RE` 匹配 `<span class="secondary">…</span>`。
- `parseLines` 里 implicit / explicit / enchant 三类词缀块改走 `pushMods`：先去掉 `SECONDARY_RE`，再按 `<br>` 切段，
  每段 `toSegs` 后非空才成行。prop / req / corrupted / desc / flavour 不变。
- 详情补抓调用 `parseCurrencyPopup` 前，同样先去掉 `SECONDARY_RE`（`parse-currency.mjs` 本身不改）。

构建管线 `build-items` 与应用内同步域 `datasync/items-domain.ts` 共用这个模块，两边同时生效。

### 2. 数据回写

不整域重跑管线，只改受影响行：

1. 用磁盘缓存抓 2026-09-22 poe2db 最新页面，分别用旧解析器、新解析器各跑一遍 `buildItemDetails`（只解析、不写库）。
2. 对 `item_base_detail` 中 `grp <> 'currency'` 的行：库内三列与「旧解析器 × 最新来源」逐字一致，且新旧解析结果不同，
   就把三列更新为新解析结果。这样改动恰好等于解析修复的效果，不夹带上游变动。
3. 回写脚本是一次性脚本，不入库；过程与结果记在 `evidence/apply-fix.log`、`evidence/db-diff.log`。

统计结果（`evidence/source-compare.log`）：

- 修复影响库中 55 行（非通货组）：52 行库内容与最新来源一致，已回写；
  3 行石板（`Breach_Tablet`、`Temple_Tablet`、`Abyss_Tablet`）tt 本就为 NULL，读侧走 `item_currency_detail`，本表无需改。
- 52 行里：两条词缀拼一行 20 行，含内部属性名 38 行（6 行两者都有），分布在 15 个分类。
- 修复前扫库（启发式）命中 47 行（缺换行 13、内部属性名 38），修复后 0 行（`evidence/db-scan-before.log`、`db-scan-after.log`）。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|------|------|------|------|
| 整域重跑 `pipeline:items` | 与管线流程一致 | 上游已漂移：新增 191 个物品、64 行内容变化、22 个物品多出空值「Item Level:」属性行、3 次抓取失败；还会把 31 行通货单源置空行改回自带 tt，改变读侧取数来源 | 放弃（D2） |
| 只回写受影响行 | 改动可追溯到本次修复，整库差异只有 52 行 tt | 需要一次性脚本 | 采用 |
| 内部属性名人工翻译 | 信息不丢 | 没有官方译文可依据，数值含义也无法核实（如 radius [1000]） | 放弃（D1） |
| 内部属性名丢弃 | 与游戏内显示一致，规则简单 | 失落珠宝的半径信息不显示 | 采用（D1） |

## 影响面

- 代码：`desktop/pipeline/lib/items.mjs`；新增测试 `desktop/test/pipeline/items-mod-lines.test.ts`。
- 数据：`shared/data/game.db` 的 `item_base_detail` 52 行 `tt_*`；表结构不变，`user_version` 不变。
- 比对样例：`shared/fixtures/ios/gamedb.json`（行数/段数/字数汇总与一个样例物品的 implicit 拆行）。
- 兼容：Line 结构不变，桌面与 iOS 读侧无需改。
- 风险：`secondary` 若将来被 poe2db 用于游戏内可见文本，会被误删；当前来源非通货物品里的 102 处都是 `xxx [数值]` 形式的内部名。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|----------|--------|--------|----------|
| 1 多条词缀拆行 | 单元测试 | `items-mod-lines.test.ts`：半影项链真实片段 → 两行 implicit | `evidence/unit.log` |
| 2 丢弃内部属性名 | 单元测试 | 同上：Cinderbark 护符混合行、失落的宝钻整块内部名 | `evidence/unit.log` |
| 3 补抓路径 | 单元测试 | 同上：注入 fetchText，走 `buildItemDetails` 补抓，只剩 hint 行 | `evidence/unit.log` |
| 4 库内改正且无额外改动 | 数据核对 | 扫库脚本前后对比；逐表逐行对比修复前后两个库 | `evidence/db-scan-*.log`、`evidence/db-diff.log` |
| 5 类型检查、测试、健康检查 | 单元 + 数据 | `npm run typecheck && npm test`、`npm run check:data` | `evidence/unit.log`、`evidence/check-data.log` |
| 6 iOS | iOS 单元 + 模拟器 | 重新导出样例、`scripts/test.sh`；模拟器打开两个物品详情 | `evidence/ios-test.log`、`evidence/ios-penumbra.png`、`evidence/ios-time-lost-diamond.png` |

---
type: code
status: 已对齐
---

# 物品详情词缀行修正

## 背景

`shared/data/game.db` 的 `item_base_detail` 表里，部分基础物品的 tooltip JSON（`tt_en` / `tt_cn` / `tt_tw`）有两类问题，
桌面物品页与 iOS 物品页都按原样显示：

1. 两条固有词缀被拼进同一个 implicit 行。例：半影项链显示「允许的前缀 +2允许的后缀 -2」。
2. 固有词缀是未翻译的内部属性名。例：失落的宝钻显示「local jewel effect base radius [1000]」。

用 2026-09-22 抓取的 poe2db 真实页面核对（`evidence/source-compare.log`）：

- 问题 1 出在解析：来源在同一个 `<div class="implicitMod">` 里用 `<br>` 分隔两条词缀，
  `desktop/pipeline/lib/items.mjs` 把整块交给 `toSegs`，`<br>` 被当空元素丢掉。
- 问题 2 出在来源：poe2db 三语页面都把这类属性写成 `<span class="secondary">local jewel effect base radius [1000]</span>`，
  没有译文；游戏内不显示（poe2db 物品悬浮框同样只给这个内部名）。解析器原样照搬。

## 目标

解析器产出的词缀行一条一行、不含内部属性名；库内受影响的行按修复后的解析结果改正。

## 验收标准

1. 同一词缀块内以 `<br>` 分隔的多条词缀，解析为多行，类型不变（implicit / explicit / enchant）。
2. `<span class="secondary">` 内的内部属性名不进入任何词缀行；整块只有内部属性名时不产出该行。
3. 列表卡片只有内部属性名、改走详情补抓的物品（4 颗失落珠宝），补抓结果同样不含内部属性名。
4. 修复前库中受影响的 `item_base_detail` 行全部改正：按「英文行内两条词缀无空白相接」与「内部属性名形态」扫库，命中 0 行；
   整库只有这些行的 `tt_en` / `tt_cn` / `tt_tw` 变化，其他 22 张表和本表其他列不变。
5. `npm run typecheck`、`npm test`、`npm run check:data` 通过。
6. iOS 比对样例重新导出，`cd ios && scripts/test.sh` 通过；模拟器里半影项链显示两行、失落的宝钻不再显示内部属性名。

## 边界：这次不做什么

- 不整域重跑 `pipeline:items`（原因见 decisions.md D2）。
- 不改 `item_currency_detail`、`item_unique_detail` 及其解析器（`parse-currency.mjs`、`parse-unique.mjs`），同类问题另开任务。
- 不给内部属性名做人工翻译。
- 不改桌面与 iOS 的界面代码。

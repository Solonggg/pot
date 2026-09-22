# 决策：物品详情词缀行修正

## 硬约束

- 内部属性名来自 poe2db 来源：三语列表页、详情页和物品悬浮框都写成 `<span class="secondary">local jewel effect base radius [1000]</span>`，
  没有译文（来源：`evidence/source-compare.log` 对应的 2026-09-22 缓存页面）。
- `item_base_detail` 中 31 行非通货组行 tt 为 NULL，读侧按同名通货物品取 `item_currency_detail`；现行 `write-db.mjs` 只置空通货组，
  没有置空这 31 行的逻辑，整域重跑会改变它们的取数来源（来源：`desktop/src/main/gamefiles/index.ts` readItemDetails、`write-db.mjs`）。
- 上游 poe2db 与库已漂移：2639 vs 2450 个物品，64 行内容不同，22 个物品多出空值「Item Level:」属性行，3 次抓取失败
  （来源：`evidence/source-compare.log`）。

## 编号决策

### D1 2026-09-22 `<span class="secondary">` 内部属性名直接丢弃，不做人工翻译（默认决定）
- 理由：游戏内不显示这些属性；没有官方译文可依据，数值含义（如 radius [1000]）也无法核实。丢弃后失落珠宝走详情补抓，显示与普通珠宝相同的用法提示。
- 下一步：T1

### D2 2026-09-22 数据只回写受影响的 52 行，不整域重跑 `pipeline:items`（默认决定）
- 理由：整域重跑会夹带上游漂移（见硬约束），并改变 31 行通货单源行的取数来源；只回写「库内容与最新来源一致、且解析修复改变结果」的行，
  整库差异可追溯到本次修复。可逆：以后需要刷新物品数据时照常重跑管线即可，届时自动用修复后的解析器。
- 下一步：T2

### D3 2026-09-22 通货详情、暗金详情的同类问题不在本次处理，另开任务（默认决定）
- 理由：用户这次指定的是 `item_base_detail`；另两张表由 `parse-currency.mjs`、`parse-unique.mjs` 写入，改解析器会影响通货与宝石同步域，
  应单独核对。修复前启发式扫库下限：`item_currency_detail` 缺换行 20 行、内部属性名 5 行；`item_unique_detail` 缺换行 22 行、内部属性名 30 行。
  3 块石板（裂隙/神庙/深渊）物品页显示的就是 `item_currency_detail` 内容，仍是拼行。
- 下一步：另开任务

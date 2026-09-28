# 需求：简中改国服用词

## 背景
2026-09-28 用户要求：游戏内所有物品的所有译文都取自 poe2db（用户写作 pobdb），不允许自行翻译；交易站名与 poe2db 名冲突时全部改用 poe2db；简中用国服用词（poe2db 简中页）。繁中两边基本一致，同样以 poe2db 为准。

## 现状（调研结论）
- 交易站 trade2 只给英文与繁中，库里的简中（market_name_cn、modifier_stat / modifier 文本、筛选项名等）是繁转简，属国际服用词。
- poe2db 简中页是国服用词：物品名（item.name_cn）、tooltip（*_detail.tt_cn）、通货类别（category_cn）、精髓 / 镶嵌物效果（item_currency_effect.text_cn，D23 已改）。
- 本地手工表 item_term、FAMILY_LABEL_OVERRIDE、manual-mod-translations 混有交易站用词。

## 范围
1. 物品、通货、预兆名称：两端名称表改取 poe2db 名。
2. 界面文案与代码常量里的游戏名词（精髓、亵渎、魂核、魔偶等）改成 poe2db 简中用词。
3. 词缀文本（modifier / modifier_stat 的简中）改取 poe2db 简中页原文。
4. 其余：异界标记、过滤器、交易站筛选项名等。

## 验收
- 简中界面上的游戏名词与 poe2db 简中页一致，不再出现交易站繁转简用词；找不到 poe2db 译文的显示英文。
- 桌面 check:data、typecheck、测试通过；iOS 比对样例重新导出后测试通过；截图核对。

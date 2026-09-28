# 任务：简中改国服用词

<!-- 每个任务四字段：status / depends / evidence / next -->

## T1 物品、通货、预兆名称改取 poe2db（D2）
- status: done
- depends:
- evidence: evidence/T1-desktop-test.log（typecheck 通过，桌面 922 测试全过）；evidence/T1-ios-test.log（重新导出比对样例后 121 测试全过，镶嵌类别断言改为灵核 / 雕像）；evidence/T1-tray.png（剥离石、破溃宝珠、高级崇高石、灵核、雕像）、T1-sheet-exalt.png（右旋崇高预兆、强效崇高预兆、同质化崇高预兆）
- next: 无

## T2 界面文案与代码常量里的游戏名词改 poe2db 简中
- status: todo
- depends: T1
- evidence:
- next: 逐个到 poe2db 简中页核对用词（精髓→精华、完美精髓、亵渎、魂核、魔偶、遗骨、分裂、镶嵌等），改 ios/Resources/strings.extra.json、desktop i18n cn.ts、PricesLogic / prices.ts 分类名、filter rules、craft-solver 文案

## T3 词缀文本改取 poe2db 简中页原文
- status: todo
- depends: T1
- evidence:
- next: build-craft 同时抓 poe2db cn 分类页（缓存缺 36 页，需联网），按池块与下标对齐 us 页写 modifier.text_cn；modifier_stat 借 stat_hash 对齐

## T4 异界标记、过滤器、交易站筛选项名等其余简中
- status: todo
- depends: T3
- evidence:
- next: 待 T3 定法后逐项梳理

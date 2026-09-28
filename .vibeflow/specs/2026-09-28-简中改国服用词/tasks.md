# 任务：简中改国服用词

<!-- 每个任务四字段：status / depends / evidence / next -->

## T1 物品、通货、预兆名称改取 poe2db（D2）
- status: done
- depends:
- evidence: evidence/T1-desktop-test.log（typecheck 通过，桌面 922 测试全过）；evidence/T1-ios-test.log（重新导出比对样例后 121 测试全过，镶嵌类别断言改为灵核 / 雕像）；evidence/T1-tray.png（剥离石、破溃宝珠、高级崇高石、灵核、雕像）、T1-sheet-exalt.png（右旋崇高预兆、强效崇高预兆、同质化崇高预兆）
- next: 无

## T2 界面文案与代码常量里的游戏名词改 poe2db 简中（D3）
- status: doing
- depends: T1
- evidence: evidence/T2-desktop-test.log（typecheck 通过，桌面 922 测试全过）；evidence/T2-ios-test.log（重新导出比对样例后 121 测试全过）；evidence/T2-tray.png（精华、完美精华·合金、遗存颚骨、增幅器组）、T2-sheet-bone.png（档位三种骨头官方名、渎灵、显现）
- next: iOS 做装文案、物价分类、异界摘要已改；剩桌面 craft-solver 显示文案（mdp/behaviors、guaranteed、propagators、omens 等）、shared/filter/rules.ts 与 filter/model.ts 里的精髓、灵核等词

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

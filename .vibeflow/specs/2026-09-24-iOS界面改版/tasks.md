# 任务：iOS 界面改版

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 原型评审
- status: done
- depends:
- evidence: 画板 https://claude.ai/artifact/KaFWZ43mfxEbgDr5QvS8Aj；用户 2026-09-24 回复「用 B 版」「评审通过，开始写代码」
- next: 无

## T2 物品卡片方案 B
- status: done
- depends: T1
- evidence: evidence/T2-ios-test.log（119 测试全过，含 ItemCardLogicTests 6 例：传奇、通货、宝石、基础物品真实样例与辅助需求、无冒号属性）；evidence/T2-item-unique.png、T2-item-currency.png、T2-item-gem.png、T2-item-weapon.png（繁中）、T2-price.png
- next: 无；做装页物品卡在 T5 改，届时去掉 project.yml 里的 ui 素材引用

## T3 词缀页一页全来源
- status: done
- depends: T1
- evidence: evidence/T3-ios-test.log（122 测试全过，含 EffectGroupTests 3 例：精髓三档合组、符文四档与魂核单列、档位词去除）；evidence/T3-mods-default.png、T3-mods-collapsed.png（六段收起）、T3-mods-desecrated.png、T3-mods-essence.png、T3-mods-socket.png（繁中）
- next: 无；库里有几条精髓/完美精髓只译了一半或缺译（如「+#点力量, Dexterity or Intelligence」「Mark of the Abyssal Lord」），属数据问题

## T4 做装内核：新档位、还能出的词缀几率、步骤几率与中位次数
- status: done
- depends: T1
- evidence: evidence/T4-ios-test.log（130 测试全过，含 CraftChanceTests 8 例：三种新档位最低词缀等级与池空、成本名、还能出的词缀归一、崇高/大幅提升/混沌手算几率、中位次数；单步对拍 CraftStepsTests 不受影响）
- next: 无

## T5 做装界面：档位平铺、使用弹层、还能出的词缀、重试、步骤几率、物品卡 B 样式
- status: done
- depends: T4
- evidence: evidence/T5-ios-test.log（129 测试全过）；截图 evidence/T5-craft-empty.png（普通物品的还能出的词缀）、T5-craft-progress.png（分组物品卡 + 几率面板）、T5-craft-tray.png（高阶/完美角标，基础组收成一行）、T5-craft-tray-normal.png（繁中）、T5-craft-steps.png（重试 2 次、几率、单次、本步已花、中位消耗）、T5-craft-sheet-exalt.png（只剩均匀喜悦，隐藏说明）、T5-craft-stack.png（左旋提升 + 大幅提升叠用，右旋置灰写原因）、T5-craft-sheet-chaos/perfect/bone.png、T5-craft-reveal.png、T5-craft-socket.png、T5-craft-batch.png、T5-craft-en.png
- next: 无；已删除悉妮蔻拉的发丝预知（D11）与不再使用的 ui 素材、Fontin 字体

## T7 去掉物价自动同步与重复的同步入口（D12）
- status: done
- depends:
- evidence: evidence/T7-ios-test.log（120 测试全过，已删定时同步、换联盟自动同步、同步间隔与 shouldSync 用例）；evidence/T7-prices.png、T7-prices-tw.png（标签行尾「上次同步」）、T7-settings.png（只剩语言、联盟、数据版本、说明）
- next: 无

## T8 做装页布局调整（D13）
- status: done
- depends: T5
- evidence: evidence/T8-ios-test.log（120 测试全过）；evidence/T8-craft-top.png（无基底行，卡头已花，剩余词缀池）、T8-craft-tray-normal.png、T8-craft-tray-rare.png（各档竖排）、T8-craft-base.png、T8-craft-base-en.png（物品等级预设 + 数值框）
- next: 无

## T9 物品卡、物价详情、做装页、物品页细节调整（D14）
- status: done
- depends: T8
- evidence: evidence/T9-ios-test.log（117 测试全过：删批量模拟 5 例，新增可能出现的词缀 2 例——档位与定向预兆、混沌石删法取平均手算）；截图 evidence/T9-items.png（一级分类两行）、T9-item-detail.png、T9-price-detail.png（行情并入卡片）、T9-craft-top.png（左重置，右回退、重试）、T9-craft-tray.png（II/III）、T9-craft-sheet-exalt.png、T9-craft-stack.png（定向单选行 + 组合 + 预览展开）、T9-craft-sheet-chaos.png、T9-craft-sheet-bone.png、T9-craft-preview-bone.png（无几率候选与附注）
- next: 真机确认卡片弹出时图标与文字是否同时出现

## T10 物价详情价格同步、底部标签改「物价」（D15）
- status: done
- depends: T9
- evidence: evidence/T10-ios-test.log（117 测试全过）；evidence/T10-price-detail-sync.png（启动 10 秒后列表与详情同为 4,604 div、1 div = 500.5 ex，底部标签「物价」）
- next: 无

## T11 剩余词缀池按填满算、基底词缀上限、做装卡片去深色底（D16、D17）
- status: done
- depends: T10
- evidence: evidence/T11-ios-test.log（118 测试全过，含 capsFollowBaseClass：珠宝每侧 2 条、药剂不能富豪与点金且池按魔法算、瑟雷的凯旋后缀 4 条；魔法物品剩余词缀池按稀有上限列出两侧；单步对拍不受影响）；evidence/T11-craft-bg-before-after.png（左改前、右改后）
- next: 无

## T12 托盘隐藏用不了的组、工艺改名、词缀池去进度条（D18）
- status: done
- depends: T11
- evidence: evidence/T12-ios-test.log（118 测试全过）；evidence/T12-craft-tray-normal-rare.png（左普通物品只剩基础、镶嵌；右稀有物品只剩稀有物品、工艺、镶嵌）、T12-craft-pool-nobar.png
- next: 无

## T13 液态怨恨、戒指护身符上限增减、碑牌升稀有、完美精髓删除说明（D19）
- status: done
- depends: T12
- evidence: evidence/T13-ios-test.log（120 测试全过，含 contemptSwapsOneModForExtraSlot：删一加一、另一侧上限 +1、两种词缀都会出、工艺位已满与非珠宝不能用；capBasesFromDatabase：13 个基底与增减值；capsFollowBaseClass 加碑牌可升稀有、基底 +2/-2）；evidence/T13-contempt-perfect-bases.png（红玉托盘里的液态怨恨、完美精髓删除说明、选底材里的戒指护身符基底）、T13-penumbra-ring.png
- next: 无

## T14 托盘格子去掉箭头（D20）
- status: done
- depends: T13
- evidence: evidence/T14-craft-tray-no-chevron.png（精髓、完美精髓·合金、遗骨格子无箭头）
- next: 无

## T15 镶嵌物按官方类别分组（D21）
- status: done
- depends: T14
- evidence: evidence/T15-desktop-test.log（check:data 通过、typecheck 通过、桌面 921 测试全过，含镶嵌物三语类别断言）；evidence/T15-ios-test.log（121 测试全过，新增 socketablesCarryCategory）；evidence/T15-tray-staff.png（战杖：巧匠石、符文、灵魂核心、魔偶）、T15-tray-helmet.png（头盔五类，第五、六格换行）、T15-sheet-rune.png（符文弹层只列符文）
- next: 无

## T16 精髓前后缀标签、预兆整行点选、弹层分组标题（D22）
- status: done
- depends: T15
- evidence: evidence/T16-ios-test.log（121 测试全过）；evidence/T16-perfect.png（定向整行点选、完美精髓分组、先删说明 + 前缀/后缀标签）、T16-alloy.png（合金分组、多行效果）、T16-steps.png（步骤里精髓新增词缀带标签）、T16-sheet-chaos.png（删除方式整行）、T16-stack.png（定向 + 组合同时选中）、T16-sheet-essence.png
- next: 无

## T17 精髓、镶嵌物效果译文改取 poe2db 原文（D23）
- status: done
- depends: T16
- evidence: evidence/T17-desktop-test.log（check:data、typecheck 通过，桌面 921 测试全过，含 poe2db 原文断言）；evidence/T17-ios-test.log（重新导出比对样例后 121 测试全过）；evidence/T17-perfect-poe2db-text.png（深渊精髓显示「深渊领主的印记」，预兆说明按原文换行）
- next: 名称类译文（交易站名与 poe2db 名不一致的，如灵魂核心 / 灵核）待用户定取哪边

## T18 遗骨档位卡片、完美精华与合金拆格、去掉说明小字（D24）
- status: done
- depends: T17
- evidence: evidence/T18-ios-test.log（121 测试全过）；evidence/T18-bone.png（项链锁骨三档卡片，啃噬置灰写「物品等级超过 64」，远古带最低词缀等级）、T18-tray.png（工艺：精华、完美精华、合金、渎灵）、T18-alloy.png、T18-perfect.png
- next: 无

## T19 词缀库补全其余词缀池、做装词缀池分前后缀（D25）
- status: done
- depends: T18
- evidence: 桌面 check:data 通过、930 测试全过（含腰带异界的池断言）；iOS 121 测试全过；evidence/T19-belt-sections.png（腰带：异界的、起源之树、Orb of Sacrifice 三段）、T19-belt-otherworldly.png、T19-belt-genesis-tw.png（繁中「創生之樹」合并段）、T19-craft-pool.png（剩余词缀池前缀组 + 合计几率）
- next: 无（桌面词缀页见 T20）

## T20 桌面词缀页补全词缀池（D26）
- status: done
- depends: T19
- evidence: 桌面 typecheck 通过、934 测试全过（含分类、合并、收起、精华合并断言）；iOS 121 测试全过；evidence/T20-desktop-belt.png、T20-desktop-belt-search.png（搜「生命」：各池分类 + 不分前后缀区）、T20-desktop-helmet-tw.png（繁中沃拉娜的殘殺、增幅器）
- next: 无

## T6 截图核验与真机安装
- status: 待真机回归
- depends: T2, T3, T5, T7
- evidence: 各任务截图见 T2–T5、T7；evidence/T6-release-build.log（发布版编译成功，提交 2d9f6ae）、evidence/T6-device-install.log（已装到 iPhone 15 Pro Max）
- next: 等用户在手机上看物品卡、词缀页、做装页、物价页与设置页，回复后改 done 并归档

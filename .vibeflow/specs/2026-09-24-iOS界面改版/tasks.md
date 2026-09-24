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
- status: todo
- depends: T1
- evidence:
- next: GameDataApi 读三池与效果，ModsScreen 分段

## T4 做装内核：新档位、还能出的词缀几率、步骤几率与中位次数
- status: todo
- depends: T1
- evidence:
- next: CraftCatalog 三张档位表与 CraftAction grade，写单测

## T5 做装界面：档位平铺、使用弹层、还能出的词缀、重试、步骤几率、物品卡 B 样式
- status: todo
- depends: T4
- evidence:
- next: 等 T4

## T6 截图核验与真机安装
- status: todo
- depends: T2, T3, T5
- evidence:
- next: 等前序任务

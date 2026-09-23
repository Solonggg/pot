# 任务：iOS 做装模拟器

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 界面原型评审
- status: todo
- depends:
- evidence:
- next: 在 scratchpad/ios-craft-prototype/ 用 SwiftUI 假数据做做装页原型（物品卡、通货托盘、不可用原因、撤销、批量贴底卡），截图给用户评审；评审通过前不改 ios/Sources

## T2 数据读取与执行内核
- status: done
- depends:
- evidence: evidence/T2-ios-test.log（104 测试全过；CraftPoolsTests 5 基底 + 两个模板归一函数对拍桌面 craftsim.json，CraftEngineTests 16 例覆盖全部通货，CraftEngineStressTests 真实池随机 500 步不变量）
- next: 无；批量模拟见 T4

## T3 与桌面规则层对拍
- status: todo
- depends: T2
- evidence:
- next: 写 desktop/scripts/export-craft-fixtures.mjs 导出单步分布与 6T1 打法表；Swift 快速版进默认测试、完整版与整条打法放重型测试；偏差逐条记 decisions

## T4 批量模拟
- status: todo
- depends: T2
- evidence:
- next: 后台 Task 跑"操作 + 停止条件 + 失败补救"循环，只留每次的次数/花费/成败，测取消时延与内存增量

## T5 做装页落地与截图核验
- status: todo
- depends: T1, T2, T4
- evidence:
- next: 按评审通过的原型实现 CraftScreen 与标签栏入口，三语文案，scripts/shot.sh 截图五态

## T6 跑测试并留证据
- status: todo
- depends: T3, T5
- evidence:
- next: 走 /vibe-flow:verify（ios 与桌面 unit），更新 doc/product/ios-app.md 做装一行

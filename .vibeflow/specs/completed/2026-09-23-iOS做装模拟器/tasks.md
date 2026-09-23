# 任务：iOS 做装模拟器

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 界面原型评审
- status: done
- depends:
- evidence: 设计画布 https://claude.ai/artifact/SBwireZdqo8Z2j8hZTnVEW（九个状态）；用户 2026-09-23 回复"行，就按这个来实现吧"（D7）
- next: 无

## T2 数据读取与执行内核
- status: done
- depends:
- evidence: evidence/T2-ios-test.log（104 测试全过；CraftPoolsTests 5 基底 + 两个模板归一函数对拍桌面 craftsim.json，CraftEngineTests 16 例覆盖全部通货，CraftEngineStressTests 真实池随机 500 步不变量）
- next: 无；批量模拟见 T4

## T3 与桌面规则层对拍
- status: done
- depends: T2
- evidence: evidence/T3-steps-heavy.log（单步 312 组 × 20,000 次，112 测试全过，偏差全部归类，见 D9、D10）
- next: 无；整套策略对拍不做（D11）

## T4 批量模拟
- status: done
- depends: T2
- evidence: evidence/T4-T5-ios-test.log（调试版 109 测试全过）、evidence/T4-batch-release.log（发布优化：200 轮 22,166 次操作 0.084 秒；验收档 6T1 × 每轮 20,000 次 × 1,000 轮跑 1 秒后取消，时延 0.06 毫秒，运行中内存增量 9MB）
- next: 无；失败补救未做（D8）

## T5 做装页落地与截图核验
- status: done
- depends: T1, T2, T4
- evidence: evidence/T5-craft-*.png（scripts/shot.sh 截的 13 张：繁中 11 态 + 英文 2 态）
- next: 无

## T6 跑测试并留证据
- status: done
- depends: T3, T5
- evidence: evidence/T6-ios-test.log（iOS 112 测试全过）、evidence/T6-desktop-typecheck.log、evidence/T6-desktop-test.log（桌面 939 通过、19 跳过）；doc/product/ios-app.md 做装一行已在 T5 提交时更新
- next: 无

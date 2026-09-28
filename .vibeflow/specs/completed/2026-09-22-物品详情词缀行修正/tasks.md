# 任务：物品详情词缀行修正

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 修解析并补测试
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/archive-desktop-verify.txt（2026-09-28 重跑，items-mod-lines.test.ts 4 条通过）；原 unit.log 被 .gitignore 的 *.log 规则挡住未入库，本机已无
- next: 无

## T2 回写受影响行
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/db-scan-recheck.txt（2026-09-28 重扫，两类问题 0 行）；原 apply-fix / db-diff / db-scan / hash 日志同样未留存，回写 52 行与整库差异以 design.md 记录为准
- next: 无

## T3 全量验证与 iOS 比对样例
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/archive-desktop-verify.txt（typecheck、920 条测试、check:data 通过）；evidence/archive-ios-verify.txt（120 条通过）；evidence/ios-penumbra.png；evidence/ios-time-lost-diamond.png
- next: 无

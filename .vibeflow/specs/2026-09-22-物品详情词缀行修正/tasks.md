# 任务：物品详情词缀行修正

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 修解析并补测试
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/unit.log（items-mod-lines.test.ts 4 条通过；改动前 4 条全失败）
- next: 无

## T2 回写受影响行
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/apply-fix.log（回写 52 行）；evidence/db-diff.log（23 张表只有 item_base_detail 52 行 tt_* 变化）；evidence/db-scan-before.log / db-scan-after.log（47 → 0）；evidence/hash-before.log / hash-after.log
- next: 无

## T3 全量验证与 iOS 比对样例
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-物品详情词缀行修正/evidence/unit.log（typecheck 通过，143 文件 / 932 用例通过）；evidence/check-data.log；evidence/ios-fixtures-export.log；evidence/ios-test.log（83 条通过）；evidence/ios-penumbra.png；evidence/ios-time-lost-diamond.png
- next: 无

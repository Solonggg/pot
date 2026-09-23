# 任务：数据同步 0.5.5

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 补丁公告与变更清单
- status: done
- depends:
- evidence: evidence/patches.txt
- next: 无

## T2 词库、做装、物品、详情四条管线重跑
- status: done
- depends: T1
- evidence: evidence/rows-diff.txt（逐表行数对比）、evidence/patch-craft-lines.txt
- next: 无

## T3 异界石板快照定点更新并重建
- status: done
- depends: T2
- evidence: evidence/atlas-breach.png（异界页截图，Breach 数值已为 0.5.5）
- next: 无

## T4 行数对比与健康检查、测试
- status: done
- depends: T2, T3
- evidence: evidence/rows-diff.txt、evidence/check-data.log、evidence/typecheck.log、evidence/test.log（934 通过）、evidence/ios-test.log（83 通过）
- next: 无

## T5 同步代码加固（用户要求按本次问题修改）
- status: done
- depends: T4
- evidence: evidence/test.log（含 items-transform 新增 2 例）；宝石管线恢复旧库特效表与颜色的模拟验证见 decisions D6
- next: 无

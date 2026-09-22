# 任务：做装方案先修不需要 AI 的部分

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 求解层：缺价排除、抽样模拟、候选打法
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-做装方案非AI修复/evidence/T1-solver-tests.log（craft-solver 84 文件 245 用例通过；节杖 3T1 真实量级价格 3 个打法 2.8s）；提交 26a1be3
- next: 无

## T2 界面：缺价名单与等概率提示
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-做装方案非AI修复/evidence/T2-shot-equal-weight-missing-price.png（红玉类目 POT_SHOT：橙色等概率提示 + 7 种缺价通货名单）；提交 26a1be3
- next: 无

## T3 求解器真实价格性能
- status: todo
- depends:
- evidence:
- next: 已挂任务卡片"Speed up MDP solve under real prices"（6T1 真实物价 27s，候选三个共约 70s），由用户决定是否启动

## T4 方案面板原型：候选卡片、省钱/省事/稳、区间条、路线、少见阶段折叠
- status: blocked
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-做装方案非AI修复/evidence/T4-proto-cards.png、T4-proto-rail.png、T4-proto-pending.png（原型源文件在会话 scratchpad/craft-plan-proto/）
- next: 等用户评审原型；通过前不改方案面板代码

## T5 方案面板落地
- status: todo
- depends: T4
- evidence:
- next: 评审通过后：worker 改调 solveCandidates 并逐个回传；CraftSimView 按原型改卡片与过程详解；plan.ts 的 extractTopPlans 若不再被使用则一并清理；POT_SHOT 核验并更新 doc/architecture/crafting-solver.md

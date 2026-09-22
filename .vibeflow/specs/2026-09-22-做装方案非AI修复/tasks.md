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
- status: dropped（D7 放弃 MDP）
- depends:
- evidence:
- next: 已挂任务卡片"Speed up MDP solve under real prices"（6T1 真实物价 27s，候选三个共约 70s），由用户决定是否启动

## T4 方案面板原型：候选卡片、省钱/省事/稳、区间条、路线、少见阶段折叠
- status: dropped（D7 放弃 MDP）
- depends: T1, T6
- evidence: .vibeflow/specs/2026-09-22-做装方案非AI修复/evidence/T4-proto-cards.png、T4-proto-rail.png、T4-proto-pending.png（第一版；原型源文件所在的 scratchpad 已随应用重启清空，需重建）
- next: 用户反馈"没有把每一步的结果写出来"；等 D7 方向定下后，按 T6 数据重建原型，每步写明结果（成功率、命中哪条目标、会洗掉哪条）

## T6 每一步的结果：过程详解阶段增加各目标每轮命中/丢失概率
- status: dropped（D7 放弃 MDP）
- depends: T1
- evidence: explain.ts 新增 gains/losses，explain.test.ts 新增"每个目标全程净命中 1 次"恒等式，5 用例通过（节杖真实价格误差 <1e-4）；改动未提交，等 D7
- next: 无（未提交的改动已撤回）

## T5 方案面板落地
- status: dropped（D7 放弃 MDP）
- depends: T4
- evidence:
- next: 评审通过后：worker 改调 solveCandidates 并逐个回传；CraftSimView 按原型改卡片与过程详解；plan.ts 的 extractTopPlans 若不再被使用则一并清理；POT_SHOT 核验并更新 doc/architecture/crafting-solver.md

## T7 默认测试移除真实数据重用例
- status: done
- depends:
- evidence: desktop/vitest.config.ts exclude 两个文件；`npx vitest list` 中二者出现 0 次，剩余 976 项
- next: 无

## T8 下线并删除 MDP（保留词缀池、可行性检查、通货单步规则）
- status: done
- depends: T7
- evidence: .vibeflow/specs/2026-09-22-做装方案非AI修复/evidence/T8-tests.log（typecheck 通过；142 文件 928 用例通过）；evidence/T8-shot-craftsim-after.png（做装页右侧只剩"已选目标"）
- next: 无。删除范围：mdp/solve|plan|explain|candidates|simulate、mdp.worker、做装页计算按钮/方案卡/过程详解/禁用通货面板/物价加载/自动截图求解、34 个文案键、57 个样式类、10 个求解测试文件；架构文档改写为规则层，CLAUDE.md 高风险项改为资源约束
